import type { GhostAnswer } from '../../shared/ghost.ts';
import type { LatLng } from '../../shared/score.ts';
import type { GhostAttempt } from './ghost-pool.ts';
import { isSurvivor, matchProgress } from './goals.ts';
import type { EngineEffect, EngineEvent, ReduceOutput, RoomState } from './types.ts';

/** Shared by confirmed humans, finalized bots and recorded confirmations. */
export function pushedDeadline(state: RoomState, id: string, atMs: number, deadline: number) {
  const { pushEnabled, pushSeconds, winCondition } = state.settings;
  if (!pushEnabled || atMs >= deadline) return deadline;
  if (winCondition === 'damage' && !isSurvivor(matchProgress(state), id)) return deadline;
  return Math.min(deadline, atMs + pushSeconds * 1000);
}

export function deadlineEffects(state: RoomState, atMs: number, waiting: boolean): EngineEffect[] {
  const { matchId, gen, roundNumber } = state;
  return [
    { type: 'schedule_deadline', matchId, gen, kind: waiting ? 'wait' : 'round', atMs },
    { type: 'set_bot_round_deadline', matchId, gen, roundNumber, atMs },
  ];
}

function confirmationTime(attempt: GhostAttempt, start: number) {
  const { outcome, elapsedMs } = attempt;
  if (outcome === 'confirmed' && elapsedMs !== undefined && elapsedMs >= 0) {
    return start + elapsedMs;
  }
  return Infinity;
}

// At most eleven records. The frozen draw provides stable ordering even for ties.
function timeline(draw: NonNullable<RoomState['ghostDraw']>, start: number) {
  return Array.from(draw.bySeat, ([id, attempt]) => ({
    id,
    atMs: confirmationTime(attempt, start),
  })).sort((a, b) => a.atMs - b.atMs);
}

function drain(state: RoomState, throughMs: number, virtual: boolean, arm: boolean): ReduceOutput {
  const active = state.loadingOrActive;
  const { ghostDraw, matchId, gen, roundNumber } = state;
  const effects: EngineEffect[] = [];
  if (
    state.phase !== 'ROUND_ACTIVE' ||
    !state.settings.pushEnabled ||
    !ghostDraw ||
    !active ||
    active.roundStartedAt === null ||
    active.roundDeadlineAt === null ||
    active.endsAt === null
  )
    return { state, effects };

  const events = timeline(ghostDraw, active.roundStartedAt);
  const previous = active.ghostIndex ?? 0;
  let index = previous;
  let deadline = active.roundDeadlineAt;
  let visibleCut: number | undefined;
  let next = events[index];
  while (next && next.atMs <= throughMs && next.atMs < deadline) {
    // AI wait caps real play only. Leave the rest for the virtual drain at scoring.
    if (!virtual && next.atMs >= active.endsAt) break;
    const pushed = pushedDeadline(state, next.id, next.atMs, deadline);
    if (!virtual && pushed < Math.min(deadline, active.endsAt)) visibleCut = next.atMs;
    deadline = pushed;
    next = events[++index];
  }

  const endsAt = Math.min(active.endsAt, deadline);
  if (visibleCut !== undefined) {
    effects.push(...deadlineEffects(state, endsAt, active.allHumansConfirmedAt !== null));
  }
  if (!virtual && (arm || index !== previous) && next && next.atMs < endsAt) {
    effects.push({ type: 'schedule_ghost', matchId, gen, roundNumber, index, atMs: next.atMs });
  }
  if (index === previous) return { state, effects };
  const loadingOrActive = {
    ...active,
    ghostIndex: index,
    roundDeadlineAt: deadline,
    endsAt: virtual ? active.endsAt : endsAt,
    ...(visibleCut !== undefined && { ghostPushAt: visibleCut }),
  };
  return { state: { ...state, loadingOrActive }, effects };
}

export function startGhostClock(state: RoomState, now: number) {
  return drain(state, now, false, true);
}

export function advanceGhosts(state: RoomState, throughMs: number, virtual: boolean): ReduceOutput {
  return drain(state, throughMs, virtual, false);
}

export function handleGhostTick(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'ghost_tick' }>,
  now: number,
): ReduceOutput {
  if (
    event.matchId !== state.matchId ||
    event.gen !== state.gen ||
    event.roundNumber !== state.roundNumber ||
    event.index !== (state.loadingOrActive?.ghostIndex ?? 0)
  )
    return { state, effects: [] };
  // A callback can fire before its wall time. Re-arm the same event in that case.
  return drain(state, now, false, true);
}

type Resolved = { pin: LatLng | null; ghost: GhostAnswer };

export function resolveGhosts(state: RoomState): ReadonlyMap<string, Resolved> {
  const resolved = new Map<string, Resolved>();
  if (!state.ghostDraw) return resolved;
  const active = advanceGhosts(state, Infinity, true).state.loadingOrActive;
  if (!active || active.roundStartedAt === null || active.roundDeadlineAt === null) return resolved;
  const { roundStartedAt: start, roundDeadlineAt: cutoff } = active;
  const original = start + state.settings.roundDurationSec * 1000;
  // Every accepted push is strictly after its trigger, so no subsequent event can
  // revoke an earlier hit. The final cutoff alone identifies the accepted prefix.
  for (const [id, attempt] of state.ghostDraw.bySeat) {
    const hit =
      !state.settings.pushEnabled ||
      (attempt.outcome === 'automatic'
        ? cutoff === original
        : confirmationTime(attempt, start) < cutoff);
    const { pin, camera, outcome, elapsedMs } = attempt;
    resolved.set(
      id,
      hit
        ? { pin, ghost: { status: 'hit', camera, outcome, elapsedMs } }
        : { pin: null, ghost: { status: 'miss' } },
    );
  }
  return resolved;
}
