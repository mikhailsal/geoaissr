import { goalFields, isCompletedMatch, isDynamicGoal } from '../../shared/match-goals.ts';
import { matchOutcome } from './match-outcome.ts';
import { statisticsModeKey } from '../../shared/statistics.ts';
import {
  matchKey,
  subjectKey,
  sharedMatches,
  personalSample,
  type Viewer,
} from './statistics-sample.ts';
import { botGuessTrail } from '../../shared/guess-trail.ts';
import { getRegionDiagonalKm, isKnownRegion } from '../../shared/regions.ts';
import { playedCamera } from '../../shared/camera.ts';
import { calculateRoundScore } from '../../shared/score.ts';
import type {
  AnswerAccuracy,
  StatisticsAnswer,
  StatisticsMatch,
  StatisticsMatchDetail,
  StatisticsMetrics,
  StatisticsMode,
  StatisticsOverview,
  StatisticsPlayer,
} from '../../shared/statistics.ts';
import type { ArchivedAnswer, MatchRecord } from '../../shared/storage-schemas.ts';
import { legacyAnswerKey, type LegacyAnswers } from './legacy-answers.ts';
import type { LegacyJournals } from './legacy-journals.ts';

import { countMixup } from './country-statistics.ts';
import { opponentStatistics } from './opponent-statistics.ts';
import { getPinStatistics } from './pin-statistics.ts';
import { getWinTables } from './win-statistics.ts';

type Participant = MatchRecord['participants'][number];
type Round = MatchRecord['rounds'][number];

const PAGE_SIZE = 12;
// `score` leaves out the points of round growth, so rounds of different matches compare fairly;
// `growth` keeps them to check an archive against the recorded match total.
const emptyTotals = () => ({
  rounds: 0,
  score: 0,
  growth: 0,
  answered: 0,
  distanceKm: 0,
  countryHits: 0,
  countryAttempts: 0,
  incomplete: false,
});
type Totals = ReturnType<typeof emptyTotals>;

function publicParticipant(participant: Participant): StatisticsMatch['participants'][number] {
  return {
    id: participant.id,
    name: participant.name,
    color: participant.color,
    isAi: participant.isAi,
    ...(participant.isGhost && { isGhost: participant.isGhost }),
  };
}

function matchMode(record: MatchRecord): StatisticsMode {
  const blinkMoveEnabled = record.blinkNmpz ? false : record.blinkMoveEnabled;
  return {
    map: record.map,
    ...(record.ghostMode && { ghostMode: record.ghostMode }),
    region: record.region,
    moveEnabled: record.moveEnabled,
    ...(record.nmpz && { nmpz: record.nmpz }),
    ...(record.blinkSeconds && { blinkSeconds: record.blinkSeconds }),
    ...(record.cameraModes && { cameraModes: record.cameraModes }),
    ...(record.cameraShuffle !== undefined && { cameraShuffle: record.cameraShuffle }),
    ...(record.blinkNmpz !== undefined && { blinkNmpz: record.blinkNmpz }),
    ...(blinkMoveEnabled !== undefined && { blinkMoveEnabled }),
  };
}

function matchSummary(
  record: MatchRecord,
  participant: Participant,
  viewer?: Participant,
): StatisticsMatch {
  // The persisted compatibility sample must retain the original order of seats.
  const seats = viewer
    ? [...record.participants].sort((a, b) =>
        record.winCondition === 'damage'
          ? a.rank - b.rank
          : b.totalScore - a.totalScore || a.rank - b.rank,
      )
    : record.participants;
  return {
    id: matchKey(record),
    endedAt: record.endedAt,
    ...matchMode(record),
    ...(isDynamicGoal(record) && {
      ...goalFields(record),
      completed: isCompletedMatch(record),
      ...(record.winCondition === 'damage' && { damage: record.damage }),
    }),
    ...(record.stopReason && { completed: false, stopReason: record.stopReason }),
    plannedRounds: record.plannedRounds,
    playedRounds: record.playedRounds,
    roundGrowth: record.roundGrowth,
    score: participant.totalScore,
    rank: participant.rank,
    participants: seats.map(publicParticipant),
    ...(viewer && { viewer: { id: viewer.id, rank: viewer.rank } }),
  };
}

function legacyAnswers(round: Round): ArchivedAnswer[] {
  return round.bots.map((bot) => ({
    id: bot.botId,
    lat: null,
    lng: null,
    distanceKm: bot.distanceKm,
    roundScore: bot.score,
  }));
}

function legacyReplayAnswers(
  record: MatchRecord,
  round: Round,
  recoveredAnswers: LegacyAnswers,
): ArchivedAnswer[] {
  return legacyAnswers(round).map((answer) => ({
    ...answer,
    ...(answer.distanceKm === null
      ? {}
      : recoveredAnswers[legacyAnswerKey(record, round.roundNumber, answer.id)]),
  }));
}

function incompleteReplayScores(record: MatchRecord): string[] {
  const answers = record.rounds.flatMap((round) => round.answers ?? legacyAnswers(round));
  return record.participants.flatMap((participant) => {
    const saved = answers.filter((answer) => answer.id === participant.id);
    const score = saved.reduce((total, answer) => total + answer.roundScore, 0);
    const answered = saved.filter((answer) => answer.distanceKm !== null).length;
    // A participant can join mid-game, so an absent answer is not enough to prove a gap.
    return score === participant.totalScore && answered === participant.answeredRounds
      ? []
      : [participant.id];
  });
}

function addAnswer(totals: Totals, answer: ArchivedAnswer): void {
  const growth = answer.growthPoints ?? 0;
  totals.rounds++;
  totals.score += answer.roundScore - growth;
  totals.growth += growth;
  if (answer.distanceKm !== null) {
    totals.answered++;
    totals.distanceKm += answer.distanceKm;
  }
  if (answer.distanceKm !== null && answer.correctCountry !== undefined) {
    totals.countryAttempts++;
    totals.countryHits += Number(answer.correctCountry);
  }
}

function metrics(totals: Totals): StatisticsMetrics {
  return {
    rounds: totals.rounds,
    averageScore: totals.rounds ? totals.score / totals.rounds : null,
    averageDistanceKm: totals.answered ? totals.distanceKm / totals.answered : null,
    countryHits: totals.countryHits,
    countryAttempts: totals.countryAttempts,
  };
}

// Match totals cannot reconstruct individual misses or undo overlapping bonuses.
// Use only saved distances and the region's distance curve for these two measures.
function median(distances: number[]): number | null {
  distances.sort((a, b) => a - b);
  const left = distances[Math.floor((distances.length - 1) / 2)];
  const right = distances[Math.floor(distances.length / 2)];
  return left === undefined || right === undefined ? null : (left + right) / 2;
}

function accuracySample() {
  const distances: number[] = [];
  let scored = 0;
  let score = 0;
  return {
    add(distance: number, diagonal: number | null) {
      distances.push(distance);
      if (diagonal === null) return null;
      const points = calculateRoundScore(distance, diagonal);
      score += points;
      scored++;
      return points;
    },
    summary(answered: number): AnswerAccuracy {
      return {
        answered,
        distances: distances.length,
        medianDistanceKm: median(distances),
        scored,
        averageBaseScore: scored ? score / scored : null,
      };
    },
  };
}

const countrySample = () => ({
  totals: emptyTotals(),
  distances: new Array<number>(),
  mixups: new Map<string, number>(),
});
type Countries = Map<string, ReturnType<typeof countrySample>>;

function countryResults(countries: Countries) {
  return [...countries].map(([country, row]) => ({
    country,
    ...metrics(row.totals),
    medianDistanceKm: median(row.distances),
    mixups: [...row.mixups].map(([country, count]) => ({ country, count })),
  }));
}

function matchTotals(
  record: MatchRecord,
  participant: Participant,
  countries: Countries,
  opponents: ReturnType<typeof opponentStatistics> | undefined,
  accuracy: ReturnType<typeof accuracySample>,
): Totals {
  const diagonal = isKnownRegion(record.region) ? getRegionDiagonalKm(record.region) : null;
  const totals = emptyTotals();
  const compare = opponents?.match(record.participants, participant, diagonal);
  for (const round of record.rounds) {
    const answers = round.answers ?? (participant.isAi ? legacyAnswers(round) : []);
    const answer = answers.find((entry) => entry.id === participant.id);
    if (!answer) continue;
    const country = countries.get(round.countryNameRu) ?? countrySample();
    if (answer.distanceKm !== null) {
      const points = accuracy.add(answer.distanceKm, diagonal);
      country.distances.push(answer.distanceKm);
      if (points !== null) compare?.(round.countryNameRu, points, answers);
      if (opponents) countMixup(country.mixups, round.countryNameRu, answer);
    }
    addAnswer(country.totals, answer);
    countries.set(round.countryNameRu, country);
    addAnswer(totals, answer);
  }
  const complete =
    record.rounds.length === record.playedRounds &&
    record.rounds.every((round) => round.answers !== undefined) &&
    totals.answered === participant.answeredRounds &&
    totals.score + totals.growth === participant.totalScore;
  if (complete) return totals;
  return {
    ...totals,
    incomplete: true,
    rounds: record.playedRounds,
    // The growth of rounds missing from the archive is unknown and stays in.
    score: participant.totalScore - totals.growth,
    // In an inconsistent archive do not claim fewer answers than we can actually read.
    answered: Math.max(totals.answered, participant.answeredRounds),
    distanceKm:
      totals.answered > participant.answeredRounds
        ? totals.distanceKm
        : participant.totalDistanceKm,
  };
}

function excludedSummary(record: MatchRecord, self: Participant): StatisticsMatch {
  const totals = matchTotals(record, self, new Map(), undefined, accuracySample());
  return { ...matchSummary(record, self, self), metrics: metrics(totals) };
}

function addTotals(target: Totals, source: Totals): void {
  target.rounds += source.rounds;
  target.score += source.score;
  target.growth += source.growth;
  target.answered += source.answered;
  target.distanceKm += source.distanceKm;
  target.countryHits += source.countryHits;
  target.countryAttempts += source.countryAttempts;
  target.incomplete ||= source.incomplete;
}

function selectPlayers(
  games: ReturnType<typeof sharedMatches>,
  self: Pick<StatisticsPlayer, 'name' | 'color'>,
): StatisticsPlayer[] {
  const own: StatisticsPlayer = { ...self, id: 'self', games: games.length, isAi: false };
  const peers = new Map<string, StatisticsPlayer>();
  for (const game of games) {
    for (const participant of game.record.participants) {
      if (participant === game.self || participant.isGhost) continue;
      const id = subjectKey(participant);
      const peer = peers.get(id);
      if (peer) peer.games++;
      else peers.set(id, { ...publicParticipant(participant), id, games: 1 });
    }
  }
  return [
    own,
    ...[...peers.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name, 'ru')),
  ];
}

type ModeTotals = StatisticsMode & { games: number; totals: Totals };

function unknownMixedBlinkMovement(record: MatchRecord): boolean {
  const { cameraModes, blinkMoveEnabled, blinkNmpz } = record;
  return (
    blinkMoveEnabled === undefined &&
    !blinkNmpz &&
    cameraModes !== undefined &&
    cameraModes.length > 1 &&
    cameraModes.includes('blink')
  );
}

interface OverviewOptions {
  includeMatchMetrics?: boolean;
  includeWinTable?: boolean;
  limit?: number;
  avatarFor?: (participant: Participant) => StatisticsOverview['selectedAvatar'];
}

export function getStatisticsOverview(
  records: readonly MatchRecord[],
  profile: Viewer,
  playerId: string,
  offset: number,
  options: OverviewOptions = {},
): StatisticsOverview | null {
  const { shared, filter, games, excluded } = personalSample(records, profile);
  const players = selectPlayers(games, { name: profile.nick, color: profile.color });
  const selectedPlayer = players.find((player) => player.id === playerId);
  if (!selectedPlayer) return null;
  const standings = options.includeWinTable ? getWinTables(shared, profile.nick) : {};
  const totals = emptyTotals();
  const accuracy = accuracySample();
  const countries: Countries = new Map();
  const opponents = playerId === 'self' ? opponentStatistics(subjectKey) : undefined;
  const modes = new Map<string, ModeTotals>();
  const matches: StatisticsMatch[] = [];
  let selectedAvatar: StatisticsOverview['selectedAvatar'];
  let count = 0;
  for (const { record, self } of games) {
    const participant =
      playerId === 'self'
        ? self
        : record.participants.find((p) => !p.isGhost && subjectKey(p) === playerId);
    if (!participant) continue;
    if (count === 0) selectedAvatar = options.avatarFor?.(participant);
    const result = matchTotals(record, participant, countries, opponents, accuracy);
    if (count >= offset && matches.length < (options.limit ?? PAGE_SIZE)) {
      const viewer = options.includeMatchMetrics ? self : undefined;
      const summary = matchSummary(record, participant, viewer);
      if (options.includeMatchMetrics) summary.metrics = metrics(result);
      matches.push(summary);
    }
    count++;
    addTotals(totals, result);
    const key = statisticsModeKey(record);
    const mode = modes.get(key) ?? {
      ...matchMode(record),
      games: 0,
      totals: emptyTotals(),
    };
    // Legacy and moving Blink share a key, but only confirmed movement belongs in the UI label.
    if (options.includeMatchMetrics && unknownMixedBlinkMovement(record)) {
      delete mode.blinkMoveEnabled;
    }
    mode.games++;
    addTotals(mode.totals, result);
    modes.set(key, mode);
  }
  return {
    players,
    ...standings,
    ...(options.includeMatchMetrics && {
      filter,
      hasHistory: shared.length > 0,
      excludedMatches: excluded.map(({ record, self }) => excludedSummary(record, self)),
    }),
    selectedPlayer,
    ...(selectedAvatar && { selectedAvatar }),
    metrics: metrics(totals),
    incompleteHistory: totals.incomplete,
    accuracy: accuracy.summary(totals.answered),
    ...(playerId === 'self' ? getPinStatistics(games, matchKey) : {}),
    roundGrowthExcluded: totals.growth > 0,
    countries: countryResults(countries),
    comparisons: opponents?.results(),
    modes: [...modes.values()].map(({ totals: result, ...mode }) => ({
      ...mode,
      ...metrics(result),
    })),
    matches,
    nextOffset: offset + matches.length < count ? offset + matches.length : null,
  };
}

function replayAnswerForViewer(
  answer: ArchivedAnswer,
  participant: Participant | undefined,
  viewerId: string,
  recovered: ArchivedAnswer['bot'],
): StatisticsAnswer {
  const { privateGuessTrail, privatePinFeedback, previous } = answer;
  const own = participant?.id === viewerId && !participant.isGhost && !participant.isAi;
  const bot = answer.bot?.journal || !recovered ? answer.bot : { ...answer.bot, ...recovered };
  return {
    id: answer.id,
    lat: answer.lat,
    lng: answer.lng,
    distanceKm: answer.distanceKm,
    roundScore: answer.roundScore,
    countryBonusPoints: answer.countryBonusPoints,
    growthPoints: answer.growthPoints,
    correctCountry: answer.correctCountry,
    explanation: answer.explanation,
    usedDraft: answer.usedDraft,
    ...(answer.ghost && participant?.isGhost && { ghost: answer.ghost }),
    ...(previous && participant && !participant.isAi && !participant.isGhost && { previous }),
    bot: participant?.isGhost ? undefined : bot,
    pinFeedback: own ? privatePinFeedback : undefined,
    guessTrail: participant?.isAi
      ? botGuessTrail(bot?.journal, answer)
      : own
        ? privateGuessTrail
        : undefined,
  };
}

export function getStatisticsMatch(
  records: readonly MatchRecord[],
  profileId: string,
  matchId: string,
  recoveredAnswers: LegacyAnswers = {},
  recoveredJournals?: LegacyJournals,
  avatarFor?: (participant: Participant) => StatisticsMatchDetail['winnerAvatar'],
): StatisticsMatchDetail | null {
  const match = sharedMatches(records, profileId).find(
    ({ record }) => matchKey(record) === matchId,
  );
  if (!match) return null;
  const { record, self } = match;
  const { replayLeader } = matchOutcome(record);
  const incompleteIds = incompleteReplayScores(record);
  const participants = new Map(record.participants.map((p) => [p.id, p]));
  return {
    ...matchSummary(record, self),
    countryBonus: record.countryBonus,
    participants: record.participants.map((p) => ({
      ...publicParticipant(p),
      rank: p.rank,
      totalScore: p.totalScore,
      answeredRounds: p.answeredRounds,
      totalDistanceKm: p.totalDistanceKm,
    })),
    humanVsAi: record.humanVsAi,
    winnerAvatar: replayLeader && avatarFor?.(replayLeader),
    rounds: record.rounds.map((round) => {
      const answers = round.answers ?? legacyReplayAnswers(record, round, recoveredAnswers);
      const missingScoreIds = incompleteIds.filter(
        (id) => !answers.some((answer) => answer.id === id),
      );
      return {
        roundNumber: round.roundNumber,
        camera: playedCamera(record, round.roundNumber),
        targetLat: round.targetLat,
        targetLng: round.targetLng,
        countryNameRu: round.countryNameRu,
        answers: answers.map((answer) => {
          const recovered = answer.bot?.journal
            ? undefined
            : recoveredJournals?.get(legacyAnswerKey(record, round.roundNumber, answer.id));
          return replayAnswerForViewer(answer, participants.get(answer.id), self.id, recovered);
        }),
        hasArchivedAnswers: round.answers !== undefined,
        missingScoreIds: missingScoreIds.length ? missingScoreIds : undefined,
      };
    }),
  };
}
