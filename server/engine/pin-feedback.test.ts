import { expect, test } from 'bun:test';
import { getRegionDiagonalKm } from '../../shared/regions.ts';
import { applyRoundGrowth, calculateRoundScore, haversineDistanceKm } from '../../shared/score.ts';
import { createDefaultSettings } from '../../shared/storage-schemas.ts';
import { humanPinScorer, scorePinChanges } from './pin-scoring.ts';

test('an intermediate pin can be best by points even if it is farther than the final pin', () => {
  const target = { lat: 48.57, lng: 7.75, countryId: '250' }; // Strasbourg, near the border.
  const first = { lat: 0, lng: 0 };
  const earlier = { lat: 48.08, lng: 7.36 }; // Colmar, in France.
  const last = { lat: 48.57, lng: 7.83 }; // Kehl, in Germany.
  const settings = {
    ...createDefaultSettings(),
    countryBonusEnabled: true,
    countryMultiplier: 4,
    countryScoreCap: 10_000,
    roundGrowthEnabled: true,
    roundGrowthPercent: 50,
    roundGrowthStartRound: 2,
  };
  const diagonal = getRegionDiagonalKm('world');
  const points = (pin: typeof first) =>
    calculateRoundScore(haversineDistanceKm(pin, target), diagonal);
  const grew = (score: number) => applyRoundGrowth(score, 3, settings);
  const scorePin = humanPinScorer(target, diagonal, 3, settings);
  expect(haversineDistanceKm(earlier, target)).toBeGreaterThan(haversineDistanceKm(last, target));
  expect(scorePin(last).roundScore).toBe(grew(points(last)));
  expect(scorePin(earlier).roundScore).toBe(grew(settings.countryScoreCap));
  expect(scorePin(earlier).countryBonusPoints).toBeGreaterThan(0);
  expect(scorePin(earlier).roundScore).toBeGreaterThan(scorePin(last).roundScore);
  expect(scorePinChanges([first, earlier, last], scorePin(last).roundScore, scorePin)).toEqual({
    pointsChange: grew(points(last)) - grew(points(first)),
    bestEarlierGain: grew(settings.countryScoreCap) - grew(points(last)),
  });
  expect(scorePinChanges([last], scorePin(last).roundScore, scorePin)).toBeUndefined();
});
