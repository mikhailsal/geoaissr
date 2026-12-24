import { expect, test } from 'bun:test';
import { matchRecordSchema, type MatchRecord } from '../../shared/storage-schemas.ts';
import { computeWins6h, createWinsClock } from '../engine/wins.ts';
import { player, record, viewer } from './statistics-fixtures.ts';
import { matchKey } from './statistics-sample.ts';
import { getStatisticsMatch, getStatisticsOverview } from './statistics.ts';

function scoredGame(hour: string, players: MatchRecord['participants']) {
  const game = record(hour, players);
  for (const answer of game.rounds[0]?.answers ?? []) {
    const seat = players.find((p) => p.id === answer.id);
    if (seat) answer.roundScore = seat.totalScore;
  }
  return game;
}

function duel(hour: string) {
  return scoredGame(hour, [
    player('me', viewer.profileId),
    { ...player('peer', 'peer-profile'), rank: 2, totalScore: 2000 },
  ]);
}

function damageGame(completed: boolean): MatchRecord {
  const game = scoredGame('13', [
    { ...player('late', 'late-profile', 'Practice'), totalScore: 5000, rank: 3 },
    { ...player('me', viewer.profileId), totalScore: 3000, rank: 2 },
    { ...player('bot', '', 'Bot'), isAi: true, profileId: undefined },
  ]);
  const hp = completed ? 1000 : 2000;
  return matchRecordSchema.parse({
    ...game,
    winCondition: 'damage',
    startingHealth: hp,
    completed,
    damage: [
      { id: 'bot', health: hp, damage: 0, score: 4000, rank: 1 },
      {
        id: 'me',
        health: hp - 1000,
        damage: 1000,
        score: 3000,
        rank: 2,
        ...(completed && { eliminatedRound: 1 }),
      },
    ],
  });
}

test('statistics use explicit goal completion alongside historic fixed match lengths', () => {
  const legacy = matchRecordSchema.parse(duel('10'));
  const partial = { ...duel('11'), plannedRounds: 2 };
  const reached = matchRecordSchema.parse({
    ...duel('12'),
    plannedRounds: 5,
    winCondition: 'score',
    scoreTarget: 4000,
    completed: true,
  });
  const stopped = matchRecordSchema.parse({
    ...duel('14'),
    winCondition: 'score',
    scoreTarget: 5000,
    completed: false,
  });
  const damage = damageGame(false);
  const games = [legacy, partial, reached, stopped, damage];
  const completed = getStatisticsOverview(games, viewer, 'self', 0, { includeWinTable: true });
  expect(completed?.matches.map((m) => m.id)).toEqual([matchKey(reached), matchKey(legacy)]);
  expect(completed?.matches[0]).toMatchObject({
    winCondition: 'score',
    scoreTarget: 4000,
    completed: true,
  });
  expect(completed?.matches[1]).not.toHaveProperty('completed');
  expect(completed?.winTable?.find((p) => p.isSelf)).toMatchObject({ games: 2, wins: 2 });
  const unfinished = getStatisticsOverview(
    games,
    { ...viewer, statisticsFilter: 'unfinished' },
    'self',
    0,
  );
  expect(unfinished?.matches.map((m) => m.id)).toEqual([stopped, damage, partial].map(matchKey));
  for (const game of [stopped, damage]) {
    const detail = getStatisticsMatch(
      games,
      viewer.profileId,
      matchKey(game),
      {},
      undefined,
      () => {
        throw new Error('Interrupted goal has no winner');
      },
    );
    expect(detail?.completed).toBe(false);
  }
});

test('practice points stay public but only damage contestants enter win tables', () => {
  const game = damageGame(true);
  const options = { includeWinTable: true, includeMatchMetrics: true };
  const stats = getStatisticsOverview([game], viewer, 'self', 0, options);
  expect(stats?.matches[0]?.participants.map((p) => p.id)).toEqual(['bot', 'me', 'late']);
  expect(stats?.winTable).toHaveLength(2);
  expect(stats?.winTable?.[0]).toMatchObject({ isAi: true, wins: 1, games: 1 });
  expect(stats?.winBreakdown?.characters.map((p) => p.name)).toEqual(['Bot', viewer.nick]);
  expect(stats?.winBreakdown?.charactersWithOthers).toEqual([]);
  expect(stats?.winBreakdown?.modelsWithOthers).toEqual([]);
  const practice = getStatisticsOverview(
    [game],
    { ...viewer, profileId: 'late-profile' },
    'self',
    0,
    options,
  );
  expect(practice?.matches[0]).toMatchObject({ score: 5000, completed: true, damage: game.damage });
  expect(practice?.metrics.averageScore).toBe(5000);
  expect(practice?.incompleteHistory).toBe(false);
  expect(practice?.winTable?.some((p) => p.isSelf)).toBe(false);
  const id = matchKey(game);
  const excluded = getStatisticsOverview(
    [game],
    { ...viewer, excludedMatchIds: [id] },
    'self',
    0,
    options,
  );
  expect(excluded?.excludedMatches?.[0]).toMatchObject({ completed: true, damage: game.damage });
  const detail = getStatisticsMatch([game], viewer.profileId, id);
  expect(detail).toMatchObject({
    winCondition: 'damage',
    startingHealth: 1000,
    damage: game.damage,
  });
  expect(JSON.stringify(detail)).not.toContain('late-profile');
});

test('six-hour trophies and clock retention agree on completed goals and sole survivors', () => {
  const damage = damageGame(true);
  const stopped = damageGame(false);
  const score: MatchRecord = {
    ...duel('11'),
    winCondition: 'score',
    completed: true,
    plannedRounds: 3,
  };
  const records = [
    damage,
    stopped,
    { ...stopped, completed: true },
    score,
    { ...score, completed: false, plannedRounds: 1 },
  ];
  const now = Date.parse(damage.endedAt);
  const wins = computeWins6h(records, now, {});
  expect(wins.byBotId.bot).toBe(1);
  expect(wins.byProfileId[viewer.profileId]).toBe(1);
  const clock = createWinsClock(
    records,
    () => now,
    () => ({}),
    (current) => {
      expect(current).toEqual(wins);
    },
  );
  try {
    clock.refresh();
    expect(records).toEqual([damage, score]);
  } finally {
    clock.dispose();
  }
});
