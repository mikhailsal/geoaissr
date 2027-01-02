import type { ClientViewState } from '../../shared/protocol.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { refreshDejavuCount } from './dejavu-match.ts';
import { reduce } from './reduce.ts';
import { refreshBeforeEvent, refreshAfterEvent } from './shell-quota.ts';
import { occupiedSeats } from './seats.ts';
import { computeStartBlockedReasons } from './start-match.ts';
import type { ShellDeps } from './shell.ts';
import type { EngineEvent, RoomState } from './types.ts';

export function applyShellEvent(
  prevState: RoomState,
  event: EngineEvent,
  deps: ShellDeps,
  now: number,
  { records, winRecords }: { records: MatchRecord[]; winRecords: MatchRecord[] },
) {
  const state = refreshBeforeEvent(prevState, event, deps.recalculateQuotaSummary);
  const out = reduce(state, event, now, deps.recalculateQuotaSummary, records);
  // Account rooms commit the reset with the same transaction as every other bot edit.
  // Stage the reset now, without enqueuing a second settings write or publishing it yet.
  const reset = deps.commitBots && out.effects.find((e) => e.type === 'persist_bot_wins_reset');
  if (reset) {
    const { botId, at } = reset;
    out.state = reduce(
      out.state,
      { type: 'bot_wins_reset_result', botId, at, ok: true },
      now,
      deps.recalculateQuotaSummary,
      records,
    ).state;
    out.effects = out.effects.filter((effect) => effect !== reset);
  }
  const historyChanged = !!reset || updateMatchHistory(event, records, winRecords);
  const updated = refreshDejavuCount(
    out.state,
    records,
    now,
    historyChanged ? undefined : prevState,
  );
  const nextState = refreshAfterEvent(prevState, updated, event, deps.recalculateQuotaSummary);
  return { prevState, nextState, out, historyChanged };
}

function updateMatchHistory(
  event: EngineEvent,
  records: MatchRecord[],
  winRecords: MatchRecord[],
): boolean {
  if (event.type === 'bot_wins_reset_result') return event.ok;
  if (event.type !== 'match_write_result' || !event.ok) return false;
  records.push(event.record);
  winRecords.push(event.record);
  return true;
}

// Rooms on one server share the installation archive. Track each queued write separately:
// one room finishing its append must not unlock a profile still being saved by another.
type PendingWrite = { profiles: Set<string>; fakeMode: boolean };
const pending = new Set<PendingWrite>();
const listeners = new Set<(write: PendingWrite) => void>();

function affectsLobby(state: RoomState, { profiles, fakeMode }: PendingWrite): boolean {
  return (
    state.phase === 'LOBBY' &&
    state.settings.map === 'dejavu' &&
    state.fakeMode === fakeMode &&
    // A reused synthetic ID can invalidate a scene even for an unrelated roster.
    (fakeMode || occupiedSeats(state).some((p) => p.profileId && profiles.has(p.profileId)))
  );
}

export function historyPending(state: RoomState): boolean {
  for (const write of pending) if (affectsLobby(state, write)) return true;
  return false;
}

export function watchHistory(
  getState: () => RoomState,
  notify: () => void,
  onError: ShellDeps['onAsyncError'],
) {
  const listener = (write: PendingWrite) => {
    if (!affectsLobby(getState(), write)) return;
    // A peer broadcast failure must not interrupt the writer's queue.
    try {
      notify();
    } catch (error) {
      onError?.('history_pending', error);
    }
  };
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function trackMatchWrite(match: RoomState) {
  const profiles = new Set<string>();
  for (const round of match.playedRounds) {
    for (const attempt of round.privateOpening?.attempts ?? []) profiles.add(attempt.profileId);
  }
  if (!profiles.size) return () => {};
  const write = { profiles, fakeMode: match.fakeMode };
  pending.add(write);
  for (const notify of listeners) notify(write);
  return () => {
    pending.delete(write);
    for (const notify of listeners) notify(write);
  };
}

export function historyView(state: RoomState, view: ClientViewState): ClientViewState {
  if (view.phase !== 'LOBBY' || !historyPending(state)) return view;
  return {
    ...view,
    dejavuCount: undefined,
    dejavuUnfilteredCount: undefined,
    ghostChoices: undefined,
    startBlockedReasons: computeStartBlockedReasons(state, true),
  };
}
