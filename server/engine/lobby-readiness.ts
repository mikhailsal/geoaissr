import type { EngineEvent, ReduceOutput, RoomState } from './types.ts';

export function handleLobbyReady(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'lobby_ready' }>,
): ReduceOutput {
  const player = state.players[event.playerId];
  if (state.phase !== 'LOBBY' || event.gen !== state.gen)
    return { state, effects: [], ack: 'invalid' };
  if (!player?.connected || player.isHost || player.finalViewerId) {
    return { state, effects: [], ack: 'forbidden' };
  }
  const ids = state.lobbyReadyIds ?? [];
  if (ids.includes(player.id)) return { state, effects: [], ack: 'ok' };
  return { state: { ...state, lobbyReadyIds: [...ids, player.id] }, effects: [], ack: 'ok' };
}
