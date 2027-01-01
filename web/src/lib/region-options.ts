import { canSelectMapRegion } from '../../../shared/map-availability';
import type { MapId } from '../../../shared/maps';
import { AREA_REGION_IDS, countryRegionId, type RegionId } from '../../../shared/region-ids';
import { REGION_COUNTRIES } from '../../../shared/regions';
import { countryLabel, regionLabel } from '../i18n/geography';
import { locale } from '../i18n/locale';

export interface RegionOption {
  region: RegionId;
  label: string;
  kind: 'area' | 'country';
  /** Static maps require places. History filters must remain editable even at zero. */
  available: boolean;
}

const collator = new Intl.Collator(locale);
const COUNTRY_REGIONS = REGION_COUNTRIES.map(({ id, name }) => ({
  region: countryRegionId(id),
  label: countryLabel(name),
})).sort((a, b) => collator.compare(a.label, b.label));

/**
 * The regions the picker offers for a map. Every area is listed, greyed out when the map has no
 * places there. Of the countries only those the map can play are listed: the rest (a country
 * without Street View coverage, a country the map does not reach) would be two hundred dead rows.
 * The chosen region is always listed, so a saved choice the map lost still shows what it is.
 */
export function listRegionOptions(map: MapId, current: RegionId): RegionOption[] {
  const areas = AREA_REGION_IDS.map((region): RegionOption => ({
    region,
    label: regionLabel(region),
    kind: 'area',
    available: canSelectMapRegion(map, region),
  }));
  const countries = COUNTRY_REGIONS.map((country): RegionOption => ({
    region: country.region,
    label: country.label,
    kind: 'country',
    available: canSelectMapRegion(map, country.region),
  })).filter((option) => option.available || option.region === current);
  return [...areas, ...countries];
}

/** Ignore accents, case and outer spaces without altering the displayed name. */
export function normalizeSearch(text: string): string {
  return text.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

/**
 * The options whose name contains the typed text; names that start with it come first. A word
 * inside a name counts as a start too, so “korea” finds “South Korea” ahead of a mere substring.
 */
export function filterRegionOptions(
  options: readonly RegionOption[],
  query: string,
): RegionOption[] {
  const needle = normalizeSearch(query);
  if (needle === '') return [...options];
  const starts: RegionOption[] = [];
  const contains: RegionOption[] = [];
  for (const option of options) {
    const name = normalizeSearch(option.label);
    if (!name.includes(needle)) continue;
    const atWordStart = name.split(/[\s-]+/).some((word) => word.startsWith(needle));
    (atWordStart ? starts : contains).push(option);
  }
  return [...starts, ...contains];
}
