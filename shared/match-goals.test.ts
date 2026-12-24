import { expect, test } from 'bun:test';
import {
  evaluateGoal,
  goalFields,
  isCompletedMatch,
  isDynamicGoal,
  rankForGoal,
  type GoalRound,
} from './match-goals.ts';
import { applyRoundGrowth, rankStandings, roundScoreMaximum } from './score.ts';
import {
  DEFAULT_SCORE_TARGET,
  DEFAULT_STARTING_HEALTH,
  MAX_MATCH_ROUNDS,
} from './storage-schemas.ts';

function round(roundNumber: number, scores: Record<string, number>): GoalRound {
  return {
    roundNumber,
    entries: Object.entries(scores).map(([id, roundScore]) => ({ id, roundScore })),
  };
}

function item(id: string, totalScore: number, answeredRounds = 1, totalAnsweredDistanceKm = 0) {
  return { id, totalScore, answeredRounds, totalAnsweredDistanceKm };
}

const damage = { winCondition: 'damage', startingHealth: 3000 } as const;
const score = { winCondition: 'score', scoreTarget: 5000, rounds: 1 } as const;

test('legacy games finish by round count and preserve classic tiebreaks', () => {
  const settings = { rounds: 2 };
  const first = round(1, { a: 5000, b: 0 });
  expect(isDynamicGoal({})).toBe(false);
  expect(evaluateGoal(settings, [first])).toEqual({ complete: false });
  const result = evaluateGoal(settings, [first, round(2, { a: 0, b: 5000 })]);
  expect(result).toEqual({ complete: true });
  const items = [item('a', 5000, 1, 10), item('b', 5000, 2, 20), item('c', 5000, 2, 10)];
  expect(rankForGoal(items, result)).toEqual(rankStandings(items));
  expect(isCompletedMatch({ plannedRounds: 2, playedRounds: 1, completed: true })).toBe(false);
  expect(isCompletedMatch({ plannedRounds: 2, playedRounds: 2 })).toBe(true);
});

test('project only public settings, with defaults and no changes to legacy objects', () => {
  const legacy = { rounds: 2, privateField: 'secret' };
  expect(goalFields({})).toEqual({});
  const settings = { ...legacy, winCondition: 'damage' } as const;
  expect(goalFields(settings)).toEqual({
    winCondition: 'damage',
    scoreTarget: DEFAULT_SCORE_TARGET,
    startingHealth: DEFAULT_STARTING_HEALTH,
  });
  expect(goalFields({ ...damage, scoreTarget: 10 })).toEqual({ ...damage, scoreTarget: 10 });
  const first = round(1, { a: 0, b: 0 });
  expect(evaluateGoal(settings, [first]).damage?.map((row) => row.health)).toEqual([
    DEFAULT_STARTING_HEALTH,
    DEFAULT_STARTING_HEALTH,
  ]);
});

test('dynamic archives never infer completion from the placeholder round count', () => {
  for (const goal of [damage, score]) {
    const record = { ...goal, playedRounds: 7, plannedRounds: 7 };
    expect(isDynamicGoal(record)).toBe(true);
    expect(isCompletedMatch(record)).toBe(false);
    expect(isCompletedMatch({ ...record, completed: false })).toBe(false);
    expect(isCompletedMatch({ ...record, completed: true, plannedRounds: 1 })).toBe(true);
  }
});

test('score waits for a unique leader after the entire round, even past the old limit', () => {
  const rounds = [round(1, { a: 4999, b: 0 })];
  expect(evaluateGoal(score, rounds).complete).toBe(false);
  rounds.push(round(2, { a: 1, b: 5000 }));
  expect(evaluateGoal(score, rounds).complete).toBe(false);
  for (let n = 3; n <= MAX_MATCH_ROUNDS; n++) rounds.push(round(n, { a: 100, b: 100 }));
  expect(evaluateGoal(score, rounds).complete).toBe(false);
  rounds.push(round(MAX_MATCH_ROUNDS + 1, { a: 0, b: 1 }));
  expect(evaluateGoal(score, rounds)).toEqual({ complete: true });
  expect(evaluateGoal(score, [round(1, { a: 5000 })]).complete).toBe(true);
  const defaults = { winCondition: 'score' } as const;
  expect(evaluateGoal(defaults, [round(1, { a: DEFAULT_SCORE_TARGET - 1 })]).complete).toBe(false);
  expect(evaluateGoal(defaults, [round(1, { a: DEFAULT_SCORE_TARGET })]).complete).toBe(true);
});

test('tied leaders hit once; eliminated and late high scorers cannot attack', () => {
  const rounds = [round(1, { a: 4500, bot: 4500, c: 1700, d: 0 })];
  const first = evaluateGoal(damage, rounds);
  expect(first.complete).toBe(false);
  expect(first.damage).toEqual([
    { id: 'a', rank: 1, score: 4500, damage: 0, health: 3000 },
    { id: 'bot', rank: 1, score: 4500, damage: 0, health: 3000 },
    { id: 'c', rank: 3, score: 1700, damage: 2800, health: 200 },
    { id: 'd', rank: 4, score: 0, damage: 3000, health: 0, eliminatedRound: 1 },
  ]);
  rounds.push(round(2, { a: 1100, bot: 1000, d: 9000, late: 11000 }));
  expect(evaluateGoal(damage, rounds).damage).toEqual([
    { id: 'a', rank: 1, score: 5600, damage: 0, health: 3000 },
    { id: 'bot', rank: 2, score: 5500, damage: 100, health: 2900 },
    { id: 'c', rank: 3, score: 1700, damage: 200, health: 0, eliminatedRound: 2 },
    { id: 'd', rank: 4, score: 0, damage: 0, health: 0, eliminatedRound: 1 },
  ]);
  rounds.push(round(3, { bot: 7000, c: 13000 }));
  const final = evaluateGoal(damage, rounds);
  expect(final.complete).toBe(true);
  const totals = [
    item('c', 14700),
    item('d', 9000),
    item('late', 11000),
    item('a', 5600),
    item('bot', 12500),
  ];
  expect(
    rankForGoal(totals, final).map(({ rank, item }) => [rank, item.id, item.totalScore]),
  ).toEqual([
    [1, 'bot', 12500],
    [2, 'a', 5600],
    [3, 'c', 14700],
    [4, 'd', 9000],
    [5, 'late', 11000],
  ]);
});

test('same-round eliminations use frozen cumulative points and share places', () => {
  const rounds = [
    round(1, { a: 3000, b: 3000, c: 2900, d: 2700, e: 2000 }),
    round(2, { a: 4000, b: 3900, c: 1000, d: 1200, e: 1800 }),
  ];
  const before = evaluateGoal(damage, rounds);
  expect(before.complete).toBe(false);
  expect(before.damage?.slice(2).map(({ id, rank, score }) => [id, rank, score])).toEqual([
    ['c', 3, 3900],
    ['d', 3, 3900],
    ['e', 5, 3800],
  ]);
  rounds.push(round(3, { a: 0, b: 3000, e: 5000 }));
  const final = evaluateGoal(damage, rounds);
  expect(final.complete).toBe(true);
  expect(final.damage?.map(({ id, rank }) => [id, rank])).toEqual([
    ['b', 1],
    ['a', 2],
    ['c', 3],
    ['d', 3],
    ['e', 5],
  ]);
});

test('zero scores do not reduce health or force a winner; no solo HP victory', () => {
  const rounds = Array.from({ length: MAX_MATCH_ROUNDS + 1 }, (_, i) =>
    round(i + 1, { a: 0, b: 0 }),
  );
  expect(evaluateGoal(damage, rounds)).toEqual({
    complete: false,
    damage: [
      { id: 'a', rank: 1, health: 3000, damage: 0, score: 0 },
      { id: 'b', rank: 1, health: 3000, damage: 0, score: 0 },
    ],
  });
  expect(evaluateGoal(damage, [round(1, { a: 5000 })]).complete).toBe(false);
});

test('explicit forfeit before scoring cannot attack or come back', () => {
  const rounds = [
    round(1, { a: 1000, b: 1000, c: 1000 }),
    { ...round(2, { a: 5000, b: 1000, c: 1100 }), forfeitIds: ['a'] },
    round(3, { a: 5000, b: 0, c: 0 }),
  ];
  expect(evaluateGoal(damage, rounds)).toEqual({
    complete: false,
    damage: [
      { id: 'c', rank: 1, health: 3000, damage: 0, score: 2100 },
      { id: 'b', rank: 2, health: 2900, damage: 0, score: 2000 },
      {
        id: 'a',
        rank: 3,
        health: 0,
        damage: 0,
        score: 1000,
        eliminatedRound: 2,
        forfeitedRound: 2,
      },
    ],
  });
});

test('forfeits before and after the attack bracket same-round KOs without moving their places', () => {
  const first = round(1, { early: 4000, ko: 2000, late: 3000, winner: 4000 });
  const attack = {
    ...round(2, { early: 0, ko: 0, late: 1100, winner: 3000 }),
    forfeitIds: ['early'],
  };
  const published = evaluateGoal(damage, [first, attack]);
  expect(published.damage?.find(({ id }) => id === 'ko')?.rank).toBe(3);
  const final = evaluateGoal(damage, [first, { ...attack, postForfeitIds: ['late'] }]);
  expect(final.complete).toBe(true);
  expect(final.damage?.map(({ id, rank, score }) => [id, rank, score])).toEqual([
    ['winner', 1, 7000],
    ['late', 2, 4100],
    ['ko', 3, 2000],
    ['early', 4, 4000],
  ]);
});

test('leave during results preserves the attack and cannot undo a completed win', () => {
  const leave = { ...round(1, { a: 4000, b: 2000 }), postForfeitIds: ['a'] };
  expect(evaluateGoal(damage, [leave])).toEqual({
    complete: true,
    damage: [
      { id: 'b', rank: 1, health: 1000, damage: 2000, score: 2000 },
      {
        id: 'a',
        rank: 2,
        health: 0,
        damage: 0,
        score: 4000,
        eliminatedRound: 1,
        forfeitedRound: 1,
        forfeitedAfter: true,
      },
    ],
  });
  const knockout = round(1, { a: 5000, b: 2000 });
  expect(evaluateGoal(damage, [{ ...knockout, postForfeitIds: ['a'] }])).toEqual(
    evaluateGoal(damage, [knockout]),
  );
});

test('damage uses printed country and growth points, with a stable multiplier after R20', () => {
  const settings = {
    countryBonusEnabled: true,
    countryMultiplier: 1.3,
    countryScoreCap: 7000,
    roundGrowthEnabled: true,
    roundGrowthStartRound: 2,
    roundGrowthPercent: 5,
  };
  const best = roundScoreMaximum({ ...settings, roundNumber: 2 });
  expect(best).toBe(6825);
  const second = applyRoundGrowth(5000, 2, settings);
  const rounds = [round(1, { a: 0, b: 0 }), round(2, { a: best, b: second })];
  expect(evaluateGoal(damage, rounds).damage?.[1]?.damage).toBe(1575);
  expect(roundScoreMaximum({ ...settings, roundNumber: MAX_MATCH_ROUNDS + 10 })).toBe(
    roundScoreMaximum({ ...settings, roundNumber: MAX_MATCH_ROUNDS }),
  );
});
