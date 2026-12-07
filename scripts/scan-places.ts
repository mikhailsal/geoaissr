import path from 'node:path';
import { createMetadataClient, type MetadataClient } from '../server/location/metadata.ts';
import type { PlaceCoverageDataset, PlaceCoverageStat } from '../server/maps/place-coverage.ts';
import {
  SOURCE_MAP_IDS,
  listMapSources,
  type RoundSource,
  type SourceMapId,
} from '../server/maps/sources.ts';
import { runPool } from './eval-bots/pool.ts';
import {
  TILE_DAY_QUOTA,
  createPacer,
  openCoverageTiles,
  pixelCentre,
  readTilePixels,
  tileOf,
  tilesAround,
  type TileId,
  type TilePixels,
} from './lib/coverage-tiles.ts';
import { canonicalPath } from './lib/country-scan.ts';
import { parseBuilderArgs, writeDatasetFile } from './lib/dataset-io.ts';
import { describeScan } from './lib/place-scan-report.ts';

/** Zoom of the coverage tiles: 7,244 tiles hold every place; z12 shows no street z10 misses. */
export const DEFAULT_ZOOM = 10;
/** Lookups a place gets at once. */
export const BATCH_LOOKUPS = 12;
/** A place with covered lines that found nothing in this many lookups is not covered. */
export const FIRST_LOOKUPS = 24;
/** A place without any covered line gets this many lookups, in case the tiles missed a street. */
export const BARE_CHECK_LOOKUPS = 2;
/** This many finds settle a place: at most 96 lookups, at least one find in 24 of them. */
export const CLEAR_FOUND = 4;
/** A place near the bar (one find in 40 lookups) is measured up to this many lookups. */
export const MAX_LOOKUPS = 96;
/** Places measured at the same time; their lookups go out at the pace of the caller's `find`. */
const PLACES_AT_ONCE = 8;
/** Tiles read at the same time. */
const TILES_AT_ONCE = 16;

/** Central Paris: its tile draws covered streets at every zoom the scan takes. */
export const CONTROL_POINT = { lat: 48.8566, lng: 2.3522 };

/** The dataset the point maps play from; only a scan of every place rewrites it. */
export const TRACKED_PLACE_DATASET = path.resolve(
  import.meta.dir,
  '../server/maps/place-coverage.data.json',
);

export type PlaceStats = Record<string, PlaceCoverageStat>;

/** The places of the maps, each once: the megacities are cities too. */
export function collectPlaces(
  maps: readonly SourceMapId[],
  isos?: ReadonlySet<string>,
): RoundSource[] {
  const byKey = new Map<string, RoundSource>();
  for (const map of maps) {
    for (const source of listMapSources(map)) {
      if (isos && !isos.has(source.iso)) continue;
      if (!byKey.has(source.placeKey)) byKey.set(source.placeKey, source);
    }
  }
  return [...byKey.values()];
}

interface PlaceBox {
  source: RoundSource;
  minLat: number;
  maxLat: number;
}

/** Totals of a tile pass, so the scan can tell when the layer stopped drawing what it expects. */
export interface TileTotals {
  tiles: number;
  linePixels: number;
  otherPixels: number;
}

/** The tiles a pass reads, each once, with the places each one serves. */
function planTiles(
  places: readonly RoundSource[],
  zoom: number,
): Map<string, { tile: TileId; boxes: PlaceBox[] }> {
  const byTile = new Map<string, { tile: TileId; boxes: PlaceBox[] }>();
  for (const source of places) {
    const box = {
      source,
      minLat: source.centre.lat - source.reachKm / 111,
      maxLat: source.centre.lat + source.reachKm / 111,
    };
    for (const tile of tilesAround(source.centre, source.reachKm, zoom)) {
      const key = `${tile.x}/${tile.y}`;
      const entry = byTile.get(key);
      if (entry) entry.boxes.push(box);
      else byTile.set(key, { tile, boxes: [box] });
    }
  }
  return byTile;
}

/**
 * Counts the line pixels of the coverage layer that fall inside each place: pixels whose centre
 * the place itself would accept as a panorama of its own. Every tile is read once and dropped.
 */
export async function countLinePixels(opts: {
  places: readonly RoundSource[];
  zoom: number;
  readTile: (tile: TileId) => Promise<TilePixels>;
  onTile?: (done: number, total: number) => void;
}): Promise<{ pixels: Map<string, number>; totals: TileTotals }> {
  const byTile = planTiles(opts.places, opts.zoom);
  const pixels = new Map(opts.places.map((source) => [source.placeKey, 0]));
  const totals: TileTotals = { tiles: byTile.size, linePixels: 0, otherPixels: 0 };
  let done = 0;
  const jobs = [...byTile.values()].map(({ tile, boxes }) => async () => {
    const read = await opts.readTile(tile);
    totals.linePixels += read.lines.length;
    totals.otherPixels += read.others;
    for (const index of read.lines) {
      const pos = pixelCentre(tile, index);
      for (const box of boxes) {
        if (pos.lat < box.minLat || pos.lat > box.maxLat || !box.source.accepts(pos)) continue;
        const key = box.source.placeKey;
        pixels.set(key, (pixels.get(key) ?? 0) + 1);
      }
    }
    done += 1;
    opts.onTile?.(done, byTile.size);
  });
  await runPool(jobs, TILES_AT_ONCE);
  return { pixels, totals };
}

/**
 * Sends lookups the way a round of a point map does: a probe of the place, its search radius, its
 * own test of the panorama found. A place with covered lines gets 24 lookups and more while it is
 * near the bar; a place without them gets a short check, and the full measure if that finds one.
 */
export async function measurePlace(
  source: RoundSource,
  hasLines: boolean,
  find: MetadataClient['find'],
  rng: () => number,
): Promise<{ lookups: number; found: number }> {
  const firstStop = hasLines ? FIRST_LOOKUPS : BARE_CHECK_LOOKUPS;
  let lookups = 0;
  let found = 0;
  const attempt = async (): Promise<boolean> => {
    const fix = await find(source.probe(rng), source.snapRadiusM);
    return fix !== null && source.accepts(fix);
  };
  while (lookups < MAX_LOOKUPS && found < CLEAR_FOUND && (found > 0 || lookups < firstStop)) {
    const left = found > 0 ? MAX_LOOKUPS - lookups : firstStop - lookups;
    const size = Math.min(BATCH_LOOKUPS, left);
    const hits = await Promise.all(Array.from({ length: size }, attempt));
    lookups += size;
    found += hits.filter(Boolean).length;
  }
  return { lookups, found };
}

/** Line pixels of every place, then the lookups that tell whether rounds find a panorama there. */
export async function scanPlaces(opts: {
  places: readonly RoundSource[];
  zoom: number;
  readTile: (tile: TileId) => Promise<TilePixels>;
  find: MetadataClient['find'];
  rng: () => number;
  onTile?: (done: number, total: number) => void;
  onPlace?: (source: RoundSource, stat: PlaceCoverageStat) => void;
}): Promise<{ stats: PlaceStats; totals: TileTotals }> {
  // Counted before any tile is read: a run the quota cannot hold would stop halfway through.
  const tiles = planTiles(opts.places, opts.zoom).size + 1;
  if (tiles > TILE_DAY_QUOTA) {
    throw new Error(
      `The scan needs ${String(tiles)} coverage tiles, more than the ${String(TILE_DAY_QUOTA)} ` +
        'a day allows: lower --zoom or split the run with --iso or --map',
    );
  }
  // A blank or restyled layer shows on a tile known to draw streets, whatever the places hold.
  const control = await opts.readTile(tileOf(CONTROL_POINT, opts.zoom));
  if (control.lines.length === 0) {
    throw new Error(
      'The coverage tile of central Paris draws no street in the expected colour: the layer is ' +
        'empty or changed its style (isLinePixel in scripts/lib/coverage-tiles.ts)',
    );
  }
  const { pixels, totals } = await countLinePixels(opts);
  const stats: PlaceStats = {};
  const jobs = opts.places.map((source) => async () => {
    const linePixels = pixels.get(source.placeKey) ?? 0;
    const { lookups, found } = await measurePlace(source, linePixels > 0, opts.find, opts.rng);
    const stat: PlaceCoverageStat = [lookups, found, linePixels];
    stats[source.placeKey] = stat;
    opts.onPlace?.(source, stat);
  });
  await runPool(jobs, PLACES_AT_ONCE);
  const sorted = Object.fromEntries(Object.entries(stats).sort(([a], [b]) => a.localeCompare(b)));
  return { stats: sorted, totals };
}

/**
 * The maps and countries one run measures. A part of the places never replaces the tracked
 * dataset, so `--map` or `--iso` needs an `--out` path of its own.
 */
export function pickScanPlaces(args: {
  map?: string | undefined;
  iso?: string | undefined;
  out?: string | undefined;
}): { maps: SourceMapId[]; isos: Set<string> | undefined } {
  const maps = args.map === undefined ? [...SOURCE_MAP_IDS] : args.map.split(',').filter(Boolean);
  const unknown = maps.filter((map) => !(SOURCE_MAP_IDS as readonly string[]).includes(map));
  if (maps.length === 0 || unknown.length > 0) {
    throw new Error(`--map: no such map: ${unknown.join(', ')} (${SOURCE_MAP_IDS.join(', ')})`);
  }
  const isos = args.iso === undefined ? undefined : new Set(args.iso.split(',').filter(Boolean));
  if (isos?.size === 0) throw new Error('--iso: no country given (codes look like PK)');
  const partial = args.map !== undefined || isos !== undefined;
  const tracked = canonicalPath(TRACKED_PLACE_DATASET);
  if (partial && (args.out === undefined || canonicalPath(args.out) === tracked)) {
    throw new Error(
      `--map and --iso need --out <its own path>: only a full scan rewrites ${path.basename(tracked)}`,
    );
  }
  return { maps: maps as SourceMapId[], isos };
}

/** The zoom `--zoom` asks for: an integer where a street is still drawn apart from the next. */
export function parseZoom(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_ZOOM;
  const zoom = Number(raw);
  if (!Number.isInteger(zoom) || zoom < 8 || zoom > 14) {
    throw new Error(`--zoom: expected an integer from 8 to 14, got "${raw}"`);
  }
  return zoom;
}

/** Prints how far a pass got, every few percent. */
function progress(label: string): (done: number, total: number) => void {
  let shown = -1;
  return (done, total) => {
    const pct = Math.floor((done / total) * 20) * 5;
    if (pct === shown) return;
    shown = pct;
    console.log(`${label}: ${done} of ${total}`);
  };
}

/**
 * Measures every place of the point maps (airports, cities, capitals, highlands) and rewrites
 * `server/maps/place-coverage.data.json`. Needs `GOOGLE_MAPS_SERVER_KEY` with the Map Tiles API
 * allowed: about 7,300 coverage tiles (out of 15,000 a day and 100,000 a month free of charge)
 * and about 90 thousand free metadata requests (a find sends a second one to check it stands
 * outdoors), half an hour. `--map capitals --out <path>` or
 * `--iso PK,EG --out <path>` measures a part; `--zoom` reads other tiles.
 * Run `bun run build:map-availability` after a full scan.
 */
if (import.meta.main) {
  const args = parseBuilderArgs(process.argv.slice(2), ['map', 'iso', 'out', 'zoom']);
  const { maps, isos } = pickScanPlaces(args);
  const zoom = parseZoom(args.zoom);
  // Fixed before the scan: the file that was checked is the file that gets written.
  const outPath = args.out === undefined ? TRACKED_PLACE_DATASET : canonicalPath(args.out);
  const serverKey = process.env.GOOGLE_MAPS_SERVER_KEY?.trim() ?? '';
  if (!serverKey) throw new Error('GOOGLE_MAPS_SERVER_KEY is not set (see .env.example)');
  const places = collectPlaces(maps, isos);
  console.log(`Places: ${places.length} (${maps.join(', ')}), zoom ${zoom}`);
  const tile = await openCoverageTiles({ serverKey });
  const tilePace = createPacer(50);
  const lookupPace = createPacer(60);
  // Paced by request, not by find: a find sends two, the search and the outdoor check.
  const metadata = createMetadataClient({
    serverKey,
    fetchImpl: async (url, init) => {
      await lookupPace();
      return fetch(url, init);
    },
  });
  const { stats, totals } = await scanPlaces({
    places,
    zoom,
    readTile: async (id) => {
      await tilePace();
      return readTilePixels(await tile(id));
    },
    find: metadata.find,
    rng: Math.random,
    onTile: progress('Tiles'),
    onPlace: (() => {
      const shown = progress('Places');
      let done = 0;
      return () => {
        done += 1;
        shown(done, places.length);
      };
    })(),
  });
  const dataset: PlaceCoverageDataset = {
    version: 1,
    measured: new Date().toISOString().slice(0, 7),
    zoom,
    places: stats,
  };
  writeDatasetFile(outPath, dataset);
  for (const line of describeScan({ maps, places, stats, totals })) console.log(line);
  console.log('Generated', outPath, 'places:', Object.keys(stats).length);
}
