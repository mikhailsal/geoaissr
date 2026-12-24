import { MAX_HUMANS, MAX_PARTICIPANTS } from '../../shared/protocol.ts';
import { onStartingRoster } from './dejavu-match.ts';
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
    return player?.connected && player.isSpectator && onStartingRoster(state, player)
      ? [player]
      : [];
  });
  if (!arrivals.length) return state;
  const players = { ...state.players };
  // Nobody has played yet. Only explicit departures free a slot; a disconnected
  // player can still return to this round, even after the countdown resumes.
  const humanGuesses: typeof active.humanGuesses = {};
  for (const [id, guess] of Object.entries(active.humanGuesses)) {
    const player = players[id];
    if (player?.leftRoom) players[id] = { ...player, isSpectator: true };
    else humanGuesses[id] = guess;
  }
  const capacity = Math.min(MAX_HUMANS, MAX_PARTICIPANTS - Object.keys(active.bots).length);
  const available = capacity - Object.keys(humanGuesses).length;
  if (available <= 0) return state;
  for (const player of arrivals.slice(0, available)) {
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
