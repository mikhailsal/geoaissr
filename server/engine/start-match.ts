import { engine, hostMapFailure, participantLimit } from '../../shared/i18n/engine.ts';
import { dejavuShortage } from '../../shared/dejavu.ts';
import { emptyMapRegionReason } from '../../shared/map-availability.ts';
import { isDynamicGoal } from '../../shared/match-goals.ts';
import { MAX_PARTICIPANTS } from '../../shared/protocol.ts';
import { getRegionLabel } from '../../shared/regions.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { botStartProblem } from './bot-eligibility.ts';
import { planMixedCamera } from './camera.ts';
import { buildDejavu, withDejavuEstimate, withGhostEstimate } from './dejavu-match.ts';
import { snapshotGhosts } from './ghost-lobby.ts';
import { createLoadingStateForRound } from './round-loading.ts';
import { occupiedSeats, remainingBotSeats } from './seats.ts';
import type { EngineEvent, ReduceOutput, RoomState } from './types.ts';

export function computeStartBlockedReasons(state: RoomState, historyPending = false): string[] {
  const reasons: string[] = [];
  const remaining = remainingBotSeats(state);
  if (remaining < 0) {
    reasons.push(participantLimit(MAX_PARTICIPANTS, -remaining));
  }
  if (state.settings.winCondition === 'damage') {
    const enabledBots = state.settings.bots.filter((bot) => bot.enabled).length;
    if (occupiedSeats(state).length + enabledBots + (state.ghosts?.length ?? 0) < 2) {
      reasons.push(engine.en.elimination);
    }
  }
  if (state.quotaSummary.needsResetConfirm) {
    reasons.push(engine.en.confirmQuota);
  } else if (!state.quotaSummary.sufficient) {
    reasons.push(state.quotaSummary.exceedsMessage ?? engine.en.matchQuota);
  }

  const hostPlayer = state.playerOrder.map((id) => state.players[id]).find((p) => p?.isHost);
  if (!state.fakeMode && hostPlayer?.mapsError) {
    reasons.push(hostMapFailure(hostPlayer.mapsError));
  }

  for (const bot of state.settings.bots) {
    if (!bot.enabled) continue;
    const problem = botStartProblem(bot, state);
    if (problem) {
      reasons.push(problem);
      break;
    }
  }
  const { map, region } = state.settings;
  if (map === 'dejavu' && historyPending) {
    reasons.push(engine.en.saving);
    return reasons;
  }
  if (state.ghostMode) {
    if (!state.ghosts?.length) reasons.push(engine.en.addGhost);
    else if (!state.ghostLobby?.fits) reasons.push(engine.en.notEnoughShared);
    return reasons;
  }
  const emptyReason =
    map === 'dejavu'
      ? dejavuShortage(
          state.dejavuCount ?? 0,
          isDynamicGoal(state.settings) ? 1 : state.settings.rounds,
          state.dejavuFilters,
        )
      : emptyMapRegionReason(map, region, getRegionLabel(region));
  if (emptyReason) reasons.push(emptyReason);
  return reasons;
}

type StartMatchEvent = Extract<EngineEvent, { type: 'start_match' }>;

function startConfirmationError(
  state: RoomState,
  { confirmedReaders, legacyLobby }: StartMatchEvent,
): 'invalid' | 'forbidden' | undefined {
  if (confirmedReaders && confirmedReaders.gen !== state.gen) {
    return 'invalid';
  }
  // Legacy tabs cannot silently skip a guest who deliberately withdrew readiness.
  const checkGuests = !legacyLobby || state.lobbyCancellation !== undefined;
  const currentWarning = (confirmedReaders?.cancellation ?? 0) === (state.lobbyCancellation ?? 0);
  const unconfirmed = Object.values(state.players).some(
    (p) =>
      p.connected &&
      (p.finalViewerId || (checkGuests && !p.isHost && !state.lobbyReadyIds?.includes(p.id))) &&
      (!currentWarning || !confirmedReaders?.playerIds.includes(p.id)),
  );
  return unconfirmed ? 'forbidden' : undefined;
}

export function handleStartMatch(
  state: RoomState,
  event: StartMatchEvent,
  now: number,
  records: readonly MatchRecord[],
  refreshQuota?: (state: RoomState) => RoomState['quotaSummary'],
): ReduceOutput {
  const host = state.players[event.playerId];
  if (!host?.isHost) return { state, effects: [], ack: 'forbidden' };
  if (state.phase !== 'LOBBY' || host.finalViewerId) return { state, effects: [], ack: 'invalid' };
  const ghostPlan = state.ghostMode ? snapshotGhosts(state, records, now) : undefined;
  if (state.ghostMode && (!ghostPlan || !state.ghostLobby?.fits))
    return { state, effects: [], ack: 'invalid' };
  const pool = ghostPlan
    ? { profiles: ghostPlan.profiles, remaining: [] }
    : state.settings.map === 'dejavu'
      ? buildDejavu(state, records, now)
      : undefined;
  if (pool) {
    const estimated = ghostPlan
      ? withGhostEstimate(state, ghostPlan)
      : withDejavuEstimate(state, pool);
    // A fresh intersection can change the cost even when the count stays the same.
    state =
      refreshQuota && estimated.dejavuLockedOnly !== state.dejavuLockedOnly
        ? { ...estimated, quotaSummary: refreshQuota(estimated) }
        : estimated;
  }
  if (computeStartBlockedReasons(state).length > 0) {
    return { state, effects: [], ack: 'invalid' };
  }
  const rejection = startConfirmationError(state, event);
  if (rejection) return { state, effects: [], ack: rejection };
  const freshState: RoomState = {
    ...state,
    ...(pool && {
      dejavu: structuredClone(pool),
      dejavuCount: undefined,
      dejavuUnfilteredCount: undefined,
    }),
    ghostLobby: undefined,
    ghostBindings: undefined,
    ghostPlan: ghostPlan && structuredClone(ghostPlan),
    previousFinal: undefined,
    lobbyReadyIds: undefined,
    lobbyCancelledIds: undefined,
    lobbyCancelledProfiles: undefined,
    lobbyCancellation: undefined,
    players: state.previousFinal
      ? Object.fromEntries(
          Object.entries(state.players).map(([id, p]) => [id, { ...p, finalViewerId: undefined }]),
        )
      : state.players,
    cameraSchedule: planMixedCamera(state.settings, state),
    matchStartedAt: new Date(now).toISOString(),
    usedCountryIds: [],
    playedRounds: [],
    humanVsAiTotal: { humans: 0, ai: 0 },
    matchWriteError: undefined,
    tunnel: { ...state.tunnel, changedSinceStart: false },
  };
  const next = createLoadingStateForRound(freshState, 1, now);
  return {
    state: next.nextState,
    effects: state.previousFinal ? [{ type: 'clear_thumbs' }, ...next.effects] : next.effects,
    ack: 'ok',
  };
}
