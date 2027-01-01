import { engine } from '../../shared/i18n/engine.ts';
import { isDynamicGoal } from '../../shared/match-goals.ts';
import { ensureRoundCamera } from './camera.ts';
import { isLastRound } from './goals.ts';
import { exhausted, onStartingRoster } from './dejavu-match.ts';
import { finishExhausted, finishMatch } from './final.ts';
import { handlePlayerJoinOrReclaim } from './lobby.ts';
import { createLoadingStateForRound, maybeStartCountdown } from './round.ts';
import type { EngineEvent, PlayerState, ReduceOutput, RoomState } from './types.ts';

export function advanceFromResults(state: RoomState, now: number): ReduceOutput {
  if (state.phase !== 'ROUND_RESULTS' || !state.results) return { state, effects: [] };
  if (isLastRound(state)) {
    return finishMatch(state, now, []);
  }

  const currentResults = state.results;
  if (state.ghostPlan) state = ensureRoundCamera(state, state.roundNumber + 1);
  if (exhausted(state, state.roundNumber + 1)) return finishExhausted(state, now);
  if (
    isDynamicGoal(state.settings) &&
    (!state.quotaSummary.sufficient || state.quotaSummary.needsResetConfirm)
  ) {
    // Leave the preview open for a manual retry after quota becomes available.
    const results = { ...currentResults, autoAdvance: false, awaitingPlayers: false };
    return { state: { ...state, results }, effects: [] };
  }
  const next = createLoadingStateForRound(state, state.roundNumber + 1, now);
  return {
    state: next.nextState,
    effects: next.effects,
  };
}

// A returning Déjà Vu guest may play next round but have no seat on this results screen.
function canReady(state: RoomState, player: PlayerState): boolean {
  return !state.dejavu || (!player.isSpectator && onStartingRoster(state, player));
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
    if (!player || player.isHost || !canReady(state, player))
      return { state, effects: [], ack: 'forbidden' };
    if (event.matchId !== state.matchId) return { state, effects: [], ack: 'round_over' };
    if (readyIds.includes(player.id)) return { state, effects: [], ack: 'ok' };
    const results = { ...state.results, readyIds: [...readyIds, player.id] };
    return { state: { ...state, results }, effects: [], ack: 'ok' };
  }
  if (!player?.isHost) return { state, effects: [], ack: 'forbidden' };
  const notReady = Object.values(state.players).some(
    (p) => !p.isHost && p.connected && canReady(state, p) && !readyIds.includes(p.id),
  );
  if (!event.force && notReady) return { state, effects: [], ack: 'forbidden' };
  const next = advanceFromResults(state, now);
  return { ...next, ack: next.state.phase === 'ROUND_RESULTS' ? 'invalid' : 'ok' };
}

export function handleResultsDeadline(state: RoomState, now: number): ReduceOutput {
  const { results } = state;
  if (state.phase !== 'ROUND_RESULTS' || !results?.autoAdvance) return { state, effects: [] };
  if (state.ghostPlan && !isLastRound(state))
    state = ensureRoundCamera(state, state.roundNumber + 1);
  if (isLastRound(state) || exhausted(state, state.roundNumber + 1) || hasNextRoundPlayer(state)) {
    return advanceFromResults(state, now);
  }
  if (results.awaitingPlayers) return { state, effects: [] };
  return { state: { ...state, results: { ...results, awaitingPlayers: true } }, effects: [] };
}

function hasNextRoundPlayer(state: RoomState): boolean {
  return state.playerOrder.some((id) => {
    const player = state.players[id];
    return player?.connected && onStartingRoster(state, player);
  });
}

type Arrival = Extract<
  EngineEvent,
  { type: 'player_join' | 'player_reconnect' | 'player_reclaim_nick' }
>;

function applyArrival(state: RoomState, event: Arrival): ReduceOutput {
  switch (event.type) {
    case 'player_join':
      return handlePlayerJoinOrReclaim(state, { kind: 'join', ...event });
    case 'player_reconnect':
      if (
        state.dejavu &&
        event.profileId !== undefined &&
        state.players[event.playerId]?.profileId !== event.profileId
      )
        return { state, effects: [], ack: 'forbidden' };
      return handlePlayerJoinOrReclaim(state, { kind: 'reconnect', ...event });
    case 'player_reclaim_nick':
      return handlePlayerJoinOrReclaim(state, { kind: 'reclaim', ...event });
  }
}

export function handleArrival(
  state: RoomState,
  event: Arrival,
  now: number,
  refreshQuota?: (state: RoomState) => RoomState['quotaSummary'],
): ReduceOutput {
  const joined = applyArrival(state, event);
  if (joined.state.phase === 'ROUND_LOADING') {
    const next = maybeStartCountdown(joined.state, now, false);
    return { ...joined, state: next.state, effects: [...joined.effects, ...next.effects] };
  }
  // Standalone rooms pay for every seat, including the spectator waking the preview.
  if (
    refreshQuota &&
    joined.state.phase === 'ROUND_RESULTS' &&
    isDynamicGoal(joined.state.settings)
  ) {
    joined.state = { ...joined.state, quotaSummary: refreshQuota(joined.state) };
  }
  if (!joined.state.results?.awaitingPlayers || !hasNextRoundPlayer(joined.state)) return joined;
  const advanced = handleResultsDeadline(joined.state, now);
  return { ...joined, state: advanced.state, effects: [...joined.effects, ...advanced.effects] };
}

/** A provider miss discards the reservation. Reuse the camera and round number, never the generation. */
export function skipUnavailable(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'revisit_unavailable' }>,
  now: number,
): ReduceOutput {
  if (
    !state.dejavu?.pending ||
    state.phase !== 'ROUND_LOADING' ||
    !state.loadingOrActive ||
    (state.loadingOrActive.target &&
      (!state.loadingOrActive.revisitCheck || state.loadingOrActive.revisitCheck === 'done')) ||
    event.matchId !== state.matchId ||
    event.gen !== state.gen ||
    event.roundNumber !== state.roundNumber
  )
    return { state, effects: [] };
  if (exhausted(state, state.roundNumber)) return finishExhausted(state, now);
  const next = createLoadingStateForRound(state, state.roundNumber, now);
  return {
    state: next.nextState,
    effects: [
      { type: 'stop_all_bots', reason: engine.en.panoramaUnavailable },
      { type: 'clear_round_images' },
      ...next.effects,
    ],
  };
}
