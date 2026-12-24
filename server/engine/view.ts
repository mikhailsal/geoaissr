import { archivedCamera, cameraView } from './camera.ts';
import { playedCamera } from '../../shared/camera.ts';
import { occupiedSeats, playingColors, playingHumansInRound, remainingBotSeats } from './seats.ts';
import { blockSizeAtResults } from '../../shared/round-pacing.ts';
import { botGuessTrail } from '../../shared/guess-trail.ts';
import { emptyMapRegionReason } from '../../shared/map-availability.ts';
import { botStartProblem } from './bot-eligibility.ts';
import {
  COUNTDOWN_MS,
  MAX_PARTICIPANTS,
  type ClientViewState,
  type PlayerView,
  type RoundResultEntryView,
} from '../../shared/protocol.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import { getRegionLabelRu } from '../../shared/regions.ts';
import { accountingFields } from './bot-accounting.ts';
import { goalFields, isDynamicGoal, type GoalProgress } from '../../shared/match-goals.ts';
import { matchProgress, scoreLimitNotice } from './goals.ts';
import { blockRankings, computeFinalRankings, finalGoalFields } from './match-rankings.ts';
import { finalForViewer } from './final.ts';
import type { FinalMatchState, RoomState } from './types.ts';

export function computeStartBlockedReasons(state: RoomState): string[] {
  const reasons: string[] = [];
  const remaining = remainingBotSeats(state);
  if (remaining < 0) {
    reasons.push(
      `В партии не больше ${MAX_PARTICIPANTS} участников. Отключите лишних ИИ: ${-remaining}.`,
    );
  }
  if (state.settings.winCondition === 'damage') {
    const enabledBots = state.settings.bots.filter((bot) => bot.enabled).length;
    if (occupiedSeats(state).length + enabledBots < 2) {
      reasons.push('Для игры на выбывание нужны хотя бы два участника. Можно добавить ИИ.');
    }
  }
  if (state.quotaSummary.needsResetConfirm) {
    reasons.push('До старта требуется подтверждение сброса квоты');
  } else if (!state.quotaSummary.sufficient) {
    reasons.push(state.quotaSummary.exceedsMessage ?? 'Недостаточно квот Google API на партию');
  }

  const hostPlayer = state.playerOrder.map((id) => state.players[id]).find((p) => p?.isHost);
  if (!state.fakeMode && hostPlayer?.mapsError) {
    reasons.push(`Карта у хоста не загрузилась: ${hostPlayer.mapsError}`);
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
  const emptyReason = emptyMapRegionReason(map, region, getRegionLabelRu(region));
  if (emptyReason) reasons.push(emptyReason);
  return reasons;
}

function projectPlayers(
  state: RoomState,
  colors: ReturnType<typeof playingColors>['humans'],
): PlayerView[] {
  const active = state.loadingOrActive;
  const players: PlayerView[] = [];
  for (const id of state.playerOrder) {
    const p = state.players[id];
    if (!p) continue;
    const hg = active?.humanGuesses[id];
    const color = colors.get(id) ?? p.color;
    players.push({
      wins6h: p.profileId ? (state.wins6h.byProfileId[p.profileId] ?? 0) : 0,
      id: p.id,
      name: p.name,
      color,
      ...(color !== p.color ? { preferredColor: p.color } : {}),
      avatar: p.avatar,
      isHost: p.isHost,
      connected: p.connected,
      viewingFinal: p.finalViewerId ? true : undefined,
      isSpectator: p.isSpectator,
      mapsError: p.mapsError,
      panoLoaded: p.panoLoaded,
      hasPin: Boolean(hg?.pin),
      confirmed: Boolean(hg?.confirmed),
      totalScore: p.totalScore,
      answeredRounds: p.answeredRounds,
      totalDistanceKm: p.totalDistanceKm,
    });
  }
  return players;
}

function projectRoundCamera(
  state: RoomState,
  viewerId: string,
  target: NonNullable<RoomState['loadingOrActive']>['target'],
) {
  if (!target) return {};
  if (target.nmpzFrame) {
    const { width, height, heading, url, displaySize, tiles } = target.nmpzFrame;
    const player = state.players[viewerId];
    const participating =
      player?.connected &&
      !player.leftRoom &&
      !player.isSpectator &&
      state.loadingOrActive?.humanGuesses[viewerId] !== undefined;
    const tilePlan = state.fakeMode
      ? target.nmpzFrame.tilePlan
      : participating
        ? tiles?.forViewer(viewerId, true)
        : undefined;
    return {
      nmpzFrame: {
        width,
        height,
        heading,
        url,
        ...(displaySize && { displaySize }),
        ...(tilePlan && { tilePlan }),
        ...(!state.fakeMode && tiles === undefined && { panoramaId: target.panoId }),
        ...(!state.fakeMode && tiles !== undefined && !tilePlan && { hdUnavailable: true }),
      },
    };
  }
  return { panoId: target.panoId, fakeSceneIndex: target.fakeSceneIndex };
}

function projectLoading(state: RoomState, viewerId: string): ClientViewState['loading'] {
  const active = state.loadingOrActive;
  if (state.phase !== 'ROUND_LOADING' || !active) return undefined;
  const waitingFor = state.playerOrder
    .map((id) => state.players[id])
    .filter((p): p is NonNullable<typeof p> =>
      Boolean(p && p.connected && !p.isSpectator && !p.panoLoaded),
    )
    .map((p) => p.name);
  return {
    waitingFor,
    startedLoadingAt: active.startedLoadingAt,
    countdownStartsAt: active.countdownStartsAt,
    countdownSeconds:
      active.countdownStartsAt !== null ? (state.timing?.countdownMs ?? COUNTDOWN_MS) / 1000 : null,
    prepError: active.prepError,
    ...projectRoundCamera(state, viewerId, active.target),
  };
}

function projectActive(state: RoomState, viewerId: string, now: number): ClientViewState['active'] {
  const active = state.loadingOrActive;
  if (state.phase !== 'ROUND_ACTIVE' || !active || !active.target) return undefined;
  const myGuess = active.humanGuesses[viewerId];
  const playingHumans = playingHumansInRound(state, active);
  const confirmedCount = playingHumans.filter((p) => active.humanGuesses[p.id]?.confirmed).length;

  return {
    ...(active.blinkEndsAt === undefined || now < active.blinkEndsAt
      ? projectRoundCamera(state, viewerId, active.target)
      : {}),
    blinkEndsAt: active.blinkEndsAt,
    endsAt: active.endsAt ?? active.roundDeadlineAt ?? 0,
    allHumansConfirmed: active.allHumansConfirmedAt !== null,
    myPin: myGuess?.pin ?? null,
    myConfirmed: Boolean(myGuess?.confirmed),
    confirmedCount,
    playingHumanCount: playingHumans.length,
    botProgress: Object.values(active.bots).map((b) => ({
      wins6h: state.wins6h.byBotId[b.slotId] ?? 0,
      id: b.slotId,
      name: b.name,
      color: b.color,
      turnsUsed: b.turnsUsed,
      moveLimit: b.moveLimit,
      status: b.status,
      ...(b.status === 'thinking' && b.guessFinalized === true ? { answered: true as const } : {}),
      abortReason: b.abortReason,
      ...(b.playStyle ? { playStyle: b.playStyle } : {}),
    })),
  };
}

/**
 * Raw CLI output (paths, tool errors, anything the masking missed) is for the host who runs the
 * bots. Other viewers still get the abort reason, just not the dump.
 */
function forViewer<T extends { diagnosticsTail?: string }>(entry: T, viewerIsHost: boolean): T {
  if (viewerIsHost || entry.diagnosticsTail === undefined) return entry;
  return { ...entry, diagnosticsTail: undefined };
}

function projectResults(
  state: RoomState,
  viewerId: string,
  viewerIsHost: boolean,
  progress: GoalProgress,
): ClientViewState['results'] {
  const res = state.results;
  if (state.phase !== 'ROUND_RESULTS' || !res) return undefined;
  const matchStandings = state.settings.showMatchStandings
    ? computeFinalRankings(state, progress).map(({ rank, item }) => ({
        id: item.id,
        name: item.name,
        rank,
        totalScore: item.totalScore,
        ...(progress.damage && {
          contestScore: progress.damage.find((seat) => seat.id === item.id)?.score,
        }),
      }))
    : undefined;
  return {
    completion: res.completion,
    autoAdvance: res.autoAdvance,
    pausedForInactivity: res.pausedForInactivity,
    awaitingPlayers: res.awaitingPlayers,
    block: projectBlock(state, viewerId, matchStandings),
    myPinFeedback: state.playedRounds.at(-1)?.humanPinFeedback?.[viewerId],
    readyIds: res.readyIds,
    targetLat: res.target.lat,
    targetLng: res.target.lng,
    countryNameRu: res.target.countryNameRu,
    entries: res.entries.map((entry) => ({
      ...forViewer(entry, viewerIsHost),
      wins6h: entry.isAi
        ? (state.wins6h.byBotId[entry.id] ?? 0)
        : (state.wins6h.byProfileId[state.players[entry.id]?.profileId ?? ''] ?? 0),
    })),
    ...(matchStandings ? { matchStandings } : {}),
    humanVsAi: res.humanVsAi,
  };
}

export function projectFinalBotCard(
  state: RoomState,
  viewerId: string,
  gen: number,
  roundNumber: number,
  botId: string,
): RoundResultEntryView | null {
  const viewer = state.players[viewerId];
  if (!viewer) return null;
  const final = finalForViewer(state, viewerId);
  const rounds = final?.gen === gen ? final.playedRounds : blockReplayRounds(state, gen);
  const round = rounds?.find((r) => r.roundNumber === roundNumber);
  const entry = round?.entriesByParticipant[botId];
  if (!entry?.isAi) return null;
  return { ...forViewer(entry, viewer.isHost), wins6h: state.wins6h.byBotId[entry.id] ?? 0 };
}

function projectFinal(
  state: FinalMatchState,
  viewerId: string,
  wins6h: RoomState['wins6h'],
  progress: GoalProgress,
): ClientViewState['final'] {
  const ranked = computeFinalRankings(state, progress);
  const standings = ranked.map(({ rank, item }) => ({
    wins6h: item.isAi
      ? (wins6h.byBotId[item.id] ?? 0)
      : (wins6h.byProfileId[state.players[item.id]?.profileId ?? ''] ?? 0),
    id: item.id,
    name: item.name,
    color: item.color,
    isAi: item.isAi,
    rank,
    totalScore: item.totalScore,
    answeredRounds: item.answeredRounds,
    perRound: state.playedRounds.map((round) => {
      const entry = round.entriesByParticipant[item.id];
      return {
        roundNumber: round.roundNumber,
        played: Boolean(entry && entry.distanceKm !== null),
        score: entry ? entry.roundScore : null,
        distanceKm: entry ? entry.distanceKm : null,
      };
    }),
  }));
  const rounds = projectArchivedRounds(state, viewerId, wins6h);
  const hasHuman = standings.some((s) => !s.isAi);
  const hasAi = standings.some((s) => s.isAi);
  return {
    ...finalGoalFields(state, progress),
    rounds,
    standings,
    humanVsAi: {
      visible: hasHuman && hasAi && state.playedRounds.length > 0,
      humansTotal: state.humanVsAiTotal.humans,
      aiTotal: state.humanVsAiTotal.ai,
    },
  };
}

function projectArchivedRounds(
  state: FinalMatchState,
  viewerId: string,
  wins6h: RoomState['wins6h'],
  rounds = state.playedRounds,
) {
  const camera = archivedCamera(state);
  return rounds.map((round) => ({
    roundNumber: round.roundNumber,
    camera: playedCamera(camera, round.roundNumber),
    targetLat: round.target.lat,
    targetLng: round.target.lng,
    countryNameRu: round.target.countryNameRu,
    entries: Object.values(round.entriesByParticipant)
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        color: entry.color,
        isAi: entry.isAi,
        rank: entry.rank,
        lat: entry.lat,
        lng: entry.lng,
        distanceKm: entry.distanceKm,
        roundScore: entry.roundScore,
        correctCountry: entry.correctCountry,
        countryBonusPoints: entry.countryBonusPoints,
        guessTrail: entry.isAi
          ? botGuessTrail(entry.journal, entry)
          : entry.id === viewerId
            ? round.humanGuessTrails?.[entry.id]
            : undefined,
        pinFeedback:
          !entry.isAi && entry.id === viewerId ? round.humanPinFeedback?.[entry.id] : undefined,
        ...accountingFields(entry),
        wins6h: entry.isAi
          ? (wins6h.byBotId[entry.id] ?? 0)
          : (wins6h.byProfileId[state.players[entry.id]?.profileId ?? ''] ?? 0),
      }))
      .sort((a, b) => a.rank - b.rank),
  }));
}

function blockReplayRounds(state: RoomState, gen: number): RoomState['playedRounds'] | undefined {
  if (state.phase !== 'ROUND_RESULTS' || state.gen !== gen || !state.results) return;
  const size = blockSizeAtResults(state.settings.pauseEveryRounds, state.roundNumber);
  if (size) return state.playedRounds.slice(-size);
}

function projectBlock(
  state: RoomState,
  viewerId: string,
  standings: NonNullable<ClientViewState['results']>['matchStandings'],
): NonNullable<ClientViewState['results']>['block'] {
  const playedRounds = blockReplayRounds(state, state.gen);
  if (!playedRounds) return undefined;
  const rounds = projectArchivedRounds(state, viewerId, state.wins6h, playedRounds);
  if (!standings) return { rounds };
  const before = state.playedRounds.slice(0, -playedRounds.length);
  const prefix = { ...state, playerOrder: [], playedRounds: before, roundNumber: before.length };
  const previous = new Map(computeFinalRankings(prefix).map(({ item, rank }) => [item.id, rank]));
  const overall = new Map(standings.map(({ id, rank }) => [id, rank]));
  return {
    rounds,
    standings: blockRankings(state, playedRounds).map(({ item, rank }) => ({
      id: item.id,
      name: item.name,
      blockRank: rank,
      blockScore: item.totalScore,
      overallRank: overall.get(item.id) ?? rank,
      previousRank: previous.get(item.id),
    })),
  };
}

/** Keep public opponent names, but never send API route IDs or vision proofs to guests. */
function guestSlot(slot: BotSlotConfig): BotSlotConfig {
  const api = slot.harness === 'api';
  const apiEyes = slot.eyes?.harness === 'api';
  if (!api && !apiEyes && slot.lastVisionCheck?.apiCheckId === undefined) return slot;
  const projected = { ...slot };
  if (api) projected.model = 'API';
  if (apiEyes) delete projected.eyes;
  delete projected.lastVisionCheck;
  return projected;
}

function quotaWarning(state: RoomState, progress: GoalProgress): string | undefined {
  if (state.phase === 'ROUND_RESULTS' && isDynamicGoal(state.settings) && !progress.complete) {
    const quota = state.quotaSummary;
    if (quota.needsResetConfirm || !quota.sufficient) {
      return (
        state.quotaWarning ??
        quota.exceedsMessage ??
        'Недостаточно квоты Google API на следующий раунд.'
      );
    }
  }
  return state.quotaWarning;
}

/** Result rows share the same public HP roster; contest points belong in matchStandings. */
function projectDamage(state: RoomState, damage: NonNullable<GoalProgress['damage']>) {
  if (state.settings.showMatchStandings && state.phase !== 'ROUND_RESULTS') return damage;
  const ids = state.damageIds ?? Object.keys(state.playedRounds[0]?.entriesByParticipant ?? {});
  const seats = new Map(damage.map((seat) => [seat.id, seat]));
  return ids.flatMap((id) => {
    const seat = seats.get(id);
    if (!seat) return [];
    const { health, damage, eliminatedRound, forfeitedRound, forfeitedAfter } = seat;
    return [{ id, health, damage, eliminatedRound, forfeitedRound, forfeitedAfter }];
  });
}

export function projectView(state: RoomState, viewerId: string, now = Date.now()): ClientViewState {
  const viewer = state.players[viewerId];
  const viewerIsHost = Boolean(viewer?.isHost);
  const final = finalForViewer(state, viewerId);
  const match = final ?? state;
  const settings = match.settings;
  const progress = matchProgress(match);
  const colors = playingColors(match);
  const hostConnected = state.playerOrder.some((id) => {
    const p = state.players[id];
    return Boolean(p?.isHost && p.connected);
  });

  return {
    matchId: state.matchId,
    gen: match.gen,
    phase: final ? 'FINAL' : state.phase,
    viewerId,
    viewerIsHost,
    viewerIsSpectator: Boolean(viewer?.isSpectator),
    hostConnected,
    fakeMode: state.fakeMode,
    roundNumber: match.roundNumber,
    totalRounds: settings.rounds,
    ...goalFields(settings),
    ...(isDynamicGoal(settings) && { goalReached: progress.complete }),
    ...(progress.damage && {
      damage: final ? progress.damage : projectDamage(state, progress.damage),
    }),
    roundDurationSec: settings.roundDurationSec,
    ...cameraView(match),
    map: settings.map,
    region: settings.region,
    aiWaitWindowSec: settings.aiWaitWindowSec,
    showMatchStandings: settings.showMatchStandings,
    pauseEveryRounds: settings.pauseEveryRounds,
    lobbyReadyIds: !final && state.phase === 'LOBBY' ? state.lobbyReadyIds : undefined,
    pushEnabled: settings.pushEnabled,
    pushSeconds: settings.pushSeconds,
    allowBotPush: settings.allowBotPush,
    countryBonusEnabled: settings.countryBonusEnabled,
    countryMultiplier: settings.countryMultiplier,
    countryScoreCap: settings.countryScoreCap,
    roundGrowthEnabled: settings.roundGrowthEnabled,
    roundGrowthPercent: settings.roundGrowthPercent,
    roundGrowthStartRound: settings.roundGrowthStartRound,
    startBlockedReasons: computeStartBlockedReasons(state),
    settingsNotice:
      final || state.phase === 'LOBBY' || !isDynamicGoal(settings)
        ? state.settingsNotice
        : scoreLimitNotice(state, progress),
    quotaWarning: quotaWarning(state, progress),
    matchWriteError: state.matchWriteError,
    winsWarning: state.winsWarning,
    tunnel: state.tunnel,
    quota: state.quotaSummary,
    players: projectPlayers(state, colors.humans),
    bots: settings.bots.map((b) => {
      const color = colors.bots.get(b.id) ?? b.color;
      return {
        ...(viewerIsHost ? b : guestSlot(b)),
        color,
        ...(color !== b.color ? { preferredColor: b.color } : {}),
        wins6h: state.wins6h.byBotId[b.id] ?? 0,
      };
    }),
    availableHarnesses: viewerIsHost
      ? state.availableHarnesses
      : state.availableHarnesses.filter((h) => h.id !== 'api'),
    loading: projectLoading(state, viewerId),
    active: projectActive(state, viewerId, now),
    results: projectResults(state, viewerId, viewerIsHost, progress),
    final: final
      ? projectFinal(final, viewer?.finalViewerId ?? viewerId, state.wins6h, progress)
      : undefined,
  };
}
