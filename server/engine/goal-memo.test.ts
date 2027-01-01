import { expect, test } from 'bun:test';
import { COUNTRY_SCORE_CAP_MAX } from '../../shared/storage-schemas.ts';
import { matchProgress, scoreLimitNotice } from './goals.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import type { RoundArchiveRecord } from './types.ts';
import { projectView } from './view.ts';

function scored(roundNumber: number, roundScore: number, id = 'h') {
  let reads = 0;
  const entries: RoundArchiveRecord['entriesByParticipant'] = {
    [id]: {
      id,
      name: id,
      color: 'p-1',
      isAi: false,
      rank: 1,
      wins6h: 0,
      lat: null,
      lng: null,
      distanceKm: null,
      thumbs: [],
      get roundScore() {
        reads++;
        return roundScore;
      },
      totalScore: roundScore,
    },
  };
  const round: RoundArchiveRecord = {
    roundNumber,
    target: makeTarget(roundNumber),
    humanWaitMs: null,
    botTelemetry: [],
    humansMeanScore: 0,
    aiMeanScore: 0,
    entriesByParticipant: entries,
  };
  return { round, reads: () => reads };
}

test('viewer projections and unrelated live broadcasts reuse the same damage replay', () => {
  const history = scored(1, 50);
  const room = makeRoom({
    phase: 'ROUND_ACTIVE',
    roundNumber: 2,
    settings: makeSettings({ winCondition: 'damage', startingHealth: 100 }),
    damageIds: ['h', 'g'],
    playedRounds: [history.round],
  });
  const first = projectView(room, 'h');
  expect(first.damage?.find((p) => p.id === 'g')?.health).toBe(50);
  const reads = history.reads();
  expect(reads).toBeGreaterThan(0);
  expect(projectView(room, 'g').damage).toEqual(first.damage);
  const update = { ...room, players: { ...room.players }, settings: { ...room.settings } };
  expect(projectView(update, 'viewer').damage).toEqual(first.damage);
  expect(history.reads()).toBe(reads);

  room.damageForfeits = { g: { roundNumber: 2 } };
  expect(matchProgress(room).complete).toBe(true);
  expect(matchProgress({ ...room, roundNumber: 1 }).complete).toBe(false);
  expect(matchProgress(room).complete).toBe(true);
  room.damageIds = ['h', 'new'];
  expect(matchProgress(room).damage?.[1]).toMatchObject({ id: 'new', health: 50 });
  room.settings.startingHealth = 150;
  expect(matchProgress(room).damage?.[1]?.health).toBe(100);
  room.playedRounds = [scored(1, 50, 'new').round];
  expect(matchProgress(room).damage?.[0]?.id).toBe('new');
});

test('score progress observes target changes and appended scores even in mutable fixtures', () => {
  const first = scored(1, 100);
  const room = makeRoom({
    settings: makeSettings({ winCondition: 'score', scoreTarget: 100 }),
    roundNumber: 2,
    playedRounds: [first.round],
  });
  expect(matchProgress(room).complete).toBe(true);
  const reads = first.reads();
  expect(matchProgress({ ...room }).complete).toBe(true);
  expect(first.reads()).toBe(reads);
  room.settings.scoreTarget = 200;
  expect(matchProgress(room).complete).toBe(false);
  room.playedRounds.push(scored(2, 100).round);
  expect(matchProgress(room).complete).toBe(true);
});

test('both safe and unsafe score scans are shared, but new scores and team totals take effect', () => {
  const first = scored(1, COUNTRY_SCORE_CAP_MAX);
  const room = makeRoom({
    phase: 'ROUND_RESULTS',
    roundNumber: 20,
    settings: makeSettings({
      winCondition: 'score',
      countryBonusEnabled: true,
      countryMultiplier: 100_000_000_000,
      countryScoreCap: COUNTRY_SCORE_CAP_MAX,
      roundGrowthEnabled: false,
    }),
    playedRounds: [
      first.round,
      ...Array.from({ length: 19 }, (_, i) => scored(i + 2, COUNTRY_SCORE_CAP_MAX).round),
    ],
  });
  const progress = { complete: false };
  expect(scoreLimitNotice(room, progress)).toContain('without a winner');
  expect(scoreLimitNotice({ ...room }, progress)).toContain('without a winner');
  expect(first.reads()).toBe(1);
  expect(scoreLimitNotice(room, { complete: true })).toBeUndefined();
  room.playedRounds = [...room.playedRounds.slice(0, 19), scored(20, 1000).round];
  expect(scoreLimitNotice(room, progress)).toContain('without a winner');
  room.settings.countryScoreCap = COUNTRY_SCORE_CAP_MAX - 1000;
  expect(scoreLimitNotice(room, progress)).toBeUndefined();
  expect(scoreLimitNotice({ ...room }, progress)).toBeUndefined();
  expect(first.reads()).toBe(3);
  room.humanVsAiTotal.ai = 20 * COUNTRY_SCORE_CAP_MAX;
  expect(scoreLimitNotice(room, progress)).toContain('without a winner');
});
