import { MAX_ROUND_SCORE, applyRoundGrowth, roundScoreMaximum } from '../../../shared/score';
import {
  roundGrowthSettingsSchema,
  type CountryBonusSettings,
  type RoundGrowthSettings,
} from '../../../shared/storage-schemas';
import type { StatisticsMatchDetail } from '../../../shared/statistics';

export function matchMaximum(rounds: number, settings: CountryBonusSettings & RoundGrowthSettings) {
  let maximum = 0;
  for (let roundNumber = 1; roundNumber <= rounds; roundNumber++) {
    maximum += roundScoreMaximum({ ...settings, roundNumber });
  }
  return maximum;
}

const noGrowth = roundGrowthSettingsSchema.parse({});
export function archiveScale(
  match: Pick<
    StatisticsMatchDetail,
    'rounds' | 'playedRounds' | 'countryBonus' | 'roundGrowth' | 'humanVsAi'
  >,
) {
  const { countryBonus, roundGrowth, humanVsAi } = match;
  if (countryBonus) {
    return matchMaximum(match.playedRounds, { ...countryBonus, ...(roundGrowth ?? noGrowth) });
  }
  // Older matches have no country rule. Estimate the scale from their actual scores.
  let scale = 0;
  for (const round of match.rounds) {
    const perfect = roundGrowth
      ? applyRoundGrowth(MAX_ROUND_SCORE, round.roundNumber, roundGrowth)
      : MAX_ROUND_SCORE;
    scale += Math.max(perfect, ...round.answers.map((answer) => answer.roundScore));
  }
  return Math.max(1, scale, humanVsAi.humansTotal, humanVsAi.aiTotal);
}
