import type { PinPointFeedback } from '../../shared/guess-trail.ts';
import {
  applyRoundGrowth,
  calculateRoundScore,
  haversineDistanceKm,
  type LatLng,
} from '../../shared/score.ts';
import type { SettingsFile } from '../../shared/storage-schemas.ts';
import { isPinInCountry } from '../maps/country-boundaries.ts';

export function createPinScorer(
  target: LatLng & { countryId: string },
  diagonalKm: number,
  roundNumber: number,
  settings: SettingsFile,
) {
  const { countryBonusEnabled, countryMultiplier, countryScoreCap } = settings;
  return (pin: LatLng) => {
    const distanceKm = haversineDistanceKm(pin, target);
    const base = calculateRoundScore(distanceKm, diagonalKm);
    const withCountry =
      countryBonusEnabled &&
      base > 0 &&
      base < countryScoreCap &&
      countryMultiplier > 1 &&
      isPinInCountry(pin, target.countryId)
        ? Math.min(countryScoreCap, Math.round(base * countryMultiplier))
        : base;
    const roundScore = applyRoundGrowth(withCountry, roundNumber, settings);
    const grownBase = applyRoundGrowth(base, roundNumber, settings);
    return {
      distanceKm,
      roundScore,
      countryBonusPoints: roundScore > grownBase ? roundScore - grownBase : undefined,
      growthPoints: roundScore > withCountry ? roundScore - withCountry : undefined,
    };
  };
}

export function scorePinChanges(
  trail: readonly LatLng[] | undefined,
  finalScore: number,
  score: ReturnType<typeof createPinScorer>,
): PinPointFeedback | undefined {
  const first = trail?.[0];
  if (!trail || trail.length < 2 || !first) return undefined;
  const firstPoints = score(first).roundScore;
  let best = firstPoints;
  for (const pin of trail.slice(1, -1)) best = Math.max(best, score(pin).roundScore);
  return {
    pointsChange: finalScore - firstPoints,
    bestEarlierGain: Math.max(0, best - finalScore),
  };
}
