import type { EngineEvent, ReduceOutput, RoomState } from './types.ts';

export function handleLobbyReady(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'lobby_ready' | 'lobby_unready' }>,
): ReduceOutput {
  const player = state.players[event.playerId];
  if (state.phase !== 'LOBBY' || event.gen !== state.gen)
    return { state, effects: [], ack: 'invalid' };
  if (!player?.connected || player.isHost || player.finalViewerId) {
    return { state, effects: [], ack: 'forbidden' };
  }
  const ids = state.lobbyReadyIds ?? [];
  const ready = event.type === 'lobby_ready';
  if (ids.includes(player.id) === ready) return { state, effects: [], ack: 'ok' };
  const cancelled = state.lobbyCancelledIds ?? [];
  return {
    state: {
      ...state,
      lobbyReadyIds: ready ? [...ids, player.id] : ids.filter((id) => id !== player.id),
      lobbyCancelledIds: ready
        ? cancelled.filter((id) => id !== player.id)
        : [...cancelled, player.id],
      lobbyCancellation: ready ? state.lobbyCancellation : (state.lobbyCancellation ?? 0) + 1,
    },
    effects: [],
    ack: 'ok',
  };
}
