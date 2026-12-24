import { isDynamicGoal } from '../../shared/match-goals.ts';
import { isLastRound } from './goals.ts';
import { finishMatch } from './final.ts';
import { createLoadingStateForRound } from './round.ts';
import type { EngineEvent, ReduceOutput, RoomState } from './types.ts';

export function advanceFromResults(state: RoomState, now: number): ReduceOutput {
  if (state.phase !== 'ROUND_RESULTS' || !state.results) return { state, effects: [] };
  if (isLastRound(state)) {
    return finishMatch(state, now, []);
  }

  if (
    isDynamicGoal(state.settings) &&
    (!state.quotaSummary.sufficient || state.quotaSummary.needsResetConfirm)
  ) {
    // Leave the preview open for a manual retry after quota becomes available.
    const results = { ...state.results, autoAdvance: false, awaitingPlayers: false };
    return { state: { ...state, results }, effects: [] };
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
  const next = advanceFromResults(state, now);
  return { ...next, ack: next.state.phase === 'ROUND_RESULTS' ? 'invalid' : 'ok' };
}

export function handleResultsDeadline(state: RoomState, now: number): ReduceOutput {
  const { results } = state;
  if (state.phase !== 'ROUND_RESULTS' || !results?.autoAdvance) return { state, effects: [] };
  if (isLastRound(state) || hasNextRoundPlayer(state)) {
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
