import { expect, test } from 'bun:test';
import type { SettingsFile } from '../../shared/storage-schemas.ts';
import { makeSettings, makeTarget, startActiveBotRound } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import type { RoomState } from './types.ts';
import { projectView } from './view.ts';

function deadline(state: RoomState, kind: 'round' | 'results') {
  const { matchId, gen } = state;
  return reduce(
    state,
    { type: 'deadline_tick', matchId, gen, kind },
    kind === 'round' ? 110_000 : 115_000,
  );
}

function activate(loading: RoomState) {
  expect(loading.phase).toBe('ROUND_LOADING');
  const { matchId, gen, roundNumber } = loading;
  const target = makeTarget(roundNumber);
  const prepared = reduce(
    loading,
    { type: 'round_prepared', matchId, gen, roundNumber, target },
    1000,
  ).state;
  const ready = reduce(prepared, { type: 'pano_loaded', playerId: 'h', roundNumber }, 1200).state;
  return reduce(ready, { type: 'countdown_done', matchId, gen }, 10_000).state;
}

function continueAsHost(state: RoomState) {
  const next = reduce(
    state,
    { type: 'next_round', playerId: 'h', roundNumber: state.roundNumber },
    116_000,
  );
  expect(next.ack).toBe('ok');
  return next.state;
}

function thirdRound(settings: Partial<SettingsFile>) {
  const config = makeSettings({
    rounds: 5,
    pauseEveryRounds: 0,
    roundGrowthEnabled: false,
    ...settings,
  });
  let active = startActiveBotRound(config);
  for (let i = 0; i < 2; i++) {
    const results = deadline(active, 'round').state;
    expect(results.results?.pausedForInactivity).toBeUndefined();
    active = activate(
      config.pauseEveryRounds === 1 ? continueAsHost(results) : deadline(results, 'results').state,
    );
  }
  expect(active.roundNumber).toBe(3);
  return active;
}

function withBotPin(state: RoomState) {
  const { matchId, gen, roundNumber } = state;
  const botId = state.settings.bots[0]?.id ?? '';
  const { lat, lng } = makeTarget(roundNumber);
  const guess = { lat, lng, explanation: 'Birches' };
  return reduce(
    state,
    { type: 'bot_guess_recorded', matchId, gen, roundNumber, botId, guess },
    15_000,
  ).state;
}

for (const winCondition of ['score', 'damage'] as const) {
  test(`${winCondition}: bot pins do not prevent an idle pause and the host can resume`, () => {
    const third = thirdRound({ winCondition, startingHealth: 10_000, scoreTarget: 25_000 });
    const { state, effects } = deadline(withBotPin(third), 'round');
    expect(state.phase).toBe('ROUND_RESULTS');
    expect(state.results?.entries.find((entry) => entry.isAi)?.roundScore).toBe(5000);
    expect(projectView(state, 'h')).toMatchObject({
      goalReached: false,
      results: { autoAdvance: false, pausedForInactivity: true },
    });
    expect(effects.some((effect) => effect.type === 'schedule_results_advance')).toBe(false);
    expect(deadline(state, 'results').state.phase).toBe('ROUND_RESULTS');
    const next = activate(continueAsHost(state));
    expect(next.roundNumber).toBe(4);
    const pin = { type: 'set_pin', playerId: 'h', roundNumber: 4, lat: -55, lng: -142 } as const;
    const played = deadline(reduce(next, pin, 15_000).state, 'round').state;
    expect(played.results?.entries.find((entry) => !entry.isAi)).toMatchObject({
      lat: -55,
      roundScore: 0,
    });
    expect(played.results?.autoAdvance).toBe(true);
    const fifth = activate(deadline(played, 'results').state);
    expect(deadline(fifth, 'round').state.results?.autoAdvance).toBe(true);
  });

  test(`${winCondition}: a bot win on the third idle round still advances to final`, () => {
    const third = thirdRound({ winCondition, startingHealth: 1, scoreTarget: 1 });
    const results = deadline(withBotPin(third), 'round').state;
    expect(results.results?.autoAdvance).toBe(true);
    expect(results.results?.pausedForInactivity).toBeUndefined();
    expect(deadline(results, 'results').state.phase).toBe('FINAL');
  });
}

test('idle rounds do not change fixed, manual or block pacing', () => {
  const fixed = thirdRound({ winCondition: 'rounds' });
  const manual = thirdRound({ winCondition: 'score', pauseEveryRounds: 1 });
  const block = thirdRound({ winCondition: 'damage', pauseEveryRounds: 4 });
  for (const state of [fixed, manual, block]) {
    const { results } = deadline(state, 'round').state;
    expect(results?.autoAdvance).toBe(state !== manual);
    expect(results?.pausedForInactivity).toBeUndefined();
  }
});

test('a host ending the third idle round at the deadline still goes directly to final', () => {
  const third = thirdRound({ winCondition: 'score' });
  const ending = reduce(third, { type: 'end_match', playerId: 'h' }, 100_000).state;
  expect(ending.loadingOrActive?.endMatchAfterScoring).toBe(true);
  const { state, effects } = deadline(ending, 'round');
  expect(state.phase).toBe('FINAL');
  expect(state.playedRounds).toHaveLength(3);
  expect(effects.some((effect) => effect.type === 'schedule_results_advance')).toBe(false);
});
