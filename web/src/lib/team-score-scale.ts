import { MAX_ROUND_SCORE, applyRoundGrowth, roundScoreMaximum } from '../../../shared/score';
import type { CountryBonusSettings, RoundGrowthSettings } from '../../../shared/storage-schemas';
import type { StatisticsMatchDetail } from '../../../shared/statistics';

export function matchMaximum(rounds: number, settings: CountryBonusSettings & RoundGrowthSettings) {
  let maximum = 0;
  for (let roundNumber = 1; roundNumber <= rounds; roundNumber++) {
    maximum += roundScoreMaximum({ ...settings, roundNumber });
  }
  return maximum;
}

// Match records preserve growth but not the configured country cap. Use the perfect
// distance score or the best observed score in each round, whichever is higher.
export function archiveScale(
  match: Pick<StatisticsMatchDetail, 'rounds' | 'roundGrowth' | 'humanVsAi'>,
) {
  const { roundGrowth, humanVsAi } = match;
  let scale = 0;
  for (const round of match.rounds) {
    const perfect = roundGrowth
      ? applyRoundGrowth(MAX_ROUND_SCORE, round.roundNumber, roundGrowth)
      : MAX_ROUND_SCORE;
    scale += Math.max(perfect, ...round.answers.map((answer) => answer.roundScore));
  }
  return Math.max(1, scale, humanVsAi.humansTotal, humanVsAi.aiTotal);
}
