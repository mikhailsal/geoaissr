import { expect, test } from 'bun:test';
import { matchRecordSchema } from '../../shared/storage-schemas.ts';
import { makeSettings, makeTarget, startActiveBotRound } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord } from './results.ts';
import type { RoomState } from './types.ts';
import { projectView } from './view.ts';

// Equidistant pins south (Montana) and north (Canada) have identical base scores.
const target = { lat: 48, lng: -110, countryId: 'USA', countryName: 'United States of America' };
const rounds = [
  { hit: 46.5865, miss: 49.4135, base: 4500, grownBase: 4500, bonus: 0 },
  // 4499 → 4500 before growth; after 5% growth the difference is 4725 − 4723.
  { hit: 46.5835, miss: 49.4165, base: 4499, grownBase: 4723, bonus: 2 },
  { hit: 46.5895, miss: 49.4105, base: 4501, grownBase: 4962, bonus: 0 },
];

function nextActiveRound(state: RoomState, at: number) {
  const { matchId, gen } = state;
  const roundNumber = state.roundNumber + 1;
  const loading = reduce(state, { type: 'deadline_tick', matchId, gen, kind: 'results' }, at).state;
  const prepared = reduce(
    loading,
    {
      type: 'round_prepared',
      matchId,
      gen: loading.gen,
      roundNumber,
      target: { ...makeTarget(roundNumber), ...target },
    },
    at + 100,
  ).state;
  const ready = reduce(
    prepared,
    { type: 'pano_loaded', playerId: 'h', roundNumber },
    at + 200,
  ).state;
  return reduce(ready, { type: 'countdown_done', matchId, gen: ready.gen }, at + 9000).state;
}

function swapPins(state: RoomState, botId: string, humanLat: number, botLat: number, at: number) {
  const { matchId, gen, roundNumber } = state;
  const bot = { matchId, gen, roundNumber, botId };
  const human = { playerId: 'h', roundNumber };
  const humanPin = { lat: humanLat, lng: target.lng };
  const botPin = { lat: botLat, lng: target.lng };
  // Both start on the opposite side of the border. Only the last pin should count.
  const pinned = reduce(state, { type: 'set_pin', ...human, ...botPin }, at).state;
  const draft = reduce(
    pinned,
    {
      type: 'bot_guess_recorded',
      ...bot,
      guess: { ...humanPin, explanation: 'Граница' },
      finalized: false,
    },
    at + 100,
  ).state;
  const guessed = reduce(
    draft,
    { type: 'bot_guess_recorded', ...bot, guess: { ...botPin, explanation: 'Равнина' } },
    at + 200,
  ).state;
  const done = reduce(
    guessed,
    { type: 'bot_finished', ...bot, aborted: false, reason: 'done' },
    at + 300,
  ).state;
  return reduce(done, { type: 'submit_guess', ...human, ...humanPin }, at + 400).state;
}

test.each([{ hitBy: 'human' }, { hitBy: 'bot' }])(
  'a $hitBy hit and an equally distant miss keep their verdicts in live, block, final and saved results',
  ({ hitBy }) => {
    const settings = makeSettings({
      rounds: rounds.length,
      pauseEveryRounds: rounds.length,
      countryBonusEnabled: true,
      countryMultiplier: 1.2,
      countryScoreCap: 4500,
      roundGrowthEnabled: true,
      roundGrowthPercent: 5,
      roundGrowthStartRound: 2,
    });
    let state = startActiveBotRound(settings, { ...makeTarget(), ...target });
    const botId = state.settings.bots[0]?.id ?? '';
    const humanHits = hitBy === 'human';
    const live = rounds.map(({ hit, miss }, i) => {
      const at = i * 20_000;
      if (i > 0) state = nextActiveRound(state, at);
      state = swapPins(state, botId, humanHits ? hit : miss, humanHits ? miss : hit, at + 11_000);
      return projectView(state, 'h').results;
    });
    const block = live.at(-1)?.block;
    const finished = reduce(
      state,
      { type: 'next_round', playerId: 'h', roundNumber: rounds.length },
      60_000,
    ).state;
    const final = projectView(finished, 'h').final;
    const saved = matchRecordSchema.parse(buildMatchRecord(finished, 60_000));

    for (const id of ['h', botId]) {
      const correctCountry = id === 'h' ? humanHits : !humanHits;
      const total = correctCountry ? 14_187 : 14_185;
      expect(block?.standings?.find((p) => p.id === id)?.blockScore).toBe(total);
      expect(final?.standings.find((p) => p.id === id)?.totalScore).toBe(total);
      expect(saved.participants.find((p) => p.id === id)?.totalScore).toBe(total);
      for (const [i, row] of rounds.entries()) {
        const bonus = correctCountry ? row.bonus : 0;
        const expected = {
          correctCountry,
          lat: correctCountry ? row.hit : row.miss,
          roundScore: row.grownBase + bonus,
        };
        for (const entries of [
          live[i]?.entries,
          block?.rounds[i]?.entries,
          final?.rounds[i]?.entries,
        ]) {
          const entry = entries?.find((e) => e.id === id);
          expect(entry).toMatchObject(expected);
          expect(entry?.countryBonusPoints).toBe(bonus > 0 ? bonus : undefined);
        }
        const answer = saved.rounds[i]?.answers?.find((e) => e.id === id);
        expect(answer).toMatchObject({ ...expected, countryBonusPoints: bonus });
        const beforeGrowth = bonus > 0 ? 4500 : row.base;
        const growth = expected.roundScore - beforeGrowth;
        expect(live[i]?.entries.find((e) => e.id === id)?.growthPoints ?? 0).toBe(growth);
        expect(answer?.growthPoints ?? 0).toBe(growth);
      }
    }
  },
);
