import { countryForIso } from '../../server/maps/countries.ts';
import { isCountryBare, isCoveredStat } from '../../server/maps/coverage.ts';
import type { PlaceCoverageStat } from '../../server/maps/place-coverage.ts';
import { listMapSources, type RoundSource, type SourceMapId } from '../../server/maps/sources.ts';
import type { TileTotals } from '../scan-places.ts';

function isCovered(stat: PlaceCoverageStat): boolean {
  return isCoveredStat({ lookups: stat[0], found: stat[1] });
}

function keptByCountry(source: RoundSource): boolean {
  return !isCountryBare(countryForIso(source.iso).id);
}

/** Country codes with how many places each, most first. */
function byIso(sources: readonly RoundSource[], limit = 12): string {
  const counts = new Map<string, number>();
  for (const source of sources) counts.set(source.iso, (counts.get(source.iso) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([iso, n]) => `${iso} ${n}`)
    .join(', ');
}

/** Per map: the places the scan keeps, against those the country rule kept before. */
export function describeMaps(
  maps: readonly SourceMapId[],
  stats: Readonly<Record<string, PlaceCoverageStat>>,
): string[] {
  return maps.map((map) => {
    const sources = listMapSources(map).filter((source) => stats[source.placeKey] !== undefined);
    const covered = sources.filter((source) => {
      const stat = stats[source.placeKey];
      return stat !== undefined && isCovered(stat);
    });
    const before = sources.filter(keptByCountry).length;
    return `${map}: ${covered.length} of ${sources.length} places covered (the country rule kept ${before})`;
  });
}

/** What the maintainer reads after a scan: the totals and the places worth a look. */
export function describeScan(opts: {
  maps: readonly SourceMapId[];
  places: readonly RoundSource[];
  stats: Readonly<Record<string, PlaceCoverageStat>>;
  totals: TileTotals;
  /** Lookups that never reached Google and were sent again. */
  unreached: number;
}): string[] {
  const { places, stats, totals } = opts;
  const statOf = (source: RoundSource): PlaceCoverageStat => stats[source.placeKey] ?? [0, 0, 0];
  const withLines = places.filter((source) => statOf(source)[2] > 0);
  const userOnly = withLines.filter((source) => statOf(source)[1] === 0);
  const missedByTiles = places.filter((s) => statOf(s)[2] === 0 && statOf(s)[1] > 0);
  const gained = places.filter((s) => isCovered(statOf(s)) && !keptByCountry(s));
  const lookups = places.reduce((sum, source) => sum + statOf(source)[0], 0);
  const lines = [
    `tiles: ${totals.tiles}, line pixels ${totals.linePixels}, other pixels ${totals.otherPixels}`,
    `lookups: ${lookups} (and ${opts.unreached} that never reached Google, sent again)`,
    ...describeMaps(opts.maps, stats),
    `places with covered lines: ${withLines.length} of ${places.length}`,
    `with lines but no official panorama: ${userOnly.length} (${byIso(userOnly)})`,
    `covered in a country the country rule drops: ${gained.length} (${byIso(gained)})`,
  ];
  if (missedByTiles.length > 0) {
    lines.push(
      `WARNING: ${missedByTiles.length} places without lines found a panorama; the zoom misses ` +
        `streets: ${missedByTiles
          .slice(0, 10)
          .map((s) => s.placeKey)
          .join(', ')}`,
    );
  }
  return lines;
}
