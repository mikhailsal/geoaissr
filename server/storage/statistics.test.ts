import { expect, test } from 'bun:test';
import { statisticsModeKey, type WinTableRow } from '../../shared/statistics.ts';
import { getRegionDiagonalKm } from '../../shared/regions.ts';
import { calculateRoundScore, haversineDistanceKm } from '../../shared/score.ts';
import { matchRecordSchema, type MatchRecord } from '../../shared/storage-schemas.ts';
import { getStatisticsMatch, getStatisticsOverview } from './statistics.ts';
import { personalGames, player, record, viewer, type Participant } from './statistics-fixtures.ts';

test('peer statistics combine stable profiles across seats and include only shared matches', () => {
  const old = record('10', [player('own-old', viewer.profileId), player('peer-old', 'peer')]);
  const latest = record('11', [
    player('own-new', viewer.profileId),
    player('peer-new', 'peer', 'Паша'),
    player('other-seat', 'other'),
  ]);
  const privateMatch = record('12', [
    player('peer-private', 'peer'),
    player('stranger-seat', 'stranger'),
  ]);
  const records = [old, latest, privateMatch];
  const peers = getStatisticsOverview(records, viewer, 'self', 0)?.players ?? [];
  expect(peers.map(({ name, games }) => [name, games])).toEqual([
    ['Оля', 2],
    ['Паша', 2],
    ['Саша', 1],
  ]);
  const peer = peers.find(({ name }) => name === 'Паша');
  if (!peer) throw new Error('Shared peer was omitted');
  const result = getStatisticsOverview(records, viewer, peer.id, 0);
  expect(result?.metrics).toEqual({
    rounds: 2,
    averageScore: 4000,
    averageDistanceKm: 12,
    countryHits: 2,
    countryAttempts: 2,
  });
  expect(result?.countries).toMatchObject([{ country: 'Франция', rounds: 2 }]);
  expect(result?.modes).toMatchObject([{ map: 'cities', moveEnabled: false, games: 2 }]);
  expect(new Set(result?.matches.map(({ id }) => id)).size).toBe(2);
  const match = result?.matches[0];
  if (!match) throw new Error('Shared match was omitted');
  expect(getStatisticsMatch(records, 'stranger', match.id)).toBeNull();
  expect(getStatisticsMatch(records, viewer.profileId, match.id)?.rounds[0]?.answers).toHaveLength(
    3,
  );
});

test('legacy history contributes match metrics without inventing per-round human answers', () => {
  const legacy = record('10', [player('own-seat', viewer.profileId)]);
  legacy.rounds.forEach((round) => {
    delete round.answers;
  });
  const result = getStatisticsOverview([legacy], viewer, 'self', 0);
  expect(result?.metrics).toEqual({
    rounds: 1,
    averageScore: 4000,
    averageDistanceKm: 12,
    countryHits: 0,
    countryAttempts: 0,
  });
  expect(result?.countries).toEqual([]);
  const match = result?.matches[0];
  if (!match) throw new Error('Legacy match was omitted');
  expect(getStatisticsMatch([legacy], viewer.profileId, match.id)?.rounds[0]).toMatchObject({
    targetLat: 48.86,
    targetLng: 2.35,
    hasArchivedAnswers: false,
    answers: [],
  });
});

test('paginates exactly twelve newest matches and keeps opaque ids unique', () => {
  const records = Array.from({ length: 13 }, (_, index) =>
    record(String(index + 1).padStart(2, '0'), [player(`seat-${index}`, viewer.profileId)]),
  );
  const first = getStatisticsOverview(records, viewer, 'self', 0);
  const second = getStatisticsOverview(records, viewer, 'self', 12);
  const all = getStatisticsOverview(records, viewer, 'self', 0, {
    includeMatchMetrics: true,
    limit: 13,
  });
  expect(all?.matches).toHaveLength(13);
  expect(all?.matches.at(-1)?.id).toBe(second?.matches[0]?.id);
  expect(all?.matches.at(-1)?.metrics).toBeDefined();
  expect(all?.nextOffset).toBeNull();
  expect(first?.matches).toHaveLength(12);
  expect(first?.nextOffset).toBe(12);
  expect(second?.matches).toHaveLength(1);
  expect(second?.nextOffset).toBeNull();
  expect(
    new Set([...(first?.matches ?? []), ...(second?.matches ?? [])].map(({ id }) => id)).size,
  ).toBe(13);
  expect(first?.matches[0]?.endedAt).toContain('13:01:00');
  expect(second?.matches[0]?.endedAt).toContain('01:01:00');
});

test('splits mode aggregates by map, region, and movement setting', () => {
  const standard = record('10', [player('a', viewer.profileId)]);
  const otherRegion = record('11', [player('b', viewer.profileId)]);
  otherRegion.region = 'europe';
  const airports = record('12', [player('c', viewer.profileId)]);
  airports.map = 'airports';
  const moving = record('13', [player('d', viewer.profileId)]);
  moving.moveEnabled = true;
  const modes =
    getStatisticsOverview([standard, otherRegion, airports, moving], viewer, 'self', 0)?.modes ??
    [];
  expect(modes).toHaveLength(4);
  expect(modes.map(({ map, region, moveEnabled }) => [map, region, moveEnabled]).sort()).toEqual([
    ['airports', 'world', false],
    ['cities', 'europe', false],
    ['cities', 'world', false],
    ['cities', 'world', true],
  ]);
});

test('uses archived answers for weighted score and distance metrics', () => {
  const one = record('10', [player('a', viewer.profileId)]);
  const two = record('11', [
    { ...player('b', viewer.profileId), totalScore: 1000, totalDistanceKm: 30 },
  ]);
  const round = two.rounds[0];
  if (!round) throw new Error('Missing fixture round');
  round.answers = [
    { id: 'b', lat: 1, lng: 2, distanceKm: 30, roundScore: 1000, correctCountry: false },
  ];
  const result = getStatisticsOverview([one, two], viewer, 'self', 0, {
    includeMatchMetrics: true,
  });
  const baseline = getStatisticsOverview([one, two], viewer, 'self', 0);
  expect(baseline?.matches[0]).not.toHaveProperty('metrics');
  expect(result?.matches.map((m) => m.metrics)).toEqual([
    { rounds: 1, averageScore: 1000, averageDistanceKm: 30, countryHits: 0, countryAttempts: 1 },
    { rounds: 1, averageScore: 4000, averageDistanceKm: 12, countryHits: 1, countryAttempts: 1 },
  ]);
  expect(result?.metrics).toEqual({
    rounds: 2,
    averageScore: 2500,
    averageDistanceKm: 21,
    countryHits: 1,
    countryAttempts: 2,
  });
});

test('legacy bot telemetry contributes a country row without inventing country hits', () => {
  const bot: Participant = {
    id: 'bot-1',
    name: 'Haiku',
    color: 'p-2',
    isAi: true,
    totalScore: 3000,
    rank: 1,
    answeredRounds: 1,
    totalDistanceKm: 15,
  };
  const legacy = record('10', [player('human', viewer.profileId), bot]);
  const round = legacy.rounds[0];
  if (!round) throw new Error('Missing fixture round');
  delete round.answers;
  round.bots = [
    {
      botId: 'bot-1',
      name: 'Haiku',
      harness: 'claude',
      model: 'haiku',
      hadGuessBeforeStop: true,
      timeToFirstGuessMs: 1,
      timeToLastGuessMs: 1,
      turnsUsed: 1,
      score: 3000,
      distanceKm: 15,
      terminationReason: 'finished',
    },
  ];
  const result = getStatisticsOverview([legacy], viewer, 'self', 0);
  const ai = result?.players.find((player) => player.isAi);
  const aiStats = ai
    ? getStatisticsOverview([legacy], viewer, ai.id, 0, { includeMatchMetrics: true })
    : null;
  expect(aiStats?.metrics).toMatchObject({ rounds: 1, averageScore: 3000, averageDistanceKm: 15 });
  expect(aiStats?.countries).toMatchObject([{ country: 'Франция', rounds: 1, averageScore: 3000 }]);
  expect(aiStats?.countries[0]?.countryAttempts).toBe(0);
  expect(aiStats?.matches[0]?.metrics?.countryAttempts).toBe(0);
});

test('partial archives preserve the recorded participant totals', () => {
  const incomplete = record('14', [player('missing-seat', viewer.profileId)]);
  const round = incomplete.rounds[0];
  if (!round) throw new Error('Missing fixture round');
  round.answers = [];
  const result = getStatisticsOverview([incomplete], viewer, 'self', 0);
  expect(result?.metrics).toMatchObject({ rounds: 1, averageScore: 4000, averageDistanceKm: 12 });
  const matchId = result?.matches[0]?.id ?? '';
  expect(getStatisticsMatch([incomplete], viewer.profileId, matchId)?.rounds).toMatchObject([
    { hasArchivedAnswers: true, missingScoreIds: ['missing-seat'] },
  ]);
});

test('replay skips the first round for a player who joined in the second', () => {
  const match = record('14', [player('host', viewer.profileId), player('late-seat', 'peer')]);
  const first = match.rounds[0];
  if (!first?.answers) throw new Error('Missing fixture answers');
  match.playedRounds = 2;
  match.plannedRounds = 2;
  match.rounds.push({
    ...first,
    roundNumber: 2,
    answers: first.answers.filter(({ id }) => id === 'late-seat'),
  });
  first.answers = first.answers.filter(({ id }) => id !== 'late-seat');
  const matchId = getStatisticsOverview([match], viewer, 'self', 0)?.matches[0]?.id ?? '';
  const detail = getStatisticsMatch([match], viewer.profileId, matchId);
  expect(detail?.rounds).toHaveLength(2);
  expect(detail?.rounds[0]?.missingScoreIds).toBeUndefined();
});

test('same seat and name remain private when profile ids differ', () => {
  const first = record('10', [
    player('seat-1', viewer.profileId, 'Саша'),
    player('peer-seat', 'peer-a', 'Ира'),
  ]);
  const second = record('11', [
    player('seat-2', viewer.profileId, 'Саша'),
    player('peer-seat', 'peer-b', 'Ира'),
  ]);
  const overview = getStatisticsOverview([first, second], viewer, 'self', 0);
  expect(overview?.players.filter(({ name }) => name === 'Ира')).toHaveLength(2);
  expect(overview?.players.filter(({ name }) => name === 'Ира').map(({ games }) => games)).toEqual([
    1, 1,
  ]);
});

// Value: protects=a stored match keeps its round growth through the history file and the replay
// gets it, while a match without growth gets none; fails_when=the record schema strips the field or
// the replay detail leaves it out; why_new=the replay shows the multiplier of each round;
// seam=match record schema → statistics detail; no_claim=the replay markup (statistics.spec.ts)
test('the replay detail carries the round growth the match was played with', () => {
  const roundGrowth = {
    roundGrowthEnabled: true,
    roundGrowthPercent: 10,
    roundGrowthStartRound: 3,
  };
  const grown = matchRecordSchema.parse({
    ...record('10', [player('seat', viewer.profileId)]),
    roundGrowth,
  });
  const plain = { ...record('11', [player('seat', viewer.profileId)]), matchId: 'plain' };
  const matches = getStatisticsOverview([grown, plain], viewer, 'self', 0)?.matches ?? [];
  const details = matches.map(({ id }) => getStatisticsMatch([grown, plain], viewer.profileId, id));
  expect(details.map((detail) => detail?.roundGrowth)).toEqual([undefined, roundGrowth]);
});

test('the archive accepts complete country rules and leaves legacy matches unknown', () => {
  const old = record('10', [player('seat', viewer.profileId)]);
  const rules = { countryBonusEnabled: true, countryMultiplier: 1.4, countryScoreCap: 6200 };
  expect(matchRecordSchema.parse(old).countryBonus).toBeUndefined();
  for (const countryBonus of [
    rules,
    { ...rules, countryBonusEnabled: false, countryScoreCap: 0 },
  ]) {
    const saved = matchRecordSchema.parse({ ...old, countryBonus });
    expect(saved.countryBonus).toEqual(countryBonus);
    const match = getStatisticsOverview([saved], viewer, 'self', 0)?.matches[0];
    if (!match) throw new Error('Missing archived match');
    expect(getStatisticsMatch([saved], viewer.profileId, match.id)?.countryBonus).toEqual(
      countryBonus,
    );
  }
  for (const countryScoreCap of [undefined, -1, 0.5, Number.MAX_SAFE_INTEGER]) {
    expect(
      matchRecordSchema.safeParse({ ...old, countryBonus: { ...rules, countryScoreCap } }).success,
    ).toBe(false);
  }
});

function grownRecord(hour: string): MatchRecord {
  const base = record(hour, [{ ...player('seat', viewer.profileId), totalScore: 4400 }]);
  return {
    ...base,
    matchId: `grown-${hour}`,
    roundGrowth: { roundGrowthEnabled: true, roundGrowthPercent: 10, roundGrowthStartRound: 2 },
    rounds: base.rounds.map((round) => ({
      ...round,
      answers: round.answers?.map((answer) => ({ ...answer, roundScore: 4400, growthPoints: 400 })),
    })),
  };
}

// Value: protects=averages, countries and modes leave round growth out and say so, while the match
// list keeps the total the places were given by; fails_when=a grown round lifts a country or mode
// average, the archive check falls back to the grown recorded total, or the overview stops flagging
// the exclusion; why_new=the owner chose growth-free statistics; seam=match record → statistics;
// no_claim=the note's wording (lobby-settings-invite.spec.ts)
test('statistics average rounds without their growth and flag it', () => {
  const plain = record('10', [player('seat', viewer.profileId)]);
  const overview = getStatisticsOverview([plain, grownRecord('11')], viewer, 'self', 0, {
    includeMatchMetrics: true,
  });
  expect(overview?.metrics.averageScore).toBe(4000);
  expect(overview?.matches.map((m) => m.metrics?.averageScore)).toEqual([4000, 4000]);
  expect(overview?.countries).toMatchObject([{ country: 'Франция', averageScore: 4000 }]);
  expect(overview?.modes).toMatchObject([{ games: 2, averageScore: 4000 }]);
  expect(overview?.roundGrowthExcluded).toBe(true);
  expect(
    overview?.matches.map(({ score, roundGrowth }) => [score, roundGrowth?.roundGrowthPercent]),
  ).toEqual([
    [4400, 10],
    [4000, undefined],
  ]);
  expect(getStatisticsOverview([plain], viewer, 'self', 0)?.roundGrowthExcluded).toBe(false);
});

// Value: protects=a partly archived grown match drops only the growth it can see from the average;
// fails_when=the fallback subtracts nothing, or the growth is subtracted twice or from the total;
// why_new=the complete-archive path is the only one covered; seam=match record → statistics;
// no_claim=growth of the rounds missing from the archive (unknown, stays in by design)
test('a partly archived grown match keeps the growth of its missing rounds', () => {
  const base = grownRecord('15');
  const participant = { ...player('seat', viewer.profileId), totalScore: 9000, answeredRounds: 2 };
  const partial: MatchRecord = {
    ...base,
    plannedRounds: 2,
    playedRounds: 2,
    participants: [participant],
  };
  const result = getStatisticsOverview([partial], viewer, 'self', 0);
  expect(result?.metrics).toMatchObject({ rounds: 2, averageScore: 4300 });
  expect(result?.roundGrowthExcluded).toBe(true);
});

test('pin statistics are private and count legacy trails for distance only', () => {
  const roster = [player('own', viewer.profileId), player('peer', 'peer-profile', 'Паша')];
  const old = record('10', roster);
  const current = record('11', roster);
  const round = current.rounds[0];
  const self = round?.answers?.[0];
  const peer = round?.answers?.[1];
  const historical = old.rounds[0]?.answers?.[0];
  if (!round || !self || !peer || !historical) throw new Error('Missing answers');
  const trail = [
    { lat: 0, lng: 0 },
    { lat: round.targetLat, lng: round.targetLng },
  ];
  self.privateGuessTrail = trail;
  historical.privateGuessTrail = [...trail].reverse();
  self.privatePinFeedback = { pointsChange: 20, bestEarlierGain: 5 };
  peer.privateGuessTrail = trail;
  peer.privatePinFeedback = { pointsChange: -100, bestEarlierGain: 110 };
  const records = [
    matchRecordSchema.parse(current),
    matchRecordSchema.parse(old),
    record('09', roster),
  ];
  const overview = getStatisticsOverview(records, viewer, 'self', 0);
  expect(overview?.pinChanges).toEqual({
    rounds: 2,
    pointRounds: 1,
    averageDistanceChangeKm: 0,
    averagePointsChange: 20,
    pointsImproved: 1,
  });
  const peerKey = overview?.players.find(({ name }) => name === 'Паша')?.id;
  const match = overview?.matches[0];
  if (!peerKey || !match) throw new Error('Missing peer or match');
  expect(getStatisticsOverview(records, viewer, peerKey, 0)?.pinChanges).toBeUndefined();
  const detail = getStatisticsMatch(records, viewer.profileId, match.id);
  const answers = detail?.rounds[0]?.answers;
  expect(answers?.find(({ id }) => id === self.id)?.pinFeedback).toEqual(self.privatePinFeedback);
  expect(answers?.find(({ id }) => id === peer.id)?.pinFeedback).toBeUndefined();
  expect(JSON.stringify(detail)).not.toContain('privatePinFeedback');
});

// Value: protects=statistics include ties and losses in the mean and denominator without counting them as gains;
// fails_when=only improvements are averaged, distance is signed backwards, or empty stats show zero instead of no data;
// why_new=the legacy test mixes a positive delta with missing points, not measured losses and ties; seam=none;
// no_claim=does not render the statistics panel.
test('pin statistics distinguish no data, gains, losses, and ties', () => {
  const participants = [player('own', viewer.profileId)];
  const empty = record('08', participants);
  expect(getStatisticsOverview([empty], viewer, 'self', 0)?.pinChanges).toEqual({
    rounds: 0,
    pointRounds: 0,
    averageDistanceChangeKm: null,
    averagePointsChange: null,
    pointsImproved: 0,
  });
  const records = [50, -20, 0].map((pointsChange, index) => {
    const match = record(`1${index}`, participants);
    const round = match.rounds[0];
    const answer = round?.answers?.[0];
    if (!round || !answer) throw new Error('Missing answer');
    const target = { lat: round.targetLat, lng: round.targetLng };
    const first = index === 1 ? target : { lat: 0, lng: 0 };
    const final = index === 1 ? { lat: 0, lng: 1 } : target;
    answer.privateGuessTrail = [first, final];
    answer.privatePinFeedback = { pointsChange, bestEarlierGain: Math.max(0, -pointsChange) };
    return match;
  });
  const changes = getStatisticsOverview(records, viewer, 'self', 0)?.pinChanges;
  expect(changes).toMatchObject({
    rounds: 3,
    pointRounds: 3,
    averagePointsChange: 10,
    pointsImproved: 1,
  });
  const target = { lat: 48.86, lng: 2.35 };
  expect(changes?.averageDistanceChangeKm).toBeCloseTo(
    (haversineDistanceKm({ lat: 0, lng: 1 }, target) -
      2 * haversineDistanceKm({ lat: 0, lng: 0 }, target)) /
      3,
  );
});

// Value: protects=distance-only scores and skips use different denominators;
// fails_when=bonus points, growth, unanswered rounds or the world scale leak into accuracy;
// why_new=existing averages exercise the actual match score, not the normalized score;
// seam=archived answers to overview; no_claim=no UI formatting.
test('accuracy follows each region, excludes skips and resists one distant miss', () => {
  const game = record('10', [player('seat', viewer.profileId)]);
  game.region = 'europe';
  const perfect = grownRecord('11');
  const miss = record('12', [player('seat', viewer.profileId)]);
  const skip = record('13', [
    { ...player('seat', viewer.profileId), totalScore: 0, totalDistanceKm: 0, answeredRounds: 0 },
  ]);
  const skippedRound = skip.rounds[0];
  const near = perfect.rounds[0]?.answers?.[0];
  const far = miss.rounds[0]?.answers?.[0];
  if (!near || !far || !skippedRound) throw new Error('Missing fixture round');
  near.distanceKm = 0;
  near.countryBonusPoints = 600;
  far.distanceKm = 14000;
  far.correctCountry = false;
  skippedRound.answers = [
    { id: 'seat', lat: null, lng: null, distanceKm: null, roundScore: 0, correctCountry: false },
  ];
  const stats = getStatisticsOverview([game, perfect, miss, skip], viewer, 'self', 0);
  expect(stats?.metrics).toMatchObject({
    rounds: 4,
    averageScore: 3000,
    countryHits: 2,
    countryAttempts: 3,
  });
  expect(stats?.accuracy).toEqual({
    answered: 3,
    distances: 3,
    medianDistanceKm: 12,
    scored: 3,
    averageBaseScore:
      (calculateRoundScore(12, getRegionDiagonalKm('europe')) +
        5000 +
        calculateRoundScore(14000, getRegionDiagonalKm('world'))) /
      3,
  });
  expect(getStatisticsOverview([skip], viewer, 'self', 0)?.accuracy).toEqual({
    answered: 0,
    distances: 0,
    medianDistanceKm: null,
    scored: 0,
    averageBaseScore: null,
  });
});

// Value: protects=the median and its sample sizes on incomplete archives;
// fails_when=totals become invented distances or retired regions get the world curve;
// why_new=the old tests only cover fallback averages; seam=overview; no_claim=dataset migrations.
test('only saved distances enter the median and only known regions enter base points', () => {
  const missing = record('12', [player('seat', viewer.profileId)]);
  missing.rounds = [];
  const retired = record('13', [player('seat', viewer.profileId)]);
  retired.region = 'country:MISSING';
  const answer = retired.rounds[0]?.answers?.[0];
  if (!answer) throw new Error('Missing fixture answer');
  answer.distanceKm = 30;
  const current = record('14', [player('seat', viewer.profileId)]);
  const stats = getStatisticsOverview([current, missing, retired], viewer, 'self', 0);
  expect(stats?.incompleteHistory).toBe(true);
  expect(stats?.accuracy).toEqual({
    answered: 3,
    distances: 2,
    medianDistanceKm: 21,
    scored: 1,
    averageBaseScore: calculateRoundScore(12, getRegionDiagonalKm('world')),
  });
});

// Value: protects=the viewer can open an older highlight without loading every page;
// fails_when=the most common outcome is mistaken for the net score or pointers target a reused seat;
// why_new=the existing pin mean has no replay identity; seam=overview to authorized replay;
// no_claim=no browser navigation.
test('first vs last counts ties and keeps the actual biggest swings beyond the first page', () => {
  const records = Array.from({ length: 14 }, (_, i) => {
    const match = record(String(i + 1).padStart(2, '0'), [
      player('seat', viewer.profileId),
      player('bob', 'peer', 'Боб'),
    ]);
    const answer = match.rounds[0]?.answers?.[0];
    if (!answer) throw new Error('Missing fixture answer');
    const pointsChange = [-100, 30, 10, 0][i];
    if (pointsChange !== undefined) {
      answer.privateGuessTrail = [
        { lat: 0, lng: 0 },
        { lat: 1, lng: 1 },
      ];
      answer.privatePinFeedback = { pointsChange, bestEarlierGain: Math.max(0, -pointsChange) };
    }
    return match;
  });
  const overview = getStatisticsOverview(records, viewer, 'self', 0);
  const comparison = overview?.pinComparison;
  const peer = overview?.players.find((p) => p.name === 'Боб');
  if (!comparison?.best || !comparison.worst || !peer)
    throw new Error('Missing highlights or peer');
  expect(comparison).toMatchObject({
    totalChange: '-60',
    firstWins: 1,
    ties: 1,
    best: { pointsChange: 30 },
    worst: { pointsChange: -100 },
  });
  expect(overview?.pinChanges?.pointsImproved).toBe(2);
  expect(overview?.matches.map((m) => m.id)).not.toContain(comparison.worst.matchId);
  for (const item of [comparison.best, comparison.worst]) {
    const game = getStatisticsMatch(records, viewer.profileId, item.matchId);
    expect(
      game?.rounds.find((r) => r.roundNumber === item.roundNumber)?.answers[0]?.pinFeedback
        ?.pointsChange,
    ).toBe(item.pointsChange);
  }
  expect(getStatisticsOverview(records, viewer, peer.id, 0)?.pinComparison).toBeUndefined();
  expect(getStatisticsOverview(records.slice(3), viewer, 'self', 0)?.pinComparison).toEqual({
    totalChange: '0',
    ties: 1,
    firstWins: 0,
  });
});

// Value: protects=an exact signed total even after large cancelling gains and losses;
// fails_when=the intermediate sum loses the deciding point; why_new=normal scores are small;
// seam=archived point feedback to JSON; no_claim=the game awards these values.
test('pin comparisons keep the deciding point when large gains and losses cancel', () => {
  const records = [-Number.MAX_SAFE_INTEGER, 1, Number.MAX_SAFE_INTEGER, 1].map(
    (pointsChange, i) => {
      const game = record(`1${i}`, [player('seat', viewer.profileId)]);
      const answer = game.rounds[0]?.answers?.[0];
      if (!answer) throw new Error('Missing fixture answer');
      answer.privateGuessTrail = [
        { lat: 0, lng: 0 },
        { lat: 1, lng: 1 },
      ];
      answer.privatePinFeedback = { pointsChange, bestEarlierGain: Math.max(0, -pointsChange) };
      return game;
    },
  );
  expect(getStatisticsOverview(records, viewer, 'self', 0)?.pinComparison?.totalChange).toBe('2');
  expect(
    getStatisticsOverview(records.slice(2), viewer, 'self', 0)?.pinComparison?.totalChange,
  ).toBe('9007199254740992');
});

function pairedGame(hour: string, mine: number | null, other: number | null, bot?: number) {
  const roster = [player('seat', viewer.profileId), player(`r${hour}`, 'peer', 'Вера')];
  if (bot !== undefined) roster.push({ ...player('ai', 'machine', 'Бот'), isAi: true });
  const game = record(hour, roster);
  const answers = game.rounds[0]?.answers;
  if (!answers) throw new Error('Missing answers');
  answers.forEach((answer, i) => {
    answer.distanceKm = [mine, other, bot][i] ?? null;
    answer.roundScore = i === 0 ? 20 : 15000;
    answer.growthPoints = i === 0 ? 10 : 10000;
  });
  return game;
}

// Value: protects=each common round counts once, no matter how busy the room;
// fails_when=pooling seats rather than rounds or comparing actual boosted points;
// why_new=ordinary overview metrics are not paired; seam=none; no_claim=rating skill across maps.
test('compares distance points on paired rounds and follows profiles across changing seats', () => {
  const duel = pairedGame('10', 0, 20000);
  const room = pairedGame('11', 20000, 0, 20000);
  const tie = pairedGame('12', 0, 0);
  const foreign = record('13', [player('outside', 'peer'), player('x', 'other')]);
  const stats = getStatisticsOverview([duel, room, tie, foreign], viewer, 'self', 0);
  const peer = stats?.players.find((p) => p.name === 'Вера');
  const find = (id: string) => stats?.comparisons?.find((row) => row.opponentId === id);
  if (!peer) throw new Error('Missing opponent');
  expect(find('all')).toMatchObject({
    rounds: 3,
    ahead: 1,
    behind: 1,
    myAverage: 10000 / 3,
    theirAverage: 2500,
    countries: [{ country: 'Франция', rounds: 3, ahead: 1, behind: 1 }],
  });
  expect(find('people')).toMatchObject({ rounds: 3, ahead: 1, behind: 1, theirAverage: 10000 / 3 });
  expect(find('bots')).toMatchObject({ rounds: 1, ahead: 0, behind: 0, theirAverage: 0 });
  expect(find(peer.id)?.countries).toEqual(find('people')?.countries);
  expect(getStatisticsOverview([duel, room], viewer, peer.id, 0)?.comparisons).toBeUndefined();
  expect(JSON.stringify(stats?.comparisons)).not.toContain('peer');
});

// Value: protects=unknown regions, skipped answers and absent seats never create free wins;
// fails_when=rounds are inferred from roster presence; why_new=tests both sides of pairing;
// seam=none; no_claim=country recognition.
test('comparisons need two saved distances on a known scale, including beyond page one', () => {
  const partial = pairedGame('11', 12, 30);
  partial.rounds[0]?.answers?.pop();
  const unknown = pairedGame('13', 1, 300);
  unknown.region = 'country:UNKNOWN';
  const games = [pairedGame('09', null, 1), pairedGame('10', 0, null), partial, unknown];
  expect(getStatisticsOverview(games, viewer, 'self', 0)?.comparisons).toEqual([]);
  const europe = pairedGame('01', 45, 700);
  europe.region = 'europe';
  const page = getStatisticsOverview(
    [...games, ...Array.from({ length: 10 }, () => pairedGame('19', 1, null)), europe],
    viewer,
    'self',
    12,
  );
  const scale = getRegionDiagonalKm('europe');
  expect(page?.comparisons?.find((c) => c.opponentId === 'all')).toMatchObject({
    rounds: 1,
    ahead: 1,
    myAverage: calculateRoundScore(45, scale),
    theirAverage: calculateRoundScore(700, scale),
  });
});

// Value: protects=country medians and confusion counts use actual final pins and only known hits;
// fails_when=sea guesses, missing country flags or other profiles get labelled as mistakes;
// why_new=no earlier overview resolves final coordinates; seam=local polygons; no_claim=every border case.
test('country breakdown keeps the denominators distinct and never invents a country at sea', () => {
  const games = [12, 16, 1000, 20, null].map((distance, i) => {
    const game = pairedGame(`1${i}`, distance, 10);
    const answer = game.rounds[0]?.answers?.[0];
    if (!answer) throw new Error('Missing guess');
    answer.lat = i === 2 ? 0 : 52.52;
    answer.lng = i === 2 ? 0 : 13.405;
    answer.correctCountry = i === 3 ? undefined : false;
    return game;
  });
  const stats = getStatisticsOverview(games, viewer, 'self', 0);
  expect(stats?.countries[0]).toMatchObject({
    rounds: 5,
    medianDistanceKm: 18,
    countryHits: 0,
    countryAttempts: 3,
    mixups: [{ country: 'Германия', count: 2 }],
  });
  const game = games[0];
  if (!game?.participants[0]) throw new Error('Missing participant');
  game.participants[0].answeredRounds = 0;
  expect(getStatisticsOverview([game], viewer, 'self', 0)?.accuracy).toMatchObject({
    answered: 1,
    distances: 1,
  });
});

// Value: protects=country highlights do not turn a tie into a lead from floating point residue;
// fails_when=averages of thirds accumulate rounding error; why_new=ordinary scores use whole points; seam=none.
test('three fractional field averages that cancel leave no country advantage', () => {
  const records = [1, 7, 1].map((points, index) => {
    const game = record(`1${index}`, [
      player('me', viewer.profileId),
      player('a', 'a'),
      player('b', 'b'),
      player('c', 'c'),
    ]);
    const scores = [1, points, 0, 0];
    game.rounds[0]?.answers?.forEach((answer, i) => {
      const desired = scores[i] ?? 0;
      answer.distanceKm = desired
        ? (-Math.log(desired / 5000) * getRegionDiagonalKm('world')) / 10
        : 20000;
    });
    return game;
  });
  const group = getStatisticsOverview(records, viewer, 'self', 0)?.comparisons?.find(
    (row) => row.opponentId === 'all',
  );
  expect(group).toMatchObject({
    myAverage: 1,
    theirAverage: 1,
    countries: [{ country: 'Франция', myAverage: 1, theirAverage: 1 }],
  });
});

test('Blink durations are distinct from ordinary moving games in statistics and replays', () => {
  const players = [player('seat', viewer.profileId)];
  const games = [undefined, 5, 10, 5].map((blinkSeconds, i) =>
    matchRecordSchema.parse({
      ...record(String(10 + i), players),
      moveEnabled: true,
      blinkSeconds,
    }),
  );
  const overview = getStatisticsOverview(games, viewer, 'self', 0);
  expect(overview?.modes.map((m) => [m.blinkSeconds, m.games])).toEqual([
    [5, 2],
    [10, 1],
    [undefined, 1],
  ]);
  const latest = overview?.matches[0];
  expect(latest?.blinkSeconds).toBe(5);
  expect(getStatisticsMatch(games, viewer.profileId, latest?.id ?? '')?.blinkSeconds).toBe(5);
});

test('the match sidebar uses the viewer’s rank and orders seats by score in peer history', () => {
  const game = record('10', [
    { ...player('third', 'other', 'Ира'), totalScore: 1500, rank: 3 },
    { ...player('mine', viewer.profileId, 'Оля'), totalScore: 2500, rank: 2 },
    player('first', 'peer', 'Паша'),
  ]);
  const peers = getStatisticsOverview([game], viewer, 'self', 0)?.players;
  const peer = peers?.find((p) => p.name === 'Паша');
  if (!peer) throw new Error('Missing peer');
  const match = getStatisticsOverview([game], viewer, peer.id, 0, { includeMatchMetrics: true })
    ?.matches[0];
  expect(match?.rank).toBe(1);
  expect(match?.viewer).toEqual({ id: 'mine', rank: 2 });
  expect(match?.participants.map((p) => p.name)).toEqual(['Паша', 'Оля', 'Ира']);
  expect(game.participants[0]?.name).toBe('Ира');
  const baseline = getStatisticsOverview([game], viewer, 'self', 0)?.matches[0];
  expect(baseline?.participants[0]?.name).toBe('Ира');
  expect(baseline).not.toHaveProperty('viewer');
});

test('single camera keys preserve historical groups except for stationary Blink', () => {
  const game = record('10', [player('seat', viewer.profileId)]);
  expect(statisticsModeKey(game)).toBe('cities:world:false');
  expect(statisticsModeKey({ ...game, moveEnabled: true })).toBe('cities:world:true');
  expect(statisticsModeKey({ ...game, nmpz: true })).toBe('cities:world:nmpz');
  const blink = { ...game, blinkSeconds: 5 };
  expect(statisticsModeKey(blink)).toBe('cities:world:5');
  expect(statisticsModeKey({ ...blink, cameraModes: ['blink'] })).toBe('cities:world:5');
  expect(statisticsModeKey({ ...blink, blinkMoveEnabled: false })).not.toBe('cities:world:5');
});

test('mixed games group by selection and rules rather than the shuffled schedule', () => {
  const players = [player('seat', viewer.profileId)];
  const mixed: Partial<MatchRecord> = {
    cameraModes: ['moving', 'blink'],
    cameraShuffle: true,
    blinkSeconds: 5,
    blinkMoveEnabled: false,
    cameraSchedule: ['blink'],
  };
  const games: MatchRecord[] = [
    { ...record('10', players), blinkSeconds: 5 },
    { ...record('11', players), ...mixed, cameraShuffle: false, cameraSchedule: ['moving'] },
    { ...record('12', players), ...mixed, blinkMoveEnabled: true },
    { ...record('13', players), ...mixed, blinkSeconds: 8 },
    { ...record('14', players), ...mixed, cameraModes: ['nmpz', 'blink'] },
    { ...record('15', players), ...mixed, cameraSchedule: ['moving'], moveEnabled: true },
    { ...record('16', players), ...mixed },
  ];
  const overview = getStatisticsOverview(games, viewer, 'self', 0);
  if (!overview) throw new Error('Missing camera statistics');
  expect(overview.modes.map((mode) => mode.games)).toEqual([2, 1, 1, 1, 1, 1]);
  expect(new Set(overview.modes.map(statisticsModeKey)).size).toBe(6);
  const latest = overview.matches[0];
  if (!latest) throw new Error('Missing mixed game');
  const detail = getStatisticsMatch(games, viewer.profileId, latest.id);
  for (const summary of [latest, detail, overview.modes[0]]) {
    expect(summary).toMatchObject({
      cameraModes: ['moving', 'blink'],
      cameraShuffle: true,
      blinkSeconds: 5,
      blinkMoveEnabled: false,
    });
    expect(summary).not.toHaveProperty('cameraSchedule');
  }
});

test('Blink NMPZ keeps its own group and movement rules in single and mixed archives', () => {
  const players = [player('seat', viewer.profileId)];
  const blink = { blinkSeconds: 5, blinkMoveEnabled: false };
  const games: MatchRecord[] = [
    { ...record('10', players), ...blink, blinkNmpz: false },
    { ...record('11', players), ...blink, cameraModes: ['blink'], blinkNmpz: true, nmpz: true },
    { ...record('12', players), ...blink, cameraModes: ['nmpz', 'blink'] },
    {
      ...record('13', players),
      ...blink,
      cameraModes: ['nmpz', 'blink'],
      blinkNmpz: true,
      blinkMoveEnabled: true,
    },
  ];
  const overview = getStatisticsOverview(games, viewer, 'self', 0);
  if (!overview) throw new Error('Missing Blink statistics');
  const keys = [
    'cities:world:cycle:nmpz,blink:nmpz:5',
    'cities:world:cycle:nmpz,blink:stationary:5',
    'cities:world:nmpz:5',
    'cities:world:stationary:5',
  ];
  expect(overview.modes.map(statisticsModeKey)).toEqual(keys);
  expect(overview.matches.map(statisticsModeKey)).toEqual(keys);
  for (const match of overview.matches.filter((m) => m.blinkNmpz)) {
    const detail = getStatisticsMatch(games, viewer.profileId, match.id);
    expect(detail).toMatchObject({ ...blink, blinkNmpz: true, cameraModes: match.cameraModes });
  }
});

test('wins use all shared competitive finishes regardless of field size, selected peer or page', () => {
  const self = player('a', viewer.profileId, 'Old name');
  const peer = player('b', 'peer', 'Old peer');
  const first = record('01', [self, { ...peer, rank: 2 }]);
  const tie = record('02', [self, player('new-seat', 'peer', 'Маша')]);
  const third = record('11', [
    self,
    { ...player('c', 'third', 'Маша'), rank: 2 },
    { ...player('d', 'fourth', 'Анна'), rank: 2 },
  ]);
  const other = record('12', [{ ...self, rank: 2 }, player('e', 'fifth', 'Яна')]);
  const foreign = record('13', [player('b', 'peer', 'Private rename'), player('x', 'private')]);
  const solo = record('14', [self]);
  const stopped = { ...record('15', [self, player('z', 'stopped')]), plannedRounds: 2 };
  const records = [first, third, stopped, foreign, tie, solo, other];
  const options = { includeWinTable: true, limit: 1 };
  const overview = getStatisticsOverview(records, viewer, 'self', 0, options);
  const expected: WinTableRow[] = [
    { name: 'Оля', isAi: false, isSelf: true, wins: 2, games: 4 },
    { name: 'Яна', isAi: false, wins: 1, games: 1 },
    { name: 'Анна', isAi: false, wins: 0, games: 1 },
    { name: 'Маша', isAi: false, wins: 0, games: 1 },
    { name: 'Маша', isAi: false, wins: 0, games: 2 },
  ];
  expect(overview?.winTable).toEqual(expected);
  const peerKey = overview?.players.find((p) => p.games === 2)?.id;
  if (!peerKey) throw new Error('Missing peer');
  const filtered = getStatisticsOverview(records, viewer, peerKey, 1, options);
  expect(filtered?.matches.map((match) => match.endedAt)).toEqual([first.endedAt]);
  expect(filtered?.winTable).toEqual(expected);
  const namesakes = getStatisticsOverview(
    records,
    { ...viewer, nick: 'Маша' },
    peerKey,
    1,
    options,
  );
  expect(namesakes?.winTable?.filter((row) => row.name === 'Маша')).toEqual([
    { name: 'Маша', isAi: false, isSelf: true, wins: 2, games: 4 },
    { name: 'Маша', isAi: false, wins: 0, games: 1 },
    { name: 'Маша', isAi: false, wins: 0, games: 2 },
  ]);
  expect(
    getStatisticsOverview([solo, stopped, foreign], viewer, 'self', 0, options)?.winTable,
  ).toEqual([]);
});

// protects=one eligible sample before pagination and opponent selection;
// fails_when=any excluded round leaks into personal metrics; no_claim=UI persistence.
test('completion and exclusions choose the same personal rounds across all analyses', () => {
  const games = personalGames();
  const options = { includeMatchMetrics: true, limit: 1 };
  const all = { ...viewer, statisticsFilter: 'all' } as const;
  const completed = getStatisticsOverview(games, viewer, 'self', 0, options);
  const id = completed?.matches[0]?.id;
  const peer = completed?.players[1]?.id;
  if (!id || !peer) throw new Error('Missing completed sample');
  expect(completed.filter).toBe('completed');
  expect(completed.metrics.averageScore).toBe(1000);
  expect(completed.pinComparison?.totalChange).toBe('200');
  const unfinished = getStatisticsOverview(
    games,
    { ...viewer, statisticsFilter: 'unfinished' },
    'self',
    0,
    options,
  );
  expect(unfinished?.metrics.averageScore).toBe(4000);
  const both = getStatisticsOverview(games, all, 'self', 0, options);
  expect(both?.metrics.averageScore).toBe(2000);
  expect(both?.nextOffset).toBe(1);
  const hidden = { ...all, excludedMatchIds: [id] };
  const sample = getStatisticsOverview(games, hidden, 'self', 0, options);
  expect(sample?.metrics).toMatchObject({ averageScore: 4000, rounds: 1, averageDistanceKm: 12 });
  expect(sample?.excludedMatches).toEqual(completed.matches);
  expect(sample?.excludedMatches?.[0]?.metrics).toMatchObject({
    averageDistanceKm: 100,
    countryHits: 2,
    countryAttempts: 2,
  });
  expect(sample?.accuracy).toEqual(unfinished?.accuracy);
  expect(sample?.countries).toEqual(unfinished?.countries);
  expect(sample?.modes).toEqual(unfinished?.modes);
  expect(sample?.comparisons).toEqual(unfinished?.comparisons);
  expect(sample?.pinChanges?.rounds).toBe(0);
  expect(sample?.pinComparison).toBeUndefined();
  expect(sample?.matches).toEqual(unfinished?.matches);
  expect(sample?.nextOffset).toBeNull();
  const other = getStatisticsOverview(games, hidden, peer, 0, options);
  expect(other?.metrics.averageScore).toBe(4000);
  expect(other?.excludedMatches).toEqual(sample?.excludedMatches);
  const empty = getStatisticsOverview(
    games,
    { ...viewer, excludedMatchIds: [id] },
    'self',
    0,
    options,
  );
  expect(empty?.matches).toEqual([]);
  expect(empty?.players).toHaveLength(1);
  expect(empty?.hasHistory).toBe(true);
  expect(empty?.excludedMatches?.[0]?.id).toBe(id);
  expect(
    getStatisticsOverview(games, { ...hidden, excludedMatchIds: [] }, 'self', 0, options)?.metrics
      .averageScore,
  ).toBe(2000);
});

test('zero rounds are not history; a solo zero score without a replay still counts as completed', () => {
  const self = {
    ...player('me', viewer.profileId),
    totalScore: 0,
    answeredRounds: 0,
    totalDistanceKm: 0,
  };
  const solo = { ...record('09', [self]), rounds: [] };
  const skipped = { ...record('10', [self]), playedRounds: 0, rounds: [] };
  const options = { includeMatchMetrics: true, includeWinTable: true };
  const all = { ...viewer, statisticsFilter: 'all' } as const;
  const never = getStatisticsOverview([skipped], all, 'self', 0, options);
  expect(never?.hasHistory).toBe(false);
  expect(never?.matches).toEqual([]);
  const history = getStatisticsOverview([solo, skipped], viewer, 'self', 0, options);
  expect(history?.hasHistory).toBe(true);
  expect(history?.matches).toHaveLength(1);
  expect(history?.metrics).toMatchObject({ rounds: 1, averageScore: 0 });
  expect(history?.winTable).toEqual([]);
});

test('exclusions include unrelated games and a filtered-out opponent is no longer selectable', () => {
  const shared = record('10', [player('me', viewer.profileId), player('them', 'peer')]);
  const solo = record('11', [player('me', viewer.profileId)]);
  const games = [shared, solo];
  const options = { includeMatchMetrics: true };
  const before = getStatisticsOverview(games, viewer, 'self', 0, options);
  const peer = before?.players[1]?.id;
  const soloId = before?.matches[0]?.id;
  const sharedId = before?.matches[1]?.id;
  if (!peer || !soloId || !sharedId) throw new Error('Missing fixture games');
  const own = { ...viewer, excludedMatchIds: [soloId] };
  const selected = getStatisticsOverview(games, own, peer, 0, options);
  expect(selected?.excludedMatches?.map((m) => m.id)).toEqual([soloId]);
  expect(selected?.matches.map((m) => m.id)).toEqual([sharedId]);
  expect(
    getStatisticsOverview(games, { ...viewer, excludedMatchIds: [sharedId] }, peer, 0, options),
  ).toBeNull();
});
