import { lobbyReminderMuted } from './lobby-readiness.ts';
import { ghostView } from './ghost-lobby.ts';
import { hideGhostResults, privateGhostMatch, revealedEntries } from './ghost-reveal.ts';
import { archivedCamera, cameraView } from './camera.ts';
import { playedCamera } from '../../shared/camera.ts';
import { projectRoundCamera } from './view-camera.ts';
import { playingColors, playingHumansInRound } from './seats.ts';
import { blockSizeAtResults } from '../../shared/round-pacing.ts';
import { botGuessTrail } from '../../shared/guess-trail.ts';
import { roundRevealEntry } from './result-comparisons.ts';
import { computeStartBlockedReasons } from './start-match.ts';
export { computeStartBlockedReasons };
import {
  COUNTDOWN_MS,
  type ClientViewState,
  type PlayerView,
  type RoundResultEntryView,
} from '../../shared/protocol.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import { accountingFields } from './bot-accounting.ts';
import { goalFields, isDynamicGoal, type GoalProgress } from '../../shared/match-goals.ts';
import { matchProgress, scoreLimitNotice } from './goals.ts';
import { blockRankings, computeFinalRankings, finalGoalFields } from './match-rankings.ts';
import { onStartingRoster } from './dejavu-match.ts';
import { finalForViewer } from './final.ts';
import type { FinalMatchState, RoomState } from './types.ts';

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
    ghostPushAt: active.ghostPushAt,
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
  hidden: boolean,
): ClientViewState['results'] {
  const res = state.results;
  if (state.phase !== 'ROUND_RESULTS' || !res) return undefined;
  const matchStandings =
    !hidden && state.settings.showMatchStandings
      ? computeFinalRankings(state, progress).map(({ rank, item }) => ({
          id: item.id,
          isGhost: item.isGhost,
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
    block: hidden ? undefined : projectBlock(state, viewerId, matchStandings),
    myPinFeedback: state.playedRounds.at(-1)?.humanPinFeedback?.[viewerId],
    readyIds: res.readyIds,
    targetLat: res.target.lat,
    targetLng: res.target.lng,
    countryNameRu: res.target.countryNameRu,
    entries: revealedEntries(hidden, res.entries).map((entry) => ({
      ...roundRevealEntry(state, forViewer(entry, viewerIsHost)),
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
  if (privateGhostMatch(state, final ?? state, viewerId)) return null;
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
  restricted: boolean,
): ClientViewState['final'] {
  // Do not promote a live player to winner by reranking without the hidden seats.
  if (restricted)
    return {
      ...finalGoalFields(state, { complete: false }),
      rounds: [],
      standings: [],
      humanVsAi: { visible: false, humansTotal: 0, aiTotal: 0 },
    };
  const ranked = computeFinalRankings(state, progress);
  const standings = ranked.map(({ rank, item }) => ({
    wins6h: item.isAi
      ? (wins6h.byBotId[item.id] ?? 0)
      : (wins6h.byProfileId[state.players[item.id]?.profileId ?? ''] ?? 0),
    id: item.id,
    isGhost: item.isGhost,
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
  const hasHuman = standings.some((s) => !s.isAi && !s.isGhost);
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
        isGhost: entry.isGhost,
        ghost: entry.ghost,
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
        ...(entry.previous && { previous: entry.previous }),
        ...accountingFields(entry),
        wins6h: entry.isAi
          ? (wins6h.byBotId[entry.id] ?? 0)
          : (wins6h.byProfileId[state.players[entry.id]?.profileId ?? ''] ?? 0),
      }))
      .sort((a, b) => a.rank - b.rank),
  }));
}

function blockReplayRounds(state: RoomState, gen: number): RoomState['playedRounds'] | undefined {
  if (
    state.phase !== 'ROUND_RESULTS' ||
    state.gen !== gen ||
    !state.results ||
    hideGhostResults(state)
  )
    return;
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
      isGhost: item.isGhost,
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

function projectBots(
  state: RoomState,
  bots: BotSlotConfig[],
  colors: ReturnType<typeof playingColors>['bots'],
  viewerIsHost: boolean,
) {
  return bots.map((b) => {
    const color = colors.get(b.id) ?? b.color;
    return {
      ...(viewerIsHost ? b : guestSlot(b)),
      color,
      ...(color !== b.color ? { preferredColor: b.color } : {}),
      wins6h: state.wins6h.byBotId[b.id] ?? 0,
    };
  });
}

function publicProgress(
  state: RoomState,
  final: FinalMatchState | undefined,
  progress: GoalProgress,
  hidden: boolean,
) {
  const settings = (final ?? state).settings;
  return {
    ...goalFields(settings),
    ...(!hidden && isDynamicGoal(settings) && { goalReached: progress.complete }),
    ...(!hidden &&
      progress.damage && {
        damage: final ? progress.damage : projectDamage(state, progress.damage),
      }),
    settingsNotice:
      final || state.phase === 'LOBBY' || !isDynamicGoal(settings)
        ? state.settingsNotice
        : scoreLimitNotice(state, progress),
    quotaWarning: quotaWarning(state, progress),
  };
}

function hostConnected(state: RoomState): boolean {
  return state.playerOrder.some((id) => {
    const player = state.players[id];
    return player?.isHost && player.connected;
  });
}

export function projectSnapshot(state: RoomState, viewerId: string, now: number): ClientViewState {
  const viewer = state.players[viewerId];
  const viewerIsHost = Boolean(viewer?.isHost);
  const final = finalForViewer(state, viewerId);
  const lobby = !final && state.phase === 'LOBBY';
  const match = final ?? state;
  const restricted = privateGhostMatch(state, match, viewerId);
  const hidden = restricted || (!final && hideGhostResults(state));
  const settings = match.settings;
  const progress = matchProgress(match);
  const colors = playingColors(match);

  return {
    matchId: state.matchId,
    gen: match.gen,
    phase: final ? 'FINAL' : state.phase,
    viewerId,
    viewerIsHost,
    viewerIsSpectator: Boolean(viewer?.isSpectator),
    ...(viewer?.isSpectator &&
      !onStartingRoster(state, viewer) && {
        viewerSpectatesUntilMatchEnd: true,
      }),
    hostConnected: hostConnected(state),
    fakeMode: state.fakeMode,
    roundNumber: match.roundNumber,
    totalRounds: settings.rounds,
    ...publicProgress(state, final, progress, hidden),
    ...(!restricted && ghostView(state, match, viewerId)),
    roundDurationSec: settings.roundDurationSec,
    ...cameraView(match),
    map: settings.map,
    region: settings.region,
    replyLanguage: settings.replyLanguage,
    aiWaitWindowSec: settings.aiWaitWindowSec,
    showMatchStandings: settings.showMatchStandings,
    pauseEveryRounds: settings.pauseEveryRounds,
    lobbyReadyIds: lobby ? state.lobbyReadyIds : undefined,
    lobbyCancellation: lobby ? state.lobbyCancellation : undefined,
    lobbyCancelled: lobby && lobbyReminderMuted(state, viewerId) ? true : undefined,
    ...(lobby &&
      !state.ghostMode &&
      settings.map === 'dejavu' && {
        dejavuCount: state.dejavuCount ?? 0,
        dejavuUnfilteredCount: state.dejavuUnfilteredCount ?? state.dejavuCount ?? 0,
        dejavuFilters: state.dejavuFilters ?? {},
      }),
    pushEnabled: settings.pushEnabled,
    pushSeconds: settings.pushSeconds,
    allowBotPush: settings.allowBotPush,
    countryBonusEnabled: settings.countryBonusEnabled,
    countryMultiplier: settings.countryMultiplier,
    countryScoreCap: settings.countryScoreCap,
    roundGrowthEnabled: settings.roundGrowthEnabled,
    roundGrowthPercent: settings.roundGrowthPercent,
    roundGrowthStartRound: settings.roundGrowthStartRound,
    startBlockedReasons:
      lobby && (!state.ghostMode || state.ghostLobby?.options.has(viewerId))
        ? computeStartBlockedReasons(state)
        : [],
    matchWriteError: state.matchWriteError,
    winsWarning: state.winsWarning,
    tunnel: state.tunnel,
    quota: state.quotaSummary,
    players: projectPlayers(state, colors.humans),
    bots: projectBots(state, settings.bots, colors.bots, viewerIsHost),
    availableHarnesses: viewerIsHost
      ? state.availableHarnesses
      : state.availableHarnesses.filter((h) => h.id !== 'api'),
    loading: projectLoading(state, viewerId),
    active: projectActive(state, viewerId, now),
    results: projectResults(state, viewerId, viewerIsHost, progress, hidden),
    final: final
      ? projectFinal(final, viewer?.finalViewerId ?? viewerId, state.wins6h, progress, restricted)
      : undefined,
  };
}

/** Internal loading views include the roster for seat accounting. Sockets use projectSnapshot. */
export function projectView(state: RoomState, viewerId: string, now = Date.now()): ClientViewState {
  const snapshot = projectSnapshot(state, viewerId, now);
  if (state.phase !== 'ROUND_LOADING' || !state.ghostMode) return snapshot;
  return { ...snapshot, ...ghostView(state, state, viewerId) };
}
