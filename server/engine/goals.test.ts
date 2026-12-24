import { expect, test } from 'bun:test';
import type { RoundResultEntryView } from '../../shared/protocol.ts';
import { forfeitDamage, isLastRound, matchProgress } from './goals.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import type { FinalMatchState, RoomState, RoundArchiveRecord } from './types.ts';

function archive(roundNumber: number, scores: Record<string, number>): RoundArchiveRecord {
  const entriesByParticipant: Record<string, RoundResultEntryView> = {};
  for (const [id, roundScore] of Object.entries(scores)) {
    entriesByParticipant[id] = {
      id,
      roundScore,
      name: id,
      color: 'p-1',
      isAi: id === 'bot',
      wins6h: 0,
      rank: 1,
      lat: null,
      lng: null,
      distanceKm: null,
      totalScore: roundScore,
      thumbs: [],
    };
  }
  return {
    roundNumber,
    target: makeTarget(roundNumber),
    entriesByParticipant,
    humanWaitMs: null,
    humansMeanScore: 0,
    aiMeanScore: 0,
    botTelemetry: [],
  };
}

function damageRoom(): RoomState {
  return makeRoom({
    settings: makeSettings({ winCondition: 'damage', startingHealth: 100, rounds: 1 }),
    phase: 'ROUND_LOADING',
    roundNumber: 1,
    damageIds: ['host', 'guest', 'bot'],
  });
}

test('launch seats have full HP before scoring and keep their places through a loading substitution', () => {
  const room = damageRoom();
  expect(matchProgress(room).damage?.map(({ id, health }) => [id, health])).toEqual([
    ['host', 100],
    ['guest', 100],
    ['bot', 100],
  ]);
  expect(room.playedRounds).toHaveLength(0);
  room.playedRounds = [archive(1, { host: 60, bot: 50, late: 5000 })];
  expect(matchProgress(room).damage?.map(({ id, health }) => [id, health])).toEqual([
    ['host', 100],
    ['bot', 90],
    ['guest', 40],
  ]);
  expect(isLastRound(room)).toBe(false);
});

test('a pre-score leave immediately knocks out the seat without an attack or future HP recovery', () => {
  const room = damageRoom();
  forfeitDamage(room, 'late');
  expect(room.damageForfeits).toBeUndefined();
  forfeitDamage(room, 'guest');
  expect(matchProgress(room).damage?.find(({ id }) => id === 'guest')).toMatchObject({
    health: 0,
    forfeitedRound: 1,
  });
  room.playedRounds = [archive(1, { host: 40, guest: 5000, bot: 60 })];
  room.roundNumber = 2;
  room.phase = 'ROUND_ACTIVE';
  forfeitDamage(room, 'guest');
  expect(matchProgress(room).damage?.find(({ id }) => id === 'host')?.health).toBe(80);
  expect(room.damageForfeits?.guest?.roundNumber).toBe(1);
  const pending = { ...room };
  forfeitDamage(pending, 'host');
  expect(isLastRound(pending)).toBe(true);
  expect(pending.playedRounds).toHaveLength(1);
  expect(isLastRound(room)).toBe(false);
  expect(isLastRound({ ...pending, roundNumber: 1 })).toBe(false);
});

test('a results leave preserves the attack in the retained final and cannot disqualify the winner', () => {
  const room = damageRoom();
  room.phase = 'ROUND_RESULTS';
  room.playedRounds = [archive(1, { guest: 140, host: 100, bot: 0 })];
  forfeitDamage(room, 'bot');
  expect(room.damageForfeits).toBeUndefined();
  forfeitDamage(room, 'guest');
  forfeitDamage(room, 'host');
  const {
    gen,
    settings,
    players,
    playerOrder,
    roundNumber,
    playedRounds,
    humanVsAiTotal,
    damageIds,
    damageForfeits,
  } = room;
  const previousFinal: FinalMatchState = {
    gen,
    settings,
    players,
    playerOrder,
    roundNumber,
    playedRounds,
    humanVsAiTotal,
    damageIds,
    damageForfeits,
  };
  expect(isLastRound(previousFinal)).toBe(true);
  const { damage } = matchProgress(previousFinal);
  expect(damage?.[0]).toMatchObject({ id: 'host', health: 60, damage: 40 });
  expect(damage?.find(({ id }) => id === 'guest')).toMatchObject({
    score: 140,
    health: 0,
    forfeitedRound: 1,
    forfeitedAfter: true,
  });
});

test('fixed and score completion use only scored rounds, not the current round or a dormant cap', () => {
  const room = makeRoom({ roundNumber: 2, playedRounds: [archive(1, { a: 100, b: 100 })] });
  expect(isLastRound(room)).toBe(false);
  room.playedRounds.push(archive(2, { a: 20, b: 20 }));
  expect(isLastRound(room)).toBe(true);
  room.settings = makeSettings({ winCondition: 'score', scoreTarget: 100 });
  expect(isLastRound(room)).toBe(false);
  room.roundNumber = 3;
  room.playedRounds.push(archive(3, { a: 0, b: 5 }));
  expect(matchProgress(room)).toEqual({ complete: true });
});
