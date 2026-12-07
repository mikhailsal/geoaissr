import { expect, test } from 'bun:test';
import type { MetadataClient } from '../server/location/metadata.ts';
import { describeMaps, describeScan } from './lib/place-scan-report.ts';
import { seededRng } from '../server/maps/rng.ts';
import { listMapSources, type RoundSource } from '../server/maps/sources.ts';
import { haversineDistanceKm, type LatLng } from '../shared/score.ts';
import {
  TILE_SIZE,
  pixelCentre,
  tileOf,
  type TileId,
  type TilePixels,
} from './lib/coverage-tiles.ts';
import {
  BARE_CHECK_LOOKUPS,
  CONTROL_POINT,
  DEFAULT_ZOOM,
  FIRST_LOOKUPS,
  MAX_LOOKUPS,
  MAX_UNREACHED,
  checkLostLines,
  collectPlaces,
  countLinePixels,
  measurePlace,
  parseZoom,
  pickScanPlaces,
  scanPlaces,
} from './scan-places.ts';

/** A place of 5 km around a centre, like an airport; its probe is the centre itself. */
function place(key: string, centre: LatLng): RoundSource {
  return {
    placeKey: key,
    iso: 'EE',
    centre,
    reachKm: 5,
    weight: 1,
    snapRadiusM: 600,
    probe: () => centre,
    accepts: (pano) => haversineDistanceKm(centre, pano) <= 5,
  };
}

/** A metadata double that finds a panorama at the probe when `hit(n)` says so for lookup n. */
function findWhen(hit: (n: number) => boolean): MetadataClient['find'] {
  let n = 0;
  return (pos) => {
    n += 1;
    return Promise.resolve(
      hit(n) ? { panoId: `p${n}`, lat: pos.lat, lng: pos.lng, year: 2020 } : null,
    );
  };
}

/** A find that loses the lookups `lost(n)` names and finds a panorama for those `hit(n)` names. */
function findLosing(
  lost: (n: number) => boolean,
  hit: (n: number) => boolean,
): MetadataClient['find'] {
  let n = 0;
  return (pos, _radiusM, onUnreached) => {
    n += 1;
    if (lost(n)) {
      onUnreached?.();
      return Promise.resolve(null);
    }
    return Promise.resolve(
      hit(n) ? { panoId: `p${n}`, lat: pos.lat, lng: pos.lng, year: 2020 } : null,
    );
  };
}

const TALLINN = { lat: 59.437, lng: 24.745 };
const TARTU = { lat: 58.378, lng: 26.729 };
const PARNU = { lat: 58.385, lng: 24.497 };

// Value: protects=a place gets as many lookups as its answer needs: a short check without lines,
// 24 lookups for lines without a panorama, one batch for a covered place, 96 near the bar;
// fails_when=places with user photos only stay on the map after a lucky lookup, or every place
// costs 96 lookups and the scan runs for hours; why_new=the scan is new; seam=none;
// no_claim=what Google answers (metadata double).
test('a place is measured until its answer is clear', async () => {
  const airport = place('airport:a', TALLINN);
  const rng = seededRng(1);
  expect(
    await measurePlace(
      airport,
      false,
      findWhen(() => false),
      rng,
    ),
  ).toEqual({
    lookups: BARE_CHECK_LOOKUPS,
    found: 0,
    unreached: 0,
  });
  expect(
    await measurePlace(
      airport,
      true,
      findWhen(() => false),
      rng,
    ),
  ).toEqual({
    lookups: FIRST_LOOKUPS,
    found: 0,
    unreached: 0,
  });
  expect(
    await measurePlace(
      airport,
      true,
      findWhen(() => true),
      rng,
    ),
  ).toEqual({
    lookups: 12,
    found: 12,
    unreached: 0,
  });
  expect(
    await measurePlace(
      airport,
      true,
      findWhen((n) => n % 40 === 5),
      rng,
    ),
  ).toEqual({
    lookups: MAX_LOOKUPS,
    found: 3,
    unreached: 0,
  });
  // A place the tiles showed bare that still found a panorama gets the full measure.
  expect(
    await measurePlace(
      airport,
      false,
      findWhen((n) => n === 1),
      rng,
    ),
  ).toEqual({
    lookups: MAX_LOOKUPS,
    found: 1,
    unreached: 0,
  });
});

/** Tiles where the pixel nearest to each listed point is a street line. */
function tilesWithLinesAt(points: readonly LatLng[]): (tile: TileId) => Promise<{
  lines: number[];
  others: number;
}> {
  return (tile) => {
    const lines = points
      .filter((p) => {
        const t = tileOf(p, tile.z);
        return t.x === tile.x && t.y === tile.y;
      })
      .map((p) => {
        let best = 0;
        let bestKm = Infinity;
        for (let i = 0; i < TILE_SIZE * TILE_SIZE; i += 1) {
          const km = haversineDistanceKm(pixelCentre(tile, i), p);
          if (km < bestKm) [best, bestKm] = [i, km];
        }
        return best;
      });
    return Promise.resolve({ lines, others: 3 });
  };
}

// Value: protects=a line pixel counts for the place it falls in and for no other, and a place
// without lines gets only the short check; fails_when=the lines of a city are credited to an
// airport 150 km away, or the line count never reaches the lookups; why_new=the scan is new;
// seam=none; no_claim=Google's tiles (tile double).
test('line pixels count for the place they fall in', async () => {
  const places = [place('airport:tallinn', TALLINN), place('airport:tartu', TARTU)];
  const readTile = tilesWithLinesAt([TALLINN, { lat: 59.45, lng: 24.76 }, CONTROL_POINT]);
  const { pixels, totals } = await countLinePixels({ places, zoom: 10, readTile });
  expect(pixels.get('airport:tallinn')).toBe(2);
  expect(pixels.get('airport:tartu')).toBe(0);
  expect(totals.linePixels).toBe(2);
  const { stats } = await scanPlaces({
    places,
    zoom: 10,
    readTile,
    find: findWhen(() => true),
    rng: seededRng(2),
  });
  // Tartu has no lines: its short check found panoramas, so it got a batch more.
  expect(stats).toEqual({ 'airport:tallinn': [12, 12, 2], 'airport:tartu': [14, 14, 0] });
});

/** Runs a scan of Tallinn's airport over `readTile` and gives its error, or null. */
function scanError(readTile: (tile: TileId) => Promise<TilePixels>): Promise<unknown> {
  return scanPlaces({
    places: [place('airport:tallinn', TALLINN)],
    zoom: 10,
    readTile,
    find: findWhen(() => true),
    rng: seededRng(3),
  }).then(
    () => null,
    (e: unknown) => e,
  );
}

// Value: protects=a restyled or blank coverage layer stops the scan before any lookup, and a
// place whose tiles hold photospheres only is still measured; fails_when=Google changes the line
// colour or sends empty tiles and the next scan writes every place as bare, or a partial scan of
// such a place stops; why_new=the guard read the places' own tiles, which a blank layer and a
// photosphere-only place both leave without lines; seam=none; no_claim=the colours Google uses
// (tile double).
test('the scan stops when the control tile draws no line of the expected colour', async () => {
  expect(String(await scanError(() => Promise.resolve({ lines: [], others: 500 })))).toContain(
    'changed its style',
  );
  expect(String(await scanError(() => Promise.resolve({ lines: [], others: 0 })))).toContain(
    'is empty',
  );
  const control = tileOf(CONTROL_POINT, 10);
  const photospheresOnly = (tile: TileId) =>
    Promise.resolve(
      tile.x === control.x && tile.y === control.y
        ? { lines: [0], others: 0 }
        : { lines: [], others: 40 },
    );
  expect(await scanError(photospheresOnly)).toBeNull();
});

// Value: protects=a scan the daily tile quota cannot hold stops before its first tile;
// fails_when=--zoom 14 sends 15,000 tile requests, spends the day's quota and stops without a
// dataset; why_new=the scan counted no tiles ahead; seam=none; no_claim=a quota the project's
// owner raised.
test('a scan that needs more tiles than a day allows stops before reading any', async () => {
  let reads = 0;
  const err = await scanPlaces({
    places: [{ ...place('airport:wide', TALLINN), reachKm: 200 }],
    zoom: 14,
    readTile: () => {
      reads += 1;
      return Promise.resolve({ lines: [0], others: 0 });
    },
    find: findWhen(() => true),
    rng: seededRng(4),
  }).then(
    () => null,
    (e: unknown) => e,
  );
  expect(String(err)).toContain('a day allows');
  expect(reads).toBe(0);
});

// Value: protects=a scan of some places cannot replace the tracked dataset, and the megacities
// are measured once with the cities; fails_when=`--iso PK` without its own --out empties every
// other country of the point maps; why_new=the scan is new; seam=none; no_claim=the file write.
test('a partial place scan needs its own output file', () => {
  expect(pickScanPlaces({}).maps).toContain('airports');
  expect(() => pickScanPlaces({ iso: 'PK' })).toThrow('--out');
  expect(() =>
    pickScanPlaces({ map: 'capitals', out: 'server/maps/place-coverage.data.json' }),
  ).toThrow('--out');
  expect(() => pickScanPlaces({ map: 'moon', out: '/tmp/x.json' })).toThrow('no such map');
  const cities = collectPlaces(['cities']).length;
  expect(collectPlaces(['cities', 'megacities']).length).toBe(cities);
  expect(collectPlaces(['capitals'], new Set(['EE'])).map((s) => s.iso)).toEqual(['EE']);
});

// Value: protects=--zoom accepts only integers a street survives at; fails_when=--zoom 3 or 2.5
// reads a handful of huge tiles and writes every place as bare; why_new=the flag is new;
// seam=none; no_claim=the zoom a scan should use.
test('--zoom takes an integer from 8 to 14', () => {
  expect(parseZoom(undefined)).toBe(DEFAULT_ZOOM);
  for (const zoom of [8, 12, 14]) expect(parseZoom(String(zoom))).toBe(zoom);
  for (const bad of ['7', '15', '2.5', 'x']) expect(() => parseZoom(bad)).toThrow('--zoom');
});

// Value: protects=the scan report flags a zoom that misses streets and counts places the scan
// gains in a country the country rule drops; fails_when=places without lines that found a
// panorama go unreported and a too-coarse zoom passes silently; why_new=the report is new;
// seam=none; no_claim=the report's wording beyond these figures.
test('the scan report warns about places found without lines and counts gains', () => {
  const tallinn = place('airport:tallinn', TALLINN);
  const beijing = { ...place('airport:beijing', { lat: 40.08, lng: 116.58 }), iso: 'CN' };
  const lines = describeScan({
    maps: [],
    places: [tallinn, beijing],
    stats: { 'airport:tallinn': [24, 10, 0], 'airport:beijing': [48, 30, 5] },
    totals: { tiles: 2, linePixels: 5, otherPixels: 1 },
    unreached: 3,
  });
  expect(lines.find((l) => l.startsWith('WARNING'))).toContain('airport:tallinn');
  expect(lines).toContain('covered in a country the country rule drops: 1 (CN 1)');
  expect(lines).toContain('lookups: 72 (and 3 that never reached Google, sent again)');
});

// Value: protects=the per-map line counts places the scan covers against those the country rule
// kept, and ignores places the scan never measured; fails_when=an unmeasured place is counted or
// a covered one is not; why_new=describeScan tests pass no maps; seam=none; no_claim=wording.
test('the map report counts the measured places the scan keeps', () => {
  const [first, second] = listMapSources('capitals');
  if (!first || !second) throw new Error('capitals holds fewer than two places');
  const lines = describeMaps(['capitals'], {
    [first.placeKey]: [100, 50, 3],
    [second.placeKey]: [100, 0, 0],
  });
  expect(lines).toHaveLength(1);
  expect(lines[0]).toStartWith('capitals: 1 of 2 places covered (the country rule kept ');
});

// Value: protects=a lookup that never reached Google is sent again instead of counting as a miss,
// and a place whose lookups keep getting lost stops the scan; fails_when=a flaky network pushes a
// covered place under the bar in the tracked dataset, or a dead one loops forever;
// why_new=find gave null for a lost lookup and the scan counted it; seam=none; no_claim=real
// network errors (metadata double).
test('a lookup that never reached Google is sent again, not counted as a miss', async () => {
  const airport = place('airport:a', TALLINN);
  const flaky = findLosing(
    (n) => n <= 2,
    () => false,
  );
  expect(await measurePlace(airport, true, flaky, seededRng(5))).toEqual({
    lookups: FIRST_LOOKUPS,
    found: 0,
    unreached: 2,
  });
  const down = findLosing(
    () => true,
    () => false,
  );
  const stopped = await measurePlace(airport, true, down, seededRng(6)).then(
    () => null,
    (e: unknown) => e,
  );
  expect(String(stopped)).toContain(`${String(MAX_UNREACHED)} lookups never reached Google`);
});

// Value: protects=a scan with more than 1% of its lookups lost writes nothing; fails_when=a run on
// a bad connection rewrites the tracked dataset; why_new=lost lookups were not counted at all;
// seam=none; no_claim=the share a maintainer would accept.
test('a scan that lost more than 1% of its lookups refuses to finish', async () => {
  const run = (lost: (n: number) => boolean) =>
    scanPlaces({
      places: [place('airport:tallinn', TALLINN)],
      zoom: 10,
      readTile: tilesWithLinesAt([TALLINN, CONTROL_POINT]),
      find: findLosing(lost, () => true),
      rng: seededRng(7),
    }).then(
      (done) => done.unreached,
      (e: unknown) => String(e),
    );
  expect(await run(() => false)).toBe(0);
  expect(await run((n) => n === 1)).toContain('1 of 12 lookups never reached Google');
});

// Value: protects=a coverage layer that goes blank during the tile pass stops the scan before any
// lookup; fails_when=tiles come back empty after the control tile passed and every place gets
// only the short check; why_new=the control tile was read once, before the pass; seam=none;
// no_claim=how Google fails (tile double).
test('the control tile is read again after the tile pass', async () => {
  let reads = 0;
  const blankAfterFirst = () => {
    reads += 1;
    return Promise.resolve(reads === 1 ? { lines: [0], others: 0 } : { lines: [], others: 0 });
  };
  let lookups = 0;
  const err = await scanPlaces({
    places: [place('airport:tallinn', TALLINN)],
    zoom: 10,
    readTile: blankAfterFirst,
    find: (pos) => {
      lookups += 1;
      return findWhen(() => true)(pos, 600);
    },
    rng: seededRng(8),
  }).then(
    () => null,
    (e: unknown) => String(e),
  );
  expect(err).toContain('after the tile pass');
  expect(lookups).toBe(0);
});

// Value: protects=a tile pass in which places that drew lines in the last scan draw none stops
// before any lookup; fails_when=Google sends empty tiles for the places while the control tile
// still draws, and the scan writes them as bare; why_new=only the control tile was checked;
// seam=none; no_claim=the share of lost places a real change of coverage reaches.
test('places that lost every line since the last scan stop the scan', () => {
  const places = [
    place('airport:tallinn', TALLINN),
    place('airport:tartu', TARTU),
    place('airport:parnu', PARNU),
  ];
  const last = {
    version: 1 as const,
    measured: '2026-12',
    zoom: 10,
    places: Object.fromEntries(places.map((s) => [s.placeKey, [24, 5, 7] as const])),
  };
  const none = new Map(places.map((s) => [s.placeKey, 0]));
  expect(() => {
    checkLostLines(places, none, last, 10);
  }).toThrow('3 of 3 places');
  expect(() => {
    checkLostLines(places, none, { ...last, zoom: 11 }, 10);
  }).not.toThrow();
  const oneLost = new Map([...none].map(([key], i) => [key, i === 0 ? 0 : 4]));
  expect(() => {
    checkLostLines(places, oneLost, last, 10);
  }).not.toThrow();
});
