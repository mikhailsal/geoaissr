import { expect, test } from 'bun:test';
import {
  COUNTRY_SCORE_CAP_MAX,
  matchRecordSchema,
  type SettingsFile,
} from '../../shared/storage-schemas.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord } from './results.ts';
import type { RoomState } from './types.ts';
import { projectView } from './view.ts';

function start(overrides: Partial<SettingsFile> = {}, ids = ['h', 'g']) {
  const settings = makeSettings({
    winCondition: 'score',
    countryBonusEnabled: true,
    countryMultiplier: 100_000_000_000,
    countryScoreCap: COUNTRY_SCORE_CAP_MAX,
    roundGrowthEnabled: false,
    pauseEveryRounds: 1,
    ...overrides,
  });
  let state = makeRoom({ settings });
  for (const playerId of ids) {
    state = reduce(
      state,
      {
        type: 'player_join',
        playerId,
        secret: `secret-${playerId}`,
        name: playerId,
        color: playerId === 'h' ? 'p-1' : playerId === 'g' ? 'p-2' : 'p-3',
        isHost: playerId === 'h',
      },
      10,
    ).state;
  }
  return reduce(state, { type: 'start_match', playerId: 'h', legacyLobby: true }, 100).state;
}

function play(state: RoomState, exact = state.playerOrder) {
  expect(state.phase).toBe('ROUND_LOADING');
  const { matchId, gen, roundNumber } = state;
  const target = makeTarget(1);
  state = reduce(state, { type: 'round_prepared', matchId, gen, roundNumber, target }, 200).state;
  for (const playerId of state.playerOrder) {
    state = reduce(state, { type: 'pano_loaded', playerId, roundNumber }, 300).state;
  }
  state = reduce(state, { type: 'countdown_done', matchId, gen }, 10_000).state;
  for (const playerId of state.playerOrder) {
    state = reduce(
      state,
      {
        type: 'submit_guess',
        playerId,
        roundNumber,
        lat: exact.includes(playerId) ? target.lat : -target.lat,
        lng: exact.includes(playerId) ? target.lng : target.lng - 180,
      },
      11_000,
    ).state;
  }
  expect(state.phase).toBe('ROUND_RESULTS');
  return state;
}

function advance(state: RoomState) {
  const { matchId, gen, roundNumber } = state;
  return reduce(
    state,
    state.results?.autoAdvance
      ? { type: 'deadline_tick', matchId, gen, kind: 'results' }
      : { type: 'next_round', playerId: 'h', roundNumber, force: true },
    20_000,
  ).state;
}

function tiedRounds(state: RoomState, count: number) {
  for (let i = 1; i < count; i++) state = advance(play(state));
  return play(state);
}

test('twenty maximum ties stop before a 21st unsafe score, preserving the exact archive', () => {
  const state = tiedRounds(start(), 20);
  const view = projectView(state, 'g');
  expect(view.goalReached).toBe(false);
  expect(view.settingsNotice).toContain('без победителя');
  const final = advance(state);
  expect(final.phase).toBe('FINAL');
  const archive = matchRecordSchema.parse(buildMatchRecord(final, 21_000));
  expect(archive).toMatchObject({ completed: false, playedRounds: 20 });
  const total = 20 * COUNTRY_SCORE_CAP_MAX;
  expect(archive.participants.map((p) => p.totalScore)).toEqual([total, total]);
});

test('the actual winner takes priority on the last safe score', () => {
  const state = play(advance(tiedRounds(start(), 19)), ['h']);
  const view = projectView(state, 'g');
  expect(view.goalReached).toBe(true);
  expect(view.settingsNotice).toBeUndefined();
  expect(buildMatchRecord(advance(state), 21_000).completed).toBe(true);
});

test('ordinary tied matches can continue beyond twenty rounds even with a large unused cap', () => {
  const state = tiedRounds(start({ countryMultiplier: 1.3 }), 31);
  expect(projectView(state, 'h').settingsNotice).toBeUndefined();
  expect(advance(state)).toMatchObject({ phase: 'ROUND_LOADING', roundNumber: 32 });
});

test('automatic damage uses the grown next-round maximum and actual totals, not a round cutoff', () => {
  // Rounds 1–16 sum to 8 billion × 65535, then rounds 17–34 add 18 capped scores.
  const state = tiedRounds(
    start({
      winCondition: 'damage',
      pauseEveryRounds: 0,
      countryScoreCap: 8_000_000_000,
      roundGrowthEnabled: true,
      roundGrowthPercent: 100,
      roundGrowthStartRound: 2,
    }),
    34,
  );
  expect(state.results?.autoAdvance).toBe(true);
  expect(projectView(state, 'h').settingsNotice).toContain('без победителя');
  const final = advance(state);
  expect(final.phase).toBe('FINAL');
  expect(buildMatchRecord(final, 21_000)).toMatchObject({ completed: false, playedRounds: 34 });
});

test('post-KO practice scores can stop a match even when both survivors have ample headroom', () => {
  const game = start({ winCondition: 'damage' }, ['h', 'g', 'p']);
  let state = play(game, ['h', 'g']);
  for (let i = 0; i < 20; i++) state = play(advance(state), ['p']);
  expect(projectView(state, 'p').settingsNotice).toContain('без победителя');
  const final = advance(state);
  expect(final.phase).toBe('FINAL');
  const archive = buildMatchRecord(final, 21_000);
  expect(archive.completed).toBe(false);
  expect(archive.damage?.find((p) => p.id === 'p')).toMatchObject({ eliminatedRound: 1, score: 0 });
  expect(archive.participants.find((p) => p.id === 'p')?.totalScore).toBe(
    20 * COUNTRY_SCORE_CAP_MAX,
  );
});
