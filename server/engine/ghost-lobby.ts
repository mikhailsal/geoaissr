import { randomUUID } from 'node:crypto';
import type { GhostView } from '../../shared/ghost.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import {
  allGhostOptions,
  planGhostRounds,
  type GhostBinding,
  type GhostSource,
} from './ghost-pool.ts';
import { nextBotColor, occupiedSeats, remainingBotSeats } from './seats.ts';
import type { EngineEvent, FinalMatchState, ReduceOutput, RoomState } from './types.ts';

/** Never reinterpret a host selection as the source player's consent, or vice versa. */
export interface GhostConsent extends GhostBinding {
  self: boolean;
}

export interface GhostLobby {
  revision: string;
  options: Map<string, (GhostSource & { token: string })[]>;
  fits: boolean;
}

function revision(state: RoomState, records: readonly MatchRecord[]) {
  const roster = occupiedSeats(state).map((p) => [
    p.id,
    p.profileId,
    p.isHost,
    p.connected,
    p.isSpectator,
    p.finalViewerId,
    p.name,
  ]);
  const { bots, ...rules } = state.settings;
  return JSON.stringify([
    roster,
    rules,
    state.cameraSchedule,
    bots.filter((b) => b.enabled).map((b) => b.id),
    records.length,
    state.ghostBindings,
    state.ghosts?.map(({ id, name }) => [id, name]),
  ]);
}

function currentBindings(state: RoomState) {
  const live = new Set(occupiedSeats(state).map((p) => p.profileId));
  return (state.ghostBindings ?? []).filter((b) => live.has(b.profileId) === b.self);
}

export function clearGhostLobby(state: RoomState): RoomState {
  return {
    ...state,
    ghostMode: undefined,
    ghosts: undefined,
    ghostLobby: undefined,
    ghostBindings: undefined,
    lobbyReadyIds: undefined,
    dejavuCount: undefined,
  };
}

/** Reconcile before broadcasting. A lost intersection invalidates the selection, never
 * silently starts a game with fewer opponents or chooses a different source. */
export function refreshGhostLobby(
  state: RoomState,
  records: readonly MatchRecord[],
  now: number,
  force = false,
): RoomState {
  if (state.phase !== 'LOBBY' || !state.ghostMode) return state;
  if (!force && state.ghostLobby?.revision === revision(state, records)) return state;
  const current = currentBindings(state);
  const { count, plan, seatNames } = planGhostRounds(records, state, now, current);
  const bindings = count ? current : [];
  const ghosts = (state.ghosts ?? []).flatMap((seat) => {
    const name = seatNames.get(seat.id);
    return count && name !== undefined ? [{ ...seat, name }] : [];
  });
  const next = { ...state, ghostBindings: bindings, ghosts };
  const options: GhostLobby['options'] = new Map();
  for (const [viewer, sources] of allGhostOptions(records, next, now, bindings)) {
    options.set(
      viewer,
      sources.map((s) => ({ ...s, token: randomUUID() })),
    );
  }
  return {
    ...next,
    dejavuCount: count,
    lobbyReadyIds: undefined,
    ghostLobby: { revision: revision(next, records), options, fits: !!plan },
  };
}

function canRemove(state: RoomState, viewerId: string, binding: GhostConsent) {
  const player = state.players[viewerId];
  return binding.self ? player?.profileId === binding.profileId : !!player?.isHost;
}

export function ghostView(
  state: RoomState,
  match: FinalMatchState,
  viewerId: string,
): GhostView & { dejavuCount?: number } {
  if (!match.ghostMode) return {};
  const seats = { ghostMode: true as const, ghosts: match.ghosts };
  if (state.phase !== 'LOBBY' || state !== match) return seats;
  const options = state.ghostLobby?.options.get(viewerId);
  if (!options) return {};
  return {
    ...seats,
    dejavuCount: state.dejavuCount ?? 0,
    ghostChoices: options.map(({ token, name, self, count }) => ({ token, name, self, count })),
    removableGhostIds: state.ghostBindings
      ?.filter((b) => canRemove(state, viewerId, b))
      .map((b) => b.id),
  };
}

export function handleGhostSelection(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'add_ghost' | 'remove_ghost' }>,
  records: readonly MatchRecord[],
  now: number,
): ReduceOutput {
  const { playerId } = event;
  const viewer = state.players[playerId];
  if (
    state.phase !== 'LOBBY' ||
    !state.ghostMode ||
    !viewer?.connected ||
    viewer.finalViewerId ||
    viewer.isSpectator ||
    viewer.leftRoom ||
    !viewer.profileId
  )
    return { state, effects: [], ack: 'forbidden' };
  const next = refreshGhostLobby(state, records, now);
  if (next !== state) return { state: next, effects: [], ack: 'invalid' };
  const bindings = state.ghostBindings ?? [];
  if (event.type === 'remove_ghost') {
    const seat = bindings.find((b) => b.id === event.ghostId);
    if (!seat || !canRemove(state, playerId, seat)) return { state, effects: [], ack: 'forbidden' };
    const removed = { ...state, ghostBindings: bindings.filter((b) => b !== seat) };
    return { state: refreshGhostLobby(removed, records, now), effects: [], ack: 'ok' };
  }
  return addGhost(state, playerId, event.token, records, now);
}

function addGhost(
  state: RoomState,
  playerId: string,
  token: string,
  records: readonly MatchRecord[],
  now: number,
): ReduceOutput {
  const bindings = state.ghostBindings ?? [];
  const source = state.ghostLobby?.options.get(playerId)?.find((s) => s.token === token);
  if (!source) return { state, effects: [], ack: 'forbidden' };
  if (!source.count || remainingBotSeats(state) <= 0) return { state, effects: [], ack: 'invalid' };
  const fresh = allGhostOptions(records, state, now, bindings)
    .get(playerId)
    ?.find((s) => s.profileId === source.profileId);
  if (!fresh?.count || fresh.self !== source.self || fresh.name !== source.name)
    return { state, effects: [], ack: 'invalid' };
  const id = randomUUID();
  const seat = { id, name: fresh.name, color: nextBotColor(state), isGhost: true as const };
  const added = {
    ...state,
    ghosts: [...(state.ghosts ?? []), seat],
    ghostBindings: [...bindings, { id, profileId: fresh.profileId, self: fresh.self }],
  };
  return { state: refreshGhostLobby(added, records, now), effects: [], ack: 'ok' };
}

/** Launch revalidates the exact requested set; reconciliation is not a launch fallback. */
export function snapshotGhosts(state: RoomState, records: readonly MatchRecord[], now: number) {
  const bindings = currentBindings(state);
  const seats = state.ghosts ?? [];
  if (
    !bindings.length ||
    bindings.length !== state.ghostBindings?.length ||
    bindings.length !== seats.length ||
    bindings.some((b) => !seats.some((g) => g.id === b.id))
  )
    return;
  const { plan, seatNames } = planGhostRounds(records, state, now, bindings);
  if (seats.some((seat) => seatNames.get(seat.id) !== seat.name)) return;
  return plan;
}
