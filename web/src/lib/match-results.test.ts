import { expect, test } from 'bun:test';
import { matchWinners } from './match-results';

const survivor = { id: 'survivor', rank: 1, totalScore: 50 };
const standings = [
  survivor,
  { id: 'eliminated', rank: 2, totalScore: 500 },
  { id: 'late', rank: 3, totalScore: 1000 },
];
const damage = [
  { id: 'survivor', rank: 1, health: 20, damage: 0, score: 50 },
  { id: 'eliminated', rank: 2, health: 0, damage: 20, score: 30, eliminatedRound: 2 },
];

test('the sole survivor wins, not a higher classic score or a practice entrant', () => {
  const final = {
    winCondition: 'damage' as const,
    completed: true,
    playedRounds: 2,
    damage,
    standings,
  };
  expect(matchWinners(final)).toEqual([survivor]);
  expect(matchWinners({ ...final, completed: false })).toEqual([]);
  expect(matchWinners({ ...final, damage: undefined })).toEqual([]);
  expect(matchWinners({ ...final, damage: damage.map((row) => ({ ...row, health: 10 })) })).toEqual(
    [],
  );
});

test('only a completed points race celebrates a leader; legacy shared wins still work', () => {
  const final = {
    playedRounds: 3,
    standings: [
      { id: 'a', rank: 1 },
      { id: 'b', rank: 1 },
    ],
  };
  expect(matchWinners(final)).toEqual(final.standings);
  expect(matchWinners({ ...final, playedRounds: 0 })).toEqual([]);
  expect(matchWinners({ ...final, winCondition: 'score' })).toEqual([]);
  expect(matchWinners({ ...final, winCondition: 'score', completed: false })).toEqual([]);
  expect(matchWinners({ ...final, winCondition: 'score', completed: true })).toEqual([]);
  const sole = final.standings.slice(0, 1);
  expect(
    matchWinners({ ...final, standings: sole, winCondition: 'score', completed: true }),
  ).toEqual(sole);
});

test('exhaustion leaves the fixed-round leader in the standings without a win', () => {
  const final = { playedRounds: 1, standings, stopReason: 'Панорамы закончились' };
  expect(matchWinners(final)).toEqual([]);
});
