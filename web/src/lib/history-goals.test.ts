import { expect, test } from 'bun:test';
import type { DamageStanding } from '../../../shared/match-goals';
import type { StatisticsMatch } from '../../../shared/statistics';
import { buildReplayStandings, orderReplayEntries } from './replay-standings';
import {
  archiveRoundNumbers,
  formatStatsMode,
  formatStatsPlace,
  formatStatsRounds,
} from './statistics';

function round(roundNumber: number, scores: Record<string, number>) {
  const entries = Object.entries(scores).map(([id, roundScore]) => ({
    id,
    roundScore,
    distanceKm: roundScore ? 1 : null,
  }));
  return { roundNumber, entries };
}

function seat(id: string, patch: Partial<DamageStanding> = {}): DamageStanding {
  return { id, rank: 1, health: 100, damage: 0, score: 0, ...patch };
}

const goal = { winCondition: 'damage', startingHealth: 100 } as const;

test('replay sorts by HP place, keeping shared KOs frozen despite later classic points', () => {
  const first = round(1, { a: 100, b: 90, c: 0, d: 0 });
  const next = round(2, { late: 400, c: 250, d: 0, a: 40, b: 60 });
  const players = ['a', 'b', 'c', 'd', 'late'];
  const replay = buildReplayStandings([next, first], players, goal);
  const standings = replay.get(2);
  expect(standings?.get('a')).toMatchObject({ rank: 2, rankChange: -1, damage: { health: 80 } });
  expect(standings?.get('b')).toMatchObject({ rank: 1, rankChange: 1, damage: { health: 90 } });
  expect(standings?.get('c')).toMatchObject({
    rank: 3,
    totalScore: 250,
    damage: { score: 0, eliminatedRound: 1, health: 0 },
  });
  expect(standings?.get('d')?.rank).toBe(3);
  expect(standings?.get('late')).toEqual({
    totalScore: 400,
    rank: null,
    rankChange: null,
    outOfContest: true,
  });
  expect(orderReplayEntries(next.entries, standings).map(({ id }) => id)).toEqual([
    'b',
    'a',
    'c',
    'd',
    'late',
  ]);
  expect(replay.get(1)?.get('a')?.damage?.health).toBe(100);
  expect(replay.get(1)?.get('late')).toBeUndefined();
});

test('later HP rounds never reread opening scores or mutate the opening standings', () => {
  const opening = round(1, { a: 20, b: 10 });
  let reads = 0;
  const first = {
    roundNumber: 1,
    get entries() {
      reads++;
      return opening.entries;
    },
  };
  const ids = ['a', 'b'];
  const initial = buildReplayStandings([first], ids, goal);
  const openingReads = reads;
  reads = 0;
  const later = Array.from({ length: 100 }, (_, i) => round(i + 2, { a: 9, b: 10 }));
  const replay = buildReplayStandings([first, ...later], ids, goal);
  expect(reads).toBe(openingReads);
  expect(replay.get(1)).toEqual(initial.get(1));
  expect(replay.get(101)?.get('a')?.damage).toMatchObject({ health: 0, eliminatedRound: 101 });
});

test('opening substitutes cannot attack; replay restores absences and both forfeit timings', () => {
  const damage = [
    seat('a'),
    seat('b'),
    seat('left', { forfeitedRound: 1, eliminatedRound: 1, health: 0 }),
    seat('before', { forfeitedRound: 2, eliminatedRound: 2, health: 0 }),
    seat('after', { forfeitedRound: 2, forfeitedAfter: true, eliminatedRound: 2, health: 0 }),
  ];
  const opening = round(1, { replacement: 900, before: 20, after: 20, a: 20, b: 20 });
  const second = round(2, { before: 800, after: 50, a: 15, b: 30 });
  const replay = buildReplayStandings(
    [opening, second],
    damage.map(({ id }) => id),
    {
      ...goal,
      damage,
    },
  );
  expect(replay.get(1)?.get('replacement')?.outOfContest).toBe(true);
  expect(replay.get(1)?.get('left')?.damage).toMatchObject({ health: 0, forfeitedRound: 1 });
  expect(replay.get(1)?.get('before')?.damage?.health).toBe(100);
  expect(replay.get(2)?.get('before')).toMatchObject({ totalScore: 820, damage: { score: 20 } });
  expect(replay.get(2)?.get('after')?.damage).toMatchObject({ score: 70, forfeitedAfter: true });
  expect(replay.get(2)?.get('a')?.damage).toMatchObject({ health: 65, damage: 35 });
  expect(replay.get(2)?.get('b')?.damage?.health).toBe(80);
});

test('a leave in the next loading phase does not overwrite a scored replay prefix', () => {
  const damage = [seat('a'), seat('b', { health: 0, forfeitedRound: 2, eliminatedRound: 2 })];
  const replay = buildReplayStandings([round(1, { a: 20, b: 40 })], ['a', 'b'], {
    ...goal,
    damage,
  });
  expect(replay.get(1)?.get('b')).toMatchObject({ rank: 1, damage: { health: 100 } });
});

test('partial HP archives keep known points without inferring an attack or later ranks', () => {
  const first = { ...round(1, { a: 50 }), missingScoreIds: ['b'] };
  const next = round(2, { a: 90, b: 40 });
  const replay = buildReplayStandings([first, next], ['a', 'b'], {
    ...goal,
    damage: [seat('a'), seat('b')],
  });
  expect(replay.get(2)?.get('a')).toEqual({ totalScore: 140, rank: null, rankChange: null });
  expect(replay.get(2)?.get('b')).toBeUndefined();
});

const match: StatisticsMatch = {
  id: 'match',
  endedAt: '2026-12-01T12:00:00Z',
  map: 'cities',
  region: 'world',
  moveEnabled: false,
  playedRounds: 3,
  plannedRounds: 5,
  rank: 1,
  score: 123,
  participants: [],
};

test('stats label goals and interruptions without treating an archive placeholder as a target', () => {
  const game = { ...match, ...goal, playedRounds: 5, damage: [seat('a'), seat('b')] };
  expect(formatStatsMode(game)).toContain('На выбывание · 100 HP');
  expect(formatStatsRounds(game)).toBe('5 раундов · Матч прерван');
  expect(formatStatsRounds({ ...game, completed: true })).toBe('5 раундов');
  expect(formatStatsPlace({ ...game, rank: 3 })).toBe('Вне зачёта');
  expect(formatStatsPlace({ ...game, viewer: { id: 'late', rank: 3 } }, 'viewer')).toBe(
    'Вне зачёта',
  );
  const scoreGame = { ...match, winCondition: 'score', scoreTarget: 300, completed: true } as const;
  expect(formatStatsMode(scoreGame)).toContain('До 300 очков');
  expect(formatStatsRounds(scoreGame)).toBe('3 раунда');
  expect(formatStatsRounds(match)).toBe('3 раунда из 5');
  expect(formatStatsPlace(match)).toBe('#1');
});

test('long dynamic replays use the actual archive while legacy lengths stay bounded', () => {
  const rounds = Array.from({ length: 22 }, (_, i) => round(i + 1, { a: 20, b: 20 }));
  const game = { rounds, playedRounds: 22 };
  expect(archiveRoundNumbers(game)).toEqual([]);
  expect(archiveRoundNumbers({ ...game, ...goal }).at(-1)).toBe(22);
  expect(archiveRoundNumbers({ ...game, winCondition: 'score' })).toHaveLength(22);
  expect(
    archiveRoundNumbers({ ...goal, rounds: [], playedRounds: Number.MAX_SAFE_INTEGER }),
  ).toEqual([]);
  expect(
    buildReplayStandings(rounds, ['a', 'b'], { winCondition: 'score' }).get(22)?.get('b'),
  ).toEqual({
    totalScore: 440,
    rank: 1,
    rankChange: 0,
  });
});
