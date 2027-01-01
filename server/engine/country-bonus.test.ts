import { expect, test } from 'bun:test';
import { getRegionDiagonalKm } from '../../shared/regions.ts';
import { calculateRoundScore, haversineDistanceKm } from '../../shared/score.ts';
import { matchRecordSchema } from '../../shared/storage-schemas.ts';
import { reduce } from './reduce.ts';
import { makeSettings, makeTarget, startActiveBotRound } from './reduce-test-fixtures.ts';
import { buildMatchRecord } from './results.ts';

test.each([
  { cap: 5000, earnsBonus: true },
  { cap: 4500, earnsBonus: false },
])('an Isefjord pin counts for Denmark with country cap $cap', ({ cap, earnsBonus }) => {
  const target = {
    ...makeTarget(1),
    lat: 55.553,
    lng: 11.176,
    countryId: 'DNK',
    countryName: 'Denmark',
  };
  const pin = { lat: 55.803, lng: 11.839 };
  const base = calculateRoundScore(haversineDistanceKm(pin, target), getRegionDiagonalKm('world'));
  expect(base).toBeGreaterThan(4500);
  expect(base).toBeLessThan(5000);
  const expected = earnsBonus ? cap : base;
  const bonus = expected - base;
  const state = startActiveBotRound(
    makeSettings({ countryBonusEnabled: true, countryMultiplier: 1.2, countryScoreCap: cap }),
    target,
  );
  const botId = state.settings.bots[0]?.id ?? '';
  const round = { matchId: state.matchId, gen: state.gen, roundNumber: 1, botId };
  const guessed = reduce(
    state,
    { type: 'bot_guess_recorded', ...round, guess: { ...pin, explanation: 'Denmark' } },
    15_000,
  ).state;
  const done = reduce(
    guessed,
    { type: 'bot_finished', ...round, aborted: false, reason: 'done' },
    16_000,
  ).state;
  const scored = reduce(
    done,
    { type: 'submit_guess', playerId: 'h', roundNumber: 1, ...pin },
    17_000,
  ).state;
  expect(scored.results?.entries.find((entry) => entry.id === 'h')).toMatchObject({
    roundScore: expected,
    countryBonusPoints: bonus > 0 ? bonus : undefined,
  });
  expect(scored.results?.entries.find((entry) => entry.id === botId)).toMatchObject({
    roundScore: expected,
    countryBonusPoints: bonus > 0 ? bonus : undefined,
  });

  const final = reduce(scored, { type: 'end_match', playerId: 'h' }, 18_000).state;
  const archived = matchRecordSchema.parse(buildMatchRecord(final, 18_000));
  expect(archived.countryBonus).toEqual({
    countryBonusEnabled: true,
    countryMultiplier: 1.2,
    countryScoreCap: cap,
  });
  const answers = archived.rounds[0]?.answers;
  expect(answers?.find((answer) => answer.id === 'h')).toMatchObject({
    correctCountry: true,
    roundScore: expected,
    countryBonusPoints: bonus,
  });
  expect(answers?.find((answer) => answer.id === botId)).toMatchObject({
    correctCountry: true,
    roundScore: expected,
    countryBonusPoints: bonus,
  });
});
