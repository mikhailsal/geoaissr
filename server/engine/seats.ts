import type { LobbySummary } from '../../shared/protocol.ts';
import type { ActiveRoundState, PlayerState, RoomState } from './types.ts';

/** Temporary disconnects reserve seats; retained scores from explicit departures do not. */
export function occupiedSeats(state: RoomState): PlayerState[] {
  return state.playerOrder
    .map((id) => state.players[id])
    .filter((p): p is PlayerState => Boolean(p && !p.leftRoom));
}

export function playingHumansInRound(state: RoomState, active: ActiveRoundState): PlayerState[] {
  return occupiedSeats(state).filter(
    (p) => !p.isSpectator && active.humanGuesses[p.id] !== undefined,
  );
}

export function computeLobbySummary(state: RoomState): LobbySummary {
  const players = occupiedSeats(state);
  const humans = players.filter((p) => p.connected).map((p) => p.name);
  const disconnected = players.filter((p) => !p.connected).map((p) => p.name);
  const aiCount = state.settings.bots.filter((b) => b.enabled).length;
  const usedColors = [...players.map((p) => p.color), ...state.settings.bots.map((b) => b.color)];
  return {
    humans,
    aiCount,
    disconnected,
    phase: state.phase,
    roundNumber: state.roundNumber,
    totalRounds: state.settings.rounds,
    usedColors,
  };
}
