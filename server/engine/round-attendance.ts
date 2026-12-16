import type { RoomState } from './types.ts';

export function getPlayingConnected(state: RoomState): Array<RoomState['players'][string]> {
  return state.playerOrder
    .map((id) => state.players[id])
    .filter((p): p is RoomState['players'][string] => Boolean(p && p.connected && !p.isSpectator));
}

/** An automatic round with nobody playing can seat guests before the timer starts. */
export function seatSpectatorsInEmptyLoadingRound(state: RoomState, now: number): RoomState {
  const active = state.loadingOrActive;
  if (state.phase !== 'ROUND_LOADING' || state.settings.pauseEveryRounds === 1 || !active)
    return state;
  if (getPlayingConnected(state).length > 0) return state;
  const arrivals = state.playerOrder.flatMap((id) => {
    const player = state.players[id];
    return player?.connected && player.isSpectator ? [player] : [];
  });
  if (!arrivals.length) return state;
  const players = { ...state.players };
  const humanGuesses = { ...active.humanGuesses };
  for (const player of arrivals) {
    players[player.id] = { ...player, isSpectator: false };
    humanGuesses[player.id] = { pin: null, confirmed: false, confirmedAt: null };
  }
  return {
    ...state,
    players,
    loadingOrActive: {
      ...active,
      humanGuesses,
      countdownStartsAt: null,
      startImagesReadyAt: active.target ? now : active.startImagesReadyAt,
    },
  };
}
