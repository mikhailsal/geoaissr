import { isCountryBare, isCoveredStat } from './coverage.ts';
import rawPlaceCoverage from './place-coverage.data.json' with { type: 'json' };

/**
 * One place of a point map: `[lookups, found, line pixels]`. The lookups were sent the way a
 * round sends them (its probe, its search radius, its own test of the panorama), and `found` of
 * them took an official panorama. The line pixels are the pixels of Google's Street View layer
 * inside the place: any street-level coverage, user uploads included. A place without them got
 * only a short check.
 */
export type PlaceCoverageStat = readonly [lookups: number, found: number, linePixels: number];

/** `place-coverage.data.json`, written by `bun run scan:places`. */
export interface PlaceCoverageDataset {
  version: 1;
  /** Month of the measurement. */
  measured: string;
  /** Zoom of the coverage tiles the line pixels were counted on. */
  zoom: number;
  /** Every measured place, by its `placeKey` (`airport:lat,lng`, `city:lat,lng`, ...). */
  places: Record<string, PlaceCoverageStat>;
}

export const PLACE_COVERAGE = rawPlaceCoverage as unknown as PlaceCoverageDataset;

/**
 * Whether rounds find a panorama at the place often enough: the bar of a country, one find in 40
 * lookups. A place the scan did not measure (a dataset rebuilt since) goes by its country and is
 * dropped only where the country scan found next to nothing.
 */
export function isPlaceCovered(placeKey: string, countryId: string): boolean {
  const stat = PLACE_COVERAGE.places[placeKey];
  if (stat === undefined) return !isCountryBare(countryId);
  return isCoveredStat({ lookups: stat[0], found: stat[1] });
}
