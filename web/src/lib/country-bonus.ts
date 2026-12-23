import type { RegionId } from '../../../shared/region-ids';
import { getRegionDiagonalKm, isKnownRegion } from '../../../shared/regions';
import { calculateRoundScore } from '../../../shared/score';
import type { ArchivedAnswer, CountryBonusSettings } from '../../../shared/storage-schemas';
import { archivedCountryBonusPoints } from './statistics';

type Pin = Pick<
  ArchivedAnswer,
  'lat' | 'lng' | 'distanceKm' | 'correctCountry' | 'countryBonusPoints'
>;

export interface CountryBonusDisplay {
  countryBonusPoints: number | undefined;
  countryBonusZeroReason?: 'capped' | 'rounded';
}

export type DisplayRound<R extends { entries: Pin[] }> = Omit<R, 'entries'> & {
  entries: (Omit<R['entries'][number], 'countryBonusPoints'> & CountryBonusDisplay)[];
};

const hidden: CountryBonusDisplay = { countryBonusPoints: undefined };

function displayBonus(
  pin: Pin,
  points: number | undefined,
  region: RegionId,
  rule: CountryBonusSettings | undefined,
): CountryBonusDisplay {
  if (
    !Number.isFinite(pin.lat) ||
    !Number.isFinite(pin.lng) ||
    pin.distanceKm === null ||
    !Number.isFinite(pin.distanceKm) ||
    pin.correctCountry === false ||
    rule?.countryBonusEnabled === false ||
    (rule && rule.countryMultiplier <= 1)
  ) {
    return hidden;
  }
  // Positive awards predate both the saved rule and the separate country verdict.
  if (points !== undefined && points > 0) return { countryBonusPoints: points };

  // A complete saved rule also marks the first archives where bots were eligible.
  if (
    points !== 0 ||
    pin.correctCountry !== true ||
    rule?.countryBonusEnabled !== true ||
    !Number.isFinite(rule.countryMultiplier) ||
    !Number.isSafeInteger(rule.countryScoreCap) ||
    rule.countryScoreCap < 0 ||
    !isKnownRegion(region)
  ) {
    return hidden;
  }
  // Distance only distinguishes the reason for a confirmed hit, before round growth.
  const base = calculateRoundScore(pin.distanceKm, getRegionDiagonalKm(region));
  return {
    countryBonusPoints: 0,
    countryBonusZeroReason: base >= rule.countryScoreCap ? 'capped' : 'rounded',
  };
}

// Only live results omit a known zero. Never apply this default to an archive.
export function liveRound<R extends { entries: Pin[] }>(
  round: R,
  settings: CountryBonusSettings & { region: RegionId },
): DisplayRound<R> {
  const entries: R['entries'][number][] = round.entries;
  return {
    ...round,
    entries: entries.map((entry) => ({
      ...entry,
      ...displayBonus(entry, entry.countryBonusPoints ?? 0, settings.region, settings),
    })),
  };
}

export function archivedBonusDisplay(
  answer: ArchivedAnswer,
  isAi: boolean,
  region: RegionId,
  rule: CountryBonusSettings | undefined,
): CountryBonusDisplay {
  const points = archivedCountryBonusPoints(answer, isAi, region);
  return displayBonus(answer, points, region, rule);
}

export function archivedBonus(
  answer: ArchivedAnswer,
  isAi: boolean,
  region: RegionId,
  rule: CountryBonusSettings | undefined,
): number | undefined {
  return archivedBonusDisplay(answer, isAi, region, rule).countryBonusPoints;
}
