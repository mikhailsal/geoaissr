import { expect, test } from 'bun:test';
import { getRegionDiagonalKm } from '../../shared/regions.ts';
import { applyRoundGrowth, calculateRoundScore, haversineDistanceKm } from '../../shared/score.ts';
import { createDefaultSettings } from '../../shared/storage-schemas.ts';
import { createPinScorer, scorePinChanges } from './pin-scoring.ts';

test('an intermediate pin can be best by points even if it is farther than the final pin', () => {
  const target = { lat: 48.57, lng: 7.75, countryId: 'FRA' }; // Strasbourg, near the border.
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
  const scorePin = createPinScorer(target, diagonal, 3, settings);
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

// Value: protects=improving or tied pins never trigger a misleading loss notice;
// fails_when=zero gains are mistaken for a worse final pin or the sign of improvements reverses;
// why_new=existing scoring coverage has a strictly better earlier pin; seam=none;
// no_claim=the browser's rendering is covered separately.
test('a better or tied final pin has no earlier gain', () => {
  const target = { lat: 0, lng: 0, countryId: 'FRA' };
  const score = createPinScorer(target, getRegionDiagonalKm('world'), 1, createDefaultSettings());
  expect(scorePinChanges([{ lat: 0, lng: 180 }, target], 5000, score)).toEqual({
    pointsChange: 5000,
    bestEarlierGain: 0,
  });
  expect(scorePinChanges([{ lat: 0, lng: 0.00001 }, target], 5000, score)).toEqual({
    pointsChange: 0,
    bestEarlierGain: 0,
  });
});
