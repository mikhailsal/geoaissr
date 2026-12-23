import { expect, test } from 'bun:test';
import { getRegionDiagonalKm } from '../../../shared/regions';
import { calculateRoundScore, MAX_ROUND_SCORE } from '../../../shared/score';
import type { ArchivedAnswer, CountryBonusSettings } from '../../../shared/storage-schemas';
import {
  archivedBonus,
  archivedBonusDisplay,
  liveRound,
  type CountryBonusDisplay,
} from './country-bonus';

const rule = {
  countryBonusEnabled: true,
  countryMultiplier: 1.2,
  countryScoreCap: 4500,
};

function hit(base: number, points = 0, growth = 0): ArchivedAnswer {
  const diagonal = getRegionDiagonalKm('world');
  const distanceKm = base === 0 ? 20_000 : (diagonal / 10) * Math.log(MAX_ROUND_SCORE / base);
  expect(calculateRoundScore(distanceKm, diagonal)).toBe(base);
  return {
    id: 'player',
    lat: 0,
    lng: 0,
    distanceKm,
    correctCountry: true,
    countryBonusPoints: points,
    roundScore: base + points + growth,
    growthPoints: growth,
  };
}

function expectDisplay(
  answer: ArchivedAnswer,
  expected: number | undefined,
  reason?: CountryBonusDisplay['countryBonusZeroReason'],
  settings: CountryBonusSettings = rule,
) {
  for (const isAi of [false, true]) {
    // The live wire omits zero awards, while native archives store them explicitly.
    const points = answer.countryBonusPoints;
    const live = { ...answer, isAi, countryBonusPoints: points === 0 ? undefined : points };
    const round = liveRound({ entries: [live] }, { region: 'world', ...settings });
    expect(round.entries[0]?.roundScore).toBe(answer.roundScore);
    expect(round.entries[0]?.countryBonusPoints).toBe(expected);
    expect(round.entries[0]?.countryBonusZeroReason).toBe(reason);
    const saved = archivedBonusDisplay(answer, isAi, 'world', settings);
    expect(saved.countryBonusPoints).toBe(expected);
    expect(saved.countryBonusZeroReason).toBe(reason);
  }
}

test('live and saved hits use the award before 5% growth at the cap boundary', () => {
  expectDisplay(hit(4499, 1, 225), 1);
  expectDisplay(hit(4500, 0, 225), 0, 'capped');
  expectDisplay(hit(4501, 0, 225), 0, 'capped');
});

test('a confirmed hit with a zero base or a one-point base rounded back to one shows +0', () => {
  expectDisplay(hit(0), 0, 'rounded');
  expectDisplay(hit(1), 0, 'rounded');
  // Growth doubles the displayed score to the cap, but the base still rounds down.
  expectDisplay(hit(1, 0, 1), 0, 'rounded', { ...rule, countryScoreCap: 2 });
});

test('live and saved misses never get a flag, even one point below or above the cap', () => {
  for (const base of [0, 1, 4499, 4500, 4501]) {
    expectDisplay({ ...hit(base), correctCountry: false }, undefined);
  }
});

test('a recorded zero needs an active multiplier, a final pin and a country verdict', () => {
  const answer = hit(4500);
  expectDisplay(answer, undefined, undefined, { ...rule, countryBonusEnabled: false });
  expectDisplay(answer, undefined, undefined, { ...rule, countryMultiplier: 1 });
  expectDisplay({ ...answer, correctCountry: undefined }, undefined);
  expectDisplay({ ...answer, distanceKm: null, lat: null, lng: null, roundScore: 0 }, undefined);
  expectDisplay({ ...answer, lat: null }, undefined);
  expectDisplay({ ...answer, lng: null }, undefined);
});

test('the complete saved rule establishes bot eligibility; a zero alone does not', () => {
  const answer = hit(4500);
  const missingAward = { ...answer, countryBonusPoints: undefined };
  for (const isAi of [false, true]) {
    expect(archivedBonus(answer, isAi, 'world', rule)).toBe(0);
    expect(archivedBonus(answer, isAi, 'world', undefined)).toBeUndefined();
    expect(archivedBonus(missingAward, isAi, 'world', rule)).toBeUndefined();
  }
});

test('partial bot rules cannot establish eligibility for a saved zero', () => {
  const answer = hit(4500);
  for (const key of Object.keys(rule)) {
    const incomplete = { ...rule };
    Reflect.deleteProperty(incomplete, key);
    expect(archivedBonus(answer, true, 'world', incomplete)).toBeUndefined();
  }
});

test('old archives retain positive awards and only recover unambiguous human gains', () => {
  const awarded = { ...hit(4499, 1), correctCountry: undefined };
  for (const isAi of [false, true]) {
    expect(archivedBonus(awarded, isAi, 'world', undefined)).toBe(1);
  }
  const legacy = { ...hit(4499, 1), countryBonusPoints: undefined, growthPoints: undefined };
  expect(archivedBonus(legacy, false, 'world', undefined)).toBe(1);
  expect(archivedBonus(legacy, true, 'world', undefined)).toBeUndefined();
  expect(archivedBonus({ ...legacy, growthPoints: 1 }, false, 'world', undefined)).toBeUndefined();
});
