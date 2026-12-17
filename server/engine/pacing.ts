import { createLoadingStateForRound } from './round.ts';
import type { EngineEffect, EngineEvent, ReduceOutput, RoomState } from './types.ts';

export function advanceFromResults(state: RoomState, now: number): ReduceOutput {
  if (state.phase !== 'ROUND_RESULTS' || !state.results) return { state, effects: [] };
  if (state.roundNumber >= state.settings.rounds) {
    const effects: EngineEffect[] = [];
    if (state.playedRounds.length > 0) {
      effects.push({ type: 'append_match_record', match: state, endedAt: now });
    }
    return {
      state: { ...state, gen: state.gen + 1, phase: 'FINAL', results: null },
      effects,
    };
  }

  const next = createLoadingStateForRound(state, state.roundNumber + 1, now);
  return {
    state: next.nextState,
    effects: next.effects,
  };
}

export function handleNextRound(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'next_round' | 'ready_next' }>,
  now: number,
): ReduceOutput {
  if (
    state.phase !== 'ROUND_RESULTS' ||
    !state.results ||
    event.roundNumber !== state.roundNumber
  ) {
    return { state, effects: [], ack: 'round_over' };
  }
  if (state.results.autoAdvance) return { state, effects: [], ack: 'forbidden' };
  const player = state.players[event.playerId];
  const { readyIds } = state.results;
  if (event.type === 'ready_next') {
    if (!player || player.isHost) return { state, effects: [], ack: 'forbidden' };
    if (event.matchId !== state.matchId) return { state, effects: [], ack: 'round_over' };
    if (readyIds.includes(player.id)) return { state, effects: [], ack: 'ok' };
    const results = { ...state.results, readyIds: [...readyIds, player.id] };
    return { state: { ...state, results }, effects: [], ack: 'ok' };
  }
  if (!player?.isHost) return { state, effects: [], ack: 'forbidden' };
  const notReady = Object.values(state.players).some(
    (p) => !p.isHost && p.connected && !readyIds.includes(p.id),
  );
  if (!event.force && notReady) return { state, effects: [], ack: 'forbidden' };
  return { ...advanceFromResults(state, now), ack: 'ok' };
}

export function handleResultsDeadline(state: RoomState, now: number): ReduceOutput {
  const { results } = state;
  if (state.phase !== 'ROUND_RESULTS' || !results?.autoAdvance) return { state, effects: [] };
  if (state.roundNumber >= state.settings.rounds || hasNextRoundPlayer(state)) {
    return advanceFromResults(state, now);
  }
  if (results.awaitingPlayers) return { state, effects: [] };
  return { state: { ...state, results: { ...results, awaitingPlayers: true } }, effects: [] };
}

function hasNextRoundPlayer(state: RoomState): boolean {
  // The next round promotes every roster member, including current spectators.
  return state.playerOrder.some((id) => state.players[id]?.connected);
}

export function resumeAutomaticResults(joined: ReduceOutput, now: number): ReduceOutput {
  if (!joined.state.results?.awaitingPlayers || !hasNextRoundPlayer(joined.state)) return joined;
  const advanced = handleResultsDeadline(joined.state, now);
  return { ...joined, state: advanced.state, effects: [...joined.effects, ...advanced.effects] };
}
