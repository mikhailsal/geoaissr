import { applyRoundGrowth, MAX_ROUND_SCORE } from '../../../shared/score';
import type { CountryBonusSettings, RoundGrowthSettings } from '../../../shared/storage-schemas';

export function roundScoreMaximum(
  view: CountryBonusSettings & RoundGrowthSettings & { roundNumber: number },
): number {
  // As in humanPinScorer, the country cap limits the bonus, never the base score.
  const boosted = view.countryBonusEnabled
    ? Math.min(view.countryScoreCap, Math.round(MAX_ROUND_SCORE * view.countryMultiplier))
    : MAX_ROUND_SCORE;
  return applyRoundGrowth(Math.max(MAX_ROUND_SCORE, boosted), view.roundNumber, view);
}
