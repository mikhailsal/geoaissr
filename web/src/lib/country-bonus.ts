import type { RegionId } from '../../../shared/region-ids';
import { getRegionDiagonalKm, isKnownRegion } from '../../../shared/regions';
import { calculateRoundScore } from '../../../shared/score';
import type { ArchivedAnswer, CountryBonusSettings } from '../../../shared/storage-schemas';
import { archivedCountryBonusPoints } from './statistics';

type Pin = { distanceKm: number | null; countryBonusPoints?: number };

// Follow createPinScorer's preconditions before the country lookup. The cap applies
// to the base, not the displayed score, which may already include round growth.
function displayBonus(
  pin: Pin,
  region: RegionId,
  rule: CountryBonusSettings | undefined,
): number | undefined {
  if (rule?.countryBonusEnabled === false || pin.distanceKm === null) return undefined;
  if (pin.countryBonusPoints) return pin.countryBonusPoints;
  if (!rule?.countryBonusEnabled || rule.countryMultiplier <= 1 || !isKnownRegion(region)) {
    return undefined;
  }
  const base = calculateRoundScore(pin.distanceKm, getRegionDiagonalKm(region));
  return base > 0 && base < rule.countryScoreCap ? 0 : undefined;
}

type DisplayEntry<T extends Pin> = Omit<T, 'countryBonusPoints'> & {
  countryBonusPoints: number | undefined;
};

// Only the live protocol omits a known zero. Never apply this default to an archive.
export function liveRound<R extends { entries: Pin[] }>(
  round: R,
  settings: CountryBonusSettings & { region: RegionId },
): Omit<R, 'entries'> & { entries: DisplayEntry<R['entries'][number]>[] } {
  const entries: R['entries'][number][] = round.entries;
  return {
    ...round,
    entries: entries.map((entry) => ({
      ...entry,
      countryBonusPoints: displayBonus(entry, settings.region, settings),
    })),
  };
}

export function archivedBonus(
  answer: ArchivedAnswer,
  isAi: boolean,
  region: RegionId,
  rule: CountryBonusSettings | undefined,
): number | undefined {
  const points = archivedCountryBonusPoints(answer, isAi, region);
  if (points === undefined) return undefined;
  return displayBonus({ ...answer, countryBonusPoints: points }, region, rule);
}
