import { onStartingRoster, revisitTarget } from './dejavu-match.ts';
import { finishForfeitIfDecided } from './final.ts';
import { withClientError } from './opening-view.ts';
import { maybeStartCountdown } from './round.ts';
import type { EngineEvent, ReduceOutput, RoomState } from './types.ts';

/** The browser can request one exact metadata lookup, never choose or discard a target. */
export function handleClientError(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'client_error' }>,
): ReduceOutput {
  const player = state.players[event.playerId];
  if (!player || (event.gen !== undefined && event.gen !== state.gen))
    return { state, effects: [] };
  const players = { ...state.players, [player.id]: withClientError(player, event) };
  const active = state.loadingOrActive;
  const candidate = state.dejavu?.pending;
  if (
    event.source !== 'pano' ||
    event.code !== 'ZERO_RESULTS' ||
    event.gen !== state.gen ||
    state.phase !== 'ROUND_LOADING' ||
    !candidate ||
    !active?.target ||
    active.target.panoId !== candidate.panoId ||
    active.revisitCheck ||
    !player.connected ||
    player.leftRoom ||
    player.isSpectator ||
    player.panoLoaded ||
    !active.humanGuesses[player.id] ||
    !onStartingRoster(state, player)
  )
    return { state: { ...state, players }, effects: [] };

  return {
    state: {
      ...state,
      players,
      loadingOrActive: {
        ...active,
        revisitCheck: active.countdownStartsAt === null ? 'pending' : 'elapsed',
        countdownStartsAt: null,
      },
    },
    effects: [
      {
        type: 'verify_revisit',
        matchId: state.matchId,
        gen: state.gen,
        roundNumber: state.roundNumber,
        map: 'dejavu',
        region: state.settings.region,
        excludeCountryIds: [],
        withBots: false,
        revisit: revisitTarget(candidate),
      },
    ],
  };
}

/** Available or inconclusive: keep the original target, images, and readiness deadline. */
export function resumeRevisit(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'revisit_checked' }>,
  now: number,
): ReduceOutput {
  const active = state.loadingOrActive;
  if (
    state.phase !== 'ROUND_LOADING' ||
    event.matchId !== state.matchId ||
    event.gen !== state.gen ||
    event.roundNumber !== state.roundNumber ||
    !active?.revisitCheck ||
    active.revisitCheck === 'done'
  )
    return { state, effects: [] };
  const resumed: RoomState = { ...state, loadingOrActive: { ...active, revisitCheck: 'done' } };
  return (
    finishForfeitIfDecided(resumed, now) ??
    maybeStartCountdown(resumed, now, active.revisitCheck === 'elapsed')
  );
}
