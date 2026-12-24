import { expect, test } from 'bun:test';
import type { GhostAttempt } from './ghost-pool.ts';
import { computeFinalRankings } from './match-rankings.ts';
import { matchProgress } from './goals.ts';
import { reduce } from './reduce.ts';
import { makeSettings, makeTarget, startActiveBotRound } from './reduce-test-fixtures.ts';
import { buildMatchRecord, finishActiveRoundToResults } from './results.ts';
import type { RoomState } from './types.ts';
import { projectView } from './view.ts';
import { matchRecordSchema } from '../../shared/storage-schemas.ts';

const target = {
  ...makeTarget(),
  lat: 55.553,
  lng: 11.176,
  countryId: 'DNK',
  countryNameRu: 'Дания',
};
const hit = { lat: 55.803, lng: 11.839 };
const miss = { lat: -43.12345, lng: 106.54321 };
const opening = { heading: 0, pitch: 0, horizontalFov: 180 };

function active(): RoomState {
  const state = startActiveBotRound(
    makeSettings({
      pauseEveryRounds: 2,
      rounds: 4,
      pushEnabled: true,
      countryBonusEnabled: true,
      countryMultiplier: 1.2,
      countryScoreCap: 5000,
      roundGrowthEnabled: true,
      roundGrowthPercent: 10,
      roundGrowthStartRound: 2,
    }),
    target,
  );
  const human = state.players.h;
  const round = state.loadingOrActive;
  if (!human || !round) throw new Error('Expected an active human and AI');
  const camera = { mode: 'moving' } as const;
  const attempt: GhostAttempt = { pin: hit, camera, outcome: 'confirmed', elapsedMs: 24999 };
  const bySeat = new Map<string, GhostAttempt>([
    ['fast', attempt],
    ['late', { ...attempt, pin: miss, elapsedMs: 25000 }],
  ]);
  return {
    ...state,
    ghostMode: true,
    players: { h: { ...human, profileId: 'current-human' } },
    ghosts: [
      { id: 'fast', color: 'p-3', name: 'Хост', isGhost: true },
      { id: 'late', color: 'p-4', name: 'Маша', isGhost: true },
    ],
    ghostDraw: {
      candidate: { ...target, opening, key: 'secret-view', previousByProfile: {} },
      bySeat,
    },
    loadingOrActive: {
      ...round,
      roundDeadlineAt: 35000,
      endsAt: 35000,
      humanGuesses: {
        h: {
          pin: null,
          confirmed: false,
          confirmedAt: null,
          exposure: { profileId: 'current-human', exposedAtMs: 10000 },
        },
      },
    },
    damageIds: ['h', ...Object.keys(round.bots), 'fast', 'late'],
  };
}

function scored(state: RoomState) {
  return finishActiveRoundToResults(state, 35000, 'timeout').state;
}

function next(template: RoomState, previous: RoomState): RoomState {
  const roundNumber = previous.roundNumber + 1;
  if (!template.loadingOrActive) throw new Error('Missing active template');
  return {
    ...template,
    roundNumber,
    playedRounds: previous.playedRounds,
    loadingOrActive: { ...template.loadingOrActive, roundNumber },
  };
}

test('ghost pins earn current country and growth bonuses without contributing to live means', () => {
  const state = active();
  const first = scored(state);
  const second = scored(next(state, first));
  const fast = second.results?.entries.find((entry) => entry.id === 'fast');
  expect(fast).toMatchObject({
    isGhost: true,
    rank: 1,
    ...hit,
    roundScore: 5500,
    growthPoints: 500,
    totalScore: 10500,
    correctCountry: true,
    ghost: { status: 'hit', elapsedMs: 24999, camera: { mode: 'moving' } },
  });
  expect(fast?.distanceKm).toBeGreaterThan(0);
  expect(fast?.countryBonusPoints).toBeGreaterThan(0);
  expect(second.results?.humanVsAi).toMatchObject({
    visible: true,
    humansRound: 0,
    humansTotal: 0,
  });
  const view = projectView(second, 'h');
  expect(view.results?.matchStandings?.[0]).toMatchObject({
    id: 'fast',
    isGhost: true,
    totalScore: 10500,
  });
  expect(view.results?.block?.standings?.find((row) => row.id === 'fast')).toMatchObject({
    isGhost: true,
    blockRank: 1,
    previousRank: undefined,
  });
  expect(view.results?.block?.rounds[0]?.entries.find((row) => row.id === 'late')).toMatchObject({
    isGhost: true,
    lat: null,
    lng: null,
    distanceKm: null,
    roundScore: 0,
    ghost: { status: 'miss' },
  });
  expect(JSON.stringify(view)).not.toContain(String(miss.lat));
  const record = matchRecordSchema.parse(buildMatchRecord(second, 40000));
  expect(record.ghostMode).toBe(true);
  expect(record.participants.filter((row) => row.profileId)).toHaveLength(1);
  expect(record.rounds[0]?.privateOpening?.attempts.map((a) => a.id)).toEqual(['h']);
  const answer = record.rounds[0]?.answers?.find((row) => row.id === 'late');
  expect(answer?.ghost).toEqual({ status: 'miss' });
  expect(answer?.previous).toBeUndefined();
  expect(answer?.correctCountry).toBeUndefined();
  expect(JSON.stringify(record)).not.toContain(String(miss.lng));
});

test('hidden results, reconnect and the following active round suppress ghost ranks, HP and pins until final', () => {
  const state = active();
  state.settings = { ...state.settings, winCondition: 'damage', startingHealth: 50000 };
  expect(computeFinalRankings(state).filter((row) => row.item.isGhost)).toHaveLength(2);
  const first = scored(state);
  expect(matchProgress(first).damage?.find((row) => row.id === 'late')?.damage).toBeGreaterThan(0);
  const following = next(state, first);
  const loading: RoomState = { ...following, phase: 'ROUND_LOADING' };
  for (const stage of [state, first, loading, following]) {
    for (const viewer of ['h', 'reconnect']) {
      const view = projectView(stage, viewer, 18000);
      if (stage !== state) {
        expect(view.damage).toBeUndefined();
        expect(view.goalReached).toBeUndefined();
      }
      expect(view.results?.matchStandings).toBeUndefined();
      expect(view.results?.block).toBeUndefined();
      const text = JSON.stringify(view);
      for (const value of ['secret-view', '24999', String(hit.lat), String(miss.lat), '"ghost":'])
        expect(text).not.toContain(value);
    }
  }
  const preview = projectView(first, 'h');
  expect(preview.results?.entries.map((entry) => entry.rank)).toEqual([1, 2]);
  expect(preview.results?.entries.some((entry) => entry.isGhost)).toBe(false);
  const ended = reduce(first, { type: 'end_match', playerId: 'h' }, 41000).state;
  const final = projectView(ended, 'h').final;
  expect(final?.rounds[0]?.entries.find((entry) => entry.id === 'fast')).toMatchObject({
    isGhost: true,
    ...hit,
  });
  expect(final?.standings.find((entry) => entry.id === 'late')?.isGhost).toBe(true);
});

test('ghost score completes a score goal but cannot prevent a human inactivity pause', () => {
  const state = active();
  state.settings = {
    ...state.settings,
    winCondition: 'score',
    scoreTarget: 50000,
    pauseEveryRounds: 0,
  };
  const first = scored(state);
  expect(
    matchProgress({ ...first, settings: { ...first.settings, scoreTarget: 5000 } }).complete,
  ).toBe(true);
  const second = scored(next(state, first));
  const third = scored(next(state, second));
  expect(third.results?.pausedForInactivity).toBe(true);
});
