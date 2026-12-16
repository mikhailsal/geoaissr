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
  if (state.results.autoAdvanceAt !== undefined) return { state, effects: [], ack: 'forbidden' };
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
  const at = state.results?.autoAdvanceAt;
  if (state.phase !== 'ROUND_RESULTS' || at === undefined) return { state, effects: [] };
  if (now >= at) return advanceFromResults(state, now);
  // A wall-clock adjustment can leave the clock behind when the one-shot timer fires.
  const { matchId, gen } = state;
  return {
    state,
    effects: [{ type: 'schedule_deadline', matchId, gen, kind: 'results', atMs: at }],
  };
}
