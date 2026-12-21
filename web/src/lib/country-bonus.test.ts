import { expect, test } from 'bun:test';
import { getRegionDiagonalKm } from '../../../shared/regions';
import { calculateRoundScore } from '../../../shared/score';
import type { ArchivedAnswer } from '../../../shared/storage-schemas';
import { archivedBonus, liveRound } from './country-bonus';

const enabled = {
  region: 'world',
  countryBonusEnabled: true,
  countryMultiplier: 1.3,
  countryScoreCap: 4000,
} as const;
const disabled = { ...enabled, countryBonusEnabled: false };
const pin: ArchivedAnswer = {
  id: 'player',
  lat: 10,
  lng: 20,
  roundScore: 2000,
  distanceKm: 1800,
  countryBonusPoints: 0,
};

test('live results fill omitted zeros only for eligible guesses and leave scores alone', () => {
  const entries = [
    { ...pin, isAi: true, countryBonusPoints: undefined },
    { ...pin, isAi: false, countryBonusPoints: undefined },
    { ...pin, distanceKm: null },
    { ...pin, distanceKm: 0 },
    { ...pin, countryBonusPoints: 600 },
  ];
  const round = liveRound({ entries }, enabled);
  const awards = round.entries.map((e) => e.countryBonusPoints);
  expect(awards).toEqual([0, 0, undefined, undefined, 600]);
  expect(round.entries.map((e) => e.roundScore)).toEqual(entries.map((e) => e.roundScore));
  expect(entries[0]?.countryBonusPoints).toBeUndefined();
  const hidden = liveRound({ entries }, disabled);
  expect(hidden.entries.every((e) => e.countryBonusPoints === undefined)).toBe(true);
});

test('saved zeros need both a recorded award and an applicable match rule', () => {
  for (const ai of [false, true]) {
    expect(archivedBonus(pin, ai, 'world', enabled)).toBe(0);
    expect(archivedBonus(pin, ai, 'world', disabled)).toBeUndefined();
    expect(archivedBonus(pin, ai, 'world', undefined)).toBeUndefined();
    const missing = { ...pin, countryBonusPoints: undefined };
    expect(archivedBonus(missing, ai, 'world', enabled)).toBeUndefined();
    const legacy = { ...missing, correctCountry: true, roundScore: 4100, growthPoints: 2100 };
    expect(archivedBonus(legacy, ai, 'world', undefined)).toBeUndefined();
    const boosted = { ...pin, countryBonusPoints: 600 };
    expect(archivedBonus(boosted, ai, 'world', enabled)).toBe(600);
  }
});

test('live and saved bonuses require a positive pre-growth base below cap', () => {
  const diagonal = getRegionDiagonalKm('world');
  const base = calculateRoundScore(1800, diagonal);
  const scored = { ...pin, roundScore: base };
  const grown = { ...scored, roundScore: base * 2, growthPoints: base };
  const distant = { ...pin, distanceKm: 20_000, roundScore: 0 };
  expect(calculateRoundScore(distant.distanceKm, diagonal)).toBe(0);
  for (const [answer, settings, expected] of [
    [scored, { ...enabled, countryScoreCap: base }, undefined],
    [distant, enabled, undefined],
    [scored, { ...enabled, countryMultiplier: 1 }, undefined],
    [grown, { ...enabled, countryScoreCap: base + 1 }, 0],
  ] as const) {
    const entries = [{ ...answer, countryBonusPoints: undefined }];
    const live = liveRound({ entries }, settings);
    expect(live.entries[0]?.countryBonusPoints).toBe(expected);
    expect(archivedBonus(answer, false, 'world', settings)).toBe(expected);
  }
});
