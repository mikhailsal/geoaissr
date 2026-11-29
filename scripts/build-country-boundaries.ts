import { writeFileSync } from 'node:fs';
import { REGION_COUNTRIES } from '../shared/regions.ts';
import type { CountryBoundaries, CountryPolygon } from '../server/maps/country-boundaries.ts';

// Natural Earth v5.1.2, public domain: https://www.naturalearthdata.com/about/terms-of-use/
const source =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_map_units.geojson';

type Rings = CountryPolygon['rings'];
type MapUnit = {
  properties: { ISO_A2_EH: string; ADM0_A3: string };
  geometry:
    { type: 'Polygon'; coordinates: Rings } | { type: 'MultiPolygon'; coordinates: Rings[] };
};

function compactPolygon(rings: Rings): CountryPolygon {
  for (const ring of rings) {
    for (const point of ring) {
      point[0] = Math.round(point[0] * 1e5) / 1e5;
      point[1] = Math.round(point[1] * 1e5) / 1e5;
    }
  }
  let west = 180;
  let south = 90;
  let east = -180;
  let north = -90;
  for (const [lng, lat] of rings[0]) {
    west = Math.min(west, lng);
    south = Math.min(south, lat);
    east = Math.max(east, lng);
    north = Math.max(north, lat);
  }
  return { bbox: [west, south, east, north], rings };
}

const response = await fetch(source);
if (!response.ok) throw new Error(`Failed to download Natural Earth map units: ${response.status}`);
const data = (await response.json()) as { features: MapUnit[] };
const idsByIso = new Map(REGION_COUNTRIES.map(({ id, iso }) => [iso, id]));
const regionIds = new Set(idsByIso.values());
const boundaries: CountryBoundaries = {};

for (const { properties, geometry } of data.features) {
  const { ISO_A2_EH, ADM0_A3: adminId } = properties;
  // Natural Earth labels the U.S. Minor Outlying Islands as US in the map-unit ISO column.
  const iso = adminId === 'UMI' ? 'UM' : ISO_A2_EH;
  const ids = new Set<string>();
  if (/^[A-Z]{2}$/.test(iso)) ids.add(idsByIso.get(iso) ?? `iso:${iso}`);
  // Place-based maps use ISO territories; polygon-based maps can use the parent country's id.
  if (regionIds.has(adminId)) ids.add(adminId);
  if (ids.size === 0) continue;
  const polygons = (
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  ).map(compactPolygon);
  for (const id of ids) (boundaries[id] ??= []).push(...polygons);
}

const bytes = Bun.gzipSync(Buffer.from(JSON.stringify(boundaries)), { level: 9 });
writeFileSync(new URL('../server/maps/country-boundaries.data.json.gz', import.meta.url), bytes);
console.log(
  `Wrote ${Object.keys(boundaries).length} country boundaries (${bytes.byteLength} bytes)`,
);
