import { engine } from '../../shared/i18n/engine.ts';
import { scoreGhostsForRound } from './ghost-results.ts';
import { scoredComparison } from './result-comparisons.ts';
import { archiveOpening } from './opening-view.ts';
import { playingColors } from './seats.ts';
import { isDynamicGoal } from '../../shared/match-goals.ts';
import { isLastRound, matchProgress } from './goals.ts';
import { computeFinalRankings, finalGoalFields } from './match-rankings.ts';
import { finishMatch } from './final.ts';
import { archivedCamera } from './camera.ts';
import type { RoundResultEntryView } from '../../shared/protocol.ts';
import { autoAdvancesAtResults } from '../../shared/round-pacing.ts';
import { createPinScorer, scorePinChanges } from './pin-scoring.ts';
import { accountingFields } from './bot-accounting.ts';
import { finalizeJournal, hasFinalGuess } from './journal.ts';
import { compareRoundEntries, computeHumanVsAiRound } from '../../shared/score.ts';
import { getRegionDiagonalKm } from '../../shared/regions.ts';
import {
  MATCH_RECORD_VERSION,
  type ArchivedAnswer,
  type BotRoundTelemetry,
  type MatchRecord,
  type RoundGrowthSettings,
} from '../../shared/storage-schemas.ts';
import type {
  ActiveRoundState,
  BotRoundState,
  ReduceOutput,
  RoomState,
  RoundArchiveRecord,
  RoundResultsState,
  RoundTarget,
} from './types.ts';

type UnrankedEntry = Omit<RoundResultEntryView, 'rank'>;

/**
 * A bot that is still `thinking` when its time is up. With its final guess in, it has played the
 * round: only its processes were still exiting (a Detective waits for its eyes to report their
 * tokens), so it is done, not timed out. Without one it is aborted with `timeoutReason`.
 */
export function closeThinkingBot(
  bot: BotRoundState,
  now: number,
  timeoutReason: { abort: string; termination: string },
): BotRoundState {
  if (hasFinalGuess(bot)) {
    return { ...bot, status: 'done', terminationReason: engine.en.finished, finishedAt: now };
  }
  return {
    ...bot,
    status: 'aborted',
    abortReason: timeoutReason.abort,
    terminationReason: timeoutReason.termination,
    finishedAt: now,
  };
}

function finalizeRoundBots(
  bots: Record<string, BotRoundState>,
  now: number,
  timeoutReason: string,
): {
  finalizedBots: Record<string, BotRoundState>;
  abortedBots: Array<{ name: string; reason: string }>;
} {
  const finalizedBots: Record<string, BotRoundState> = {};
  const abortedBots: Array<{ name: string; reason: string }> = [];
  for (const [id, bot] of Object.entries(bots)) {
    if (bot.status === 'thinking') {
      const closed = closeThinkingBot(bot, now, {
        abort: timeoutReason,
        termination: timeoutReason,
      });
      finalizedBots[id] = closed;
      if (closed.status === 'aborted') abortedBots.push({ name: bot.name, reason: timeoutReason });
    } else {
      finalizedBots[id] = bot;
      if (bot.status === 'aborted') {
        abortedBots.push({ name: bot.name, reason: bot.terminationReason });
      }
    }
  }
  return { finalizedBots, abortedBots };
}

function scoreHumansForRound(
  state: RoomState,
  active: ActiveRoundState,
  scorePin: ReturnType<typeof createPinScorer>,
): {
  nextPlayers: RoomState['players'];
  rawEntries: UnrankedEntry[];
  answeredNames: string[];
} {
  const nextPlayers = { ...state.players };
  const colors = playingColors(state).humans;
  const rawEntries: UnrankedEntry[] = [];
  const answeredNames: string[] = [];

  for (const pid of state.playerOrder) {
    const p = nextPlayers[pid];
    const hg = active.humanGuesses[pid];
    if (!p || p.isSpectator || !hg) continue;
    const coords = hg.pin;
    const score = coords ? scorePin(coords) : { distanceKm: null, roundScore: 0 };
    const { distanceKm: dist, roundScore } = score;
    const totalScore = p.totalScore + roundScore;
    nextPlayers[pid] = {
      ...p,
      totalScore,
      answeredRounds: p.answeredRounds + (dist !== null ? 1 : 0),
      totalDistanceKm: p.totalDistanceKm + (dist ?? 0),
    };
    if (dist !== null) answeredNames.push(p.name);
    rawEntries.push({
      wins6h: p.profileId ? (state.wins6h.byProfileId[p.profileId] ?? 0) : 0,
      id: p.id,
      name: p.name,
      color: colors.get(pid) ?? p.color,
      isAi: false,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      ...score,
      ...(!state.ghostMode && scoredComparison(state, pid)),
      totalScore,
      thumbs: [],
    });
  }
  return { nextPlayers, rawEntries, answeredNames };
}

function scoreBotsForRound(
  state: RoomState,
  active: ActiveRoundState,
  finalizedBots: Record<string, BotRoundState>,
  scorePin: ReturnType<typeof createPinScorer>,
  now: number,
): {
  rawEntries: UnrankedEntry[];
  botTelemetry: BotRoundTelemetry[];
  answeredNames: string[];
} {
  const rawEntries: UnrankedEntry[] = [];
  const botTelemetry: BotRoundTelemetry[] = [];
  const answeredNames: string[] = [];
  const startedAt = active.roundStartedAt ?? now;

  for (const bot of Object.values(finalizedBots)) {
    const guess = bot.guess;
    const score = guess ? scorePin(guess) : { distanceKm: null, roundScore: 0 };
    const { distanceKm: dist, roundScore } = score;
    const priorTotal = state.playedRounds.reduce(
      (sum, r) => sum + (r.entriesByParticipant[bot.slotId]?.roundScore ?? 0),
      0,
    );
    const totalScore = priorTotal + roundScore;
    if (dist !== null) answeredNames.push(bot.name);
    const elapsedMs = Math.max(0, (bot.finishedAt ?? now) - startedAt);

    rawEntries.push({
      wins6h: state.wins6h.byBotId[bot.slotId] ?? 0,
      id: bot.slotId,
      name: bot.name,
      color: bot.color,
      isAi: true,
      lat: guess?.lat ?? null,
      lng: guess?.lng ?? null,
      ...score,
      totalScore,
      explanation: guess?.explanation,
      journal: finalizeJournal(bot),
      usedDraft: guess !== null && bot.guessFinalized === false,
      ...accountingFields(bot),
      quip: guess?.quip,
      turnsUsed: bot.turnsUsed,
      elapsedMs,
      terminationReason: bot.terminationReason,
      diagnosticsTail: guess ? undefined : bot.diagnosticsTail,
      thumbs: bot.thumbs,
    });
    botTelemetry.push({
      botId: bot.slotId,
      name: bot.name,
      harness: bot.harness,
      model: bot.model,
      hadGuessBeforeStop: guess !== null,
      timeToFirstGuessMs:
        bot.firstGuessAt !== null ? Math.max(0, bot.firstGuessAt - startedAt) : null,
      timeToLastGuessMs: bot.lastGuessAt !== null ? Math.max(0, bot.lastGuessAt - startedAt) : null,
      turnsUsed: bot.turnsUsed,
      score: roundScore,
      distanceKm: dist,
      terminationReason: bot.terminationReason,
    });
  }
  return { rawEntries, botTelemetry, answeredNames };
}

function rankRoundEntries(rawEntries: UnrankedEntry[]): RoundResultEntryView[] {
  const sorted = [...rawEntries].sort(compareRoundEntries);
  return sorted.map((item, idx) => ({ ...item, rank: idx + 1 }));
}

function buildResultsState(
  state: RoomState,
  active: ActiveRoundState,
  entries: RoundResultEntryView[],
  now: number,
): {
  results: RoundResultsState;
  humansMean: number;
  aiMean: number;
  humansTotal: number;
  aiTotal: number;
} {
  const hasHuman = entries.some((e) => !e.isAi && !e.isGhost);
  const hasAi = entries.some((e) => e.isAi);
  const hvAiRound = computeHumanVsAiRound(
    entries
      .filter((e) => !e.isGhost)
      .map((e) => ({ isAi: e.isAi, playedRound: e.distanceKm !== null, score: e.roundScore })),
  );
  const humansMean = hvAiRound.humansMean ?? 0;
  const aiMean = hvAiRound.aiMean ?? 0;
  const humansTotal = state.humanVsAiTotal.humans + humansMean;
  const aiTotal = state.humanVsAiTotal.ai + aiMean;

  const results: RoundResultsState = {
    readyIds: [],
    completion: {
      finishedAt: now,
      confirmedIds: [
        ...Object.entries(active.humanGuesses)
          .filter(([, guess]) => guess.confirmed)
          .map(([id]) => id),
        ...Object.values(active.bots)
          .filter((bot) => bot.status === 'done')
          .map((bot) => bot.slotId),
      ],
    },
    roundNumber: active.roundNumber,
    target: active.target as RoundTarget,
    entries,
    humanVsAi: {
      visible: hasHuman && hasAi,
      humansRound: humansMean,
      aiRound: aiMean,
      humansTotal,
      aiTotal,
    },
  };
  return { results, humansMean, aiMean, humansTotal, aiTotal };
}

function collectPinHistory(
  active: ActiveRoundState,
  entries: readonly Pick<UnrankedEntry, 'id' | 'roundScore'>[],
  scorePin: ReturnType<typeof createPinScorer>,
): Pick<RoundArchiveRecord, 'humanGuessTrails' | 'humanPinFeedback'> {
  return {
    humanGuessTrails: Object.fromEntries(
      entries.flatMap(({ id }) => {
        const trail = active.humanGuesses[id]?.trail;
        return trail && trail.length > 1 ? [[id, trail]] : [];
      }),
    ),
    humanPinFeedback: Object.fromEntries(
      entries.flatMap(({ id, roundScore }) => {
        const feedback = scorePinChanges(active.humanGuesses[id]?.trail, roundScore, scorePin);
        return feedback ? [[id, feedback]] : [];
      }),
    ),
  };
}

const IDLE_ROUNDS = 3;

function hasHumanPin(round: RoundArchiveRecord): boolean {
  return Object.values(round.entriesByParticipant).some(
    (entry) => !entry.isAi && !entry.isGhost && entry.distanceKm !== null,
  );
}

function resultPacing(
  state: RoomState,
  playedRounds: RoundArchiveRecord[],
  forcedEnd: boolean,
): Pick<RoundResultsState, 'autoAdvance' | 'pausedForInactivity'> {
  const { settings, roundNumber } = state;
  if (forcedEnd || !autoAdvancesAtResults(settings.pauseEveryRounds, roundNumber)) {
    return { autoAdvance: false };
  }
  if (
    settings.pauseEveryRounds === 0 &&
    isDynamicGoal(settings) &&
    playedRounds.length >= IDLE_ROUNDS &&
    !playedRounds.slice(-IDLE_ROUNDS).some(hasHumanPin) &&
    !isLastRound({ ...state, playedRounds })
  ) {
    return { autoAdvance: false, pausedForInactivity: true };
  }
  return { autoAdvance: true };
}

export function finishActiveRoundToResults(
  state: RoomState,
  now: number,
  timeoutReason: string,
): ReduceOutput {
  const active: ActiveRoundState | null = state.loadingOrActive;
  if (!active || !active.target) return { state, effects: [] };
  const target = active.target;
  const diagonalKm = getRegionDiagonalKm(state.settings.region);

  const { finalizedBots, abortedBots } = finalizeRoundBots(active.bots, now, timeoutReason);
  const scorePin = createPinScorer(target, diagonalKm, active.roundNumber, state.settings);
  const humanRes = scoreHumansForRound(state, active, scorePin);
  const botRes = scoreBotsForRound(state, active, finalizedBots, scorePin, now);

  const ghosts = scoreGhostsForRound(state, scorePin);
  const entries = rankRoundEntries([...humanRes.rawEntries, ...botRes.rawEntries, ...ghosts]);
  const built = buildResultsState(state, active, entries, now);
  const humanWaitMs =
    active.allHumansConfirmedAt !== null && Object.keys(finalizedBots).length > 0
      ? Math.max(0, now - active.allHumansConfirmedAt)
      : null;

  const archive: RoundArchiveRecord = {
    gen: state.gen,
    roundNumber: active.roundNumber,
    target,
    humanWaitMs,
    entriesByParticipant: Object.fromEntries(entries.map((e) => [e.id, e])),
    ...archiveOpening(state, active, now, humanRes.rawEntries),
    ...collectPinHistory(active, humanRes.rawEntries, scorePin),
    botTelemetry: botRes.botTelemetry,
    humansMeanScore: built.humansMean,
    aiMeanScore: built.aiMean,
  };

  const nextGen = state.gen + 1;
  const playedRounds = [...state.playedRounds, archive];
  const pacing = resultPacing(state, playedRounds, active.endMatchAfterScoring === true);
  const scored: ReduceOutput = {
    state: {
      ...state,
      gen: nextGen,
      phase: 'ROUND_RESULTS',
      players: humanRes.nextPlayers,
      loadingOrActive: null,
      results: { ...built.results, ...pacing },
      playedRounds,
      humanVsAiTotal: { humans: built.humansTotal, ai: built.aiTotal },
    },
    effects: [
      { type: 'stop_all_bots', reason: timeoutReason },
      { type: 'clear_round_images' },
      ...(pacing.autoAdvance
        ? [{ type: 'schedule_results_advance' as const, matchId: state.matchId, gen: nextGen }]
        : []),
      {
        type: 'log_round_end',
        roundNumber: active.roundNumber,
        totalRounds: state.settings.rounds,
        target: {
          panoId: target.panoId,
          lat: target.lat,
          lng: target.lng,
          countryId: target.countryId,
          countryName: target.countryName,
          map: target.map,
          region: target.region,
          fakeSceneIndex: target.fakeSceneIndex,
        },
        answeredNames: [...humanRes.answeredNames, ...botRes.answeredNames],
        abortedBots,
      },
    ],
  };
  return active.endMatchAfterScoring ? finishMatch(scored.state, now, scored.effects) : scored;
}

export { computeFinalRankings };

function archiveAnswers(round: RoundArchiveRecord): ArchivedAnswer[] {
  return Object.values(round.entriesByParticipant).map((entry) => ({
    id: entry.id,
    lat: entry.lat,
    lng: entry.lng,
    distanceKm: entry.distanceKm,
    roundScore: entry.roundScore,
    countryBonusPoints: entry.isGhost ? entry.countryBonusPoints : (entry.countryBonusPoints ?? 0),
    growthPoints: entry.growthPoints,
    ...(entry.ghost && { ghost: entry.ghost }),
    ...(entry.previous && { previous: entry.previous }),
    privateGuessTrail: entry.isAi || entry.isGhost ? undefined : round.humanGuessTrails?.[entry.id],
    privatePinFeedback:
      entry.isAi || entry.isGhost ? undefined : round.humanPinFeedback?.[entry.id],
    correctCountry: entry.isGhost ? entry.correctCountry : (entry.correctCountry ?? false),
    explanation: entry.isAi ? entry.journal?.summary || entry.explanation : undefined,
    usedDraft: entry.isAi ? entry.usedDraft : undefined,
    bot: entry.isAi
      ? {
          journal: entry.journal,
          quip: entry.quip,
          turnsUsed: entry.turnsUsed,
          elapsedMs: entry.elapsedMs,
          ...accountingFields(entry),
        }
      : undefined,
  }));
}

function archivedRoundGrowth(settings: RoundGrowthSettings): RoundGrowthSettings | undefined {
  const { roundGrowthEnabled, roundGrowthPercent, roundGrowthStartRound } = settings;
  if (!roundGrowthEnabled) return undefined;
  return { roundGrowthEnabled, roundGrowthPercent, roundGrowthStartRound };
}

export function buildMatchRecord(state: RoomState, now: number): MatchRecord {
  const { countryBonusEnabled, countryMultiplier, countryScoreCap } = state.settings;
  const progress = matchProgress(state);
  const rankMap = computeFinalRankings(state, progress);
  const participants = rankMap.map((r): MatchRecord['participants'][number] => ({
    id: r.item.id,
    ...(r.item.isGhost
      ? { isGhost: r.item.isGhost }
      : { profileId: r.item.isAi ? undefined : state.players[r.item.id]?.profileId }),
    name: r.item.name,
    isAi: r.item.isAi,
    color: r.item.color,
    totalScore: r.item.totalScore,
    rank: r.rank,
    answeredRounds: r.item.answeredRounds,
    totalDistanceKm: r.item.totalAnsweredDistanceKm,
  }));
  const hasHuman = participants.some((p) => !p.isAi && !p.isGhost);
  const hasAi = participants.some((p) => p.isAi);

  return {
    version: MATCH_RECORD_VERSION,
    ...(state.ghostMode && { ghostMode: state.ghostMode }),
    matchId: state.matchId,
    startedAt: state.matchStartedAt ?? new Date(now).toISOString(),
    endedAt: new Date(now).toISOString(),
    map: state.settings.map,
    region: state.settings.region,
    ...finalGoalFields(state, progress),
    ...archivedCamera(state),
    roundGrowth: archivedRoundGrowth(state.settings),
    countryBonus: { countryBonusEnabled, countryMultiplier, countryScoreCap },
    participants,
    humanVsAi: {
      visible: hasHuman && hasAi && state.playedRounds.length > 0,
      humansTotal: state.humanVsAiTotal.humans,
      aiTotal: state.humanVsAiTotal.ai,
    },
    rounds: state.playedRounds.map((r) => ({
      roundNumber: r.roundNumber,
      targetLat: r.target.lat,
      targetLng: r.target.lng,
      countryName: r.target.countryName,
      humanWaitMs: r.humanWaitMs,
      bots: r.botTelemetry,
      answers: archiveAnswers(r),
      ...(r.privateUnexposed && { privateUnexposed: r.privateUnexposed }),
      ...(r.privateOpening && {
        privateOpening: r.privateOpening,
        countryId: r.target.countryId,
        fakeSceneIndex: r.target.fakeSceneIndex,
      }),
    })),
  };
}
