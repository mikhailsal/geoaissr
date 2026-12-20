import { expect, test } from 'bun:test';
import { roundScoreMaximum } from './round-score-bars';

const settings = {
  countryBonusEnabled: true,
  countryMultiplier: 1.3,
  countryScoreCap: 6000,
  roundGrowthEnabled: true,
  roundGrowthStartRound: 2,
  roundGrowthPercent: 5,
  roundNumber: 3,
};

test('country cap limits the bonus before growth but cannot lower a perfect score', () => {
  expect(roundScoreMaximum(settings)).toBe(6615);
  expect(roundScoreMaximum({ ...settings, countryScoreCap: 4000 })).toBe(5512);
  expect(roundScoreMaximum({ ...settings, countryBonusEnabled: false })).toBe(5512);
});

test('a high cap does not award more than the rounded multiplier allows', () => {
  const highCap = { ...settings, countryScoreCap: 10000, countryMultiplier: 1.30015 };
  expect(roundScoreMaximum({ ...highCap, roundNumber: 1 })).toBe(6501);
  expect(roundScoreMaximum({ ...highCap, roundGrowthEnabled: false })).toBe(6501);
});
