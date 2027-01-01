import type { EngineEvent, ReduceOutput, RoomState } from './types.ts';

export function forgetLobbySeat(state: RoomState, playerId: string) {
  const profile = state.players[playerId]?.profileId;
  const cancelled = state.lobbyCancelledIds;
  const profiles = state.lobbyCancelledProfiles ?? [];
  return {
    lobbyReadyIds: state.lobbyReadyIds?.filter((id) => id !== playerId),
    lobbyCancelledIds: cancelled?.filter((id) => id !== playerId),
    ...(profile &&
      cancelled?.includes(playerId) &&
      !profiles.includes(profile) && {
        lobbyCancelledProfiles: [...profiles, profile],
      }),
  };
}

export function lobbyReminderMuted(state: RoomState, viewerId: string): boolean {
  const profile = state.players[viewerId]?.profileId;
  return Boolean(
    state.lobbyCancelledIds?.includes(viewerId) ||
    (profile && state.lobbyCancelledProfiles?.includes(profile)),
  );
}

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
      lobbyCancelledProfiles: ready
        ? state.lobbyCancelledProfiles?.filter((id) => id !== player.profileId)
        : state.lobbyCancelledProfiles,
      lobbyCancellation: ready ? state.lobbyCancellation : (state.lobbyCancellation ?? 0) + 1,
    },
    effects: [],
    ack: 'ok',
  };
}
