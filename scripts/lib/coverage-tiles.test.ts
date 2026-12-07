import { expect, test } from 'bun:test';
import sharp from 'sharp';
import { haversineDistanceKm } from '../../shared/score.ts';
import {
  TILE_SIZE,
  createPacer,
  isLinePixel,
  openCoverageTiles,
  pixelCentre,
  readTilePixels,
  tileOf,
  tilesAround,
} from './coverage-tiles.ts';

// Value: protects=a pixel of a tile maps back to the place it shows, and the tiles of a place
// are found on both sides of the 180th meridian; fails_when=the line pixels of Tallinn are
// counted for a place kilometres away, or the airports of Fiji read half of their tiles;
// why_new=the tile math is new; seam=none; no_claim=what Google draws (math only).
test('tile pixels map back to their place, across the 180th meridian too', () => {
  const tallinn = { lat: 59.437, lng: 24.745 };
  const tile = tileOf(tallinn, 10);
  expect(tile).toEqual({ z: 10, x: 582, y: 300 });
  const centres = Array.from({ length: TILE_SIZE * TILE_SIZE }, (_, i) => pixelCentre(tile, i));
  const nearest = Math.min(...centres.map((pos) => haversineDistanceKm(pos, tallinn)));
  // A pixel of zoom 10 is 153 m wide at the equator, 78 m at Tallinn.
  expect(nearest).toBeLessThan(0.06);
  const fiji = tilesAround({ lat: -17.0, lng: 179.98 }, 5, 10);
  expect(new Set(fiji.map((t) => t.x))).toEqual(new Set([1023, 0]));
  expect(tilesAround(tallinn, 5, 10).length).toBeLessThanOrEqual(4);
});

// Value: protects=only street lines count, photospheres and faint edges do not;
// fails_when=a user photosphere in the desert marks an airport as covered, or a restyled
// layer is read as no coverage anywhere; why_new=the colour test is new; seam=readTilePixels;
// no_claim=that Google keeps these colours (the scan fails when no line colour shows up).
test('a coverage tile counts street lines, not photospheres', async () => {
  // Colours read from real tiles of the layer: a line, its edge, a faint edge, a photosphere.
  expect(isLinePixel(84, 159, 185, 128)).toBe(true);
  expect(isLinePixel(84, 159, 181, 96)).toBe(true);
  expect(isLinePixel(96, 159, 189, 8)).toBe(false);
  expect(isLinePixel(24, 159, 175, 187)).toBe(false);
  expect(isLinePixel(201, 239, 247, 103)).toBe(false);
  const raw = Buffer.alloc(TILE_SIZE * TILE_SIZE * 4);
  raw.set([84, 159, 185, 128], (3 * TILE_SIZE + 5) * 4);
  raw.set([24, 159, 175, 187], (7 * TILE_SIZE + 9) * 4);
  const png = await sharp(raw, { raw: { width: TILE_SIZE, height: TILE_SIZE, channels: 4 } })
    .png()
    .toBuffer();
  expect(await readTilePixels(new Uint8Array(png))).toEqual({
    lines: [3 * TILE_SIZE + 5],
    others: 1,
  });
});

// Value: protects=the session asks for the coverage layer alone, and a key without the Map
// Tiles API is explained instead of reported as a bare 403; fails_when=the scan reads painted
// road maps, or the maintainer gets "HTTP 403" without the fix; why_new=the client is new;
// seam=none; no_claim=Google's real answers (fetch double).
test('the tile client asks for the coverage overlay and explains a refused key', async () => {
  const bodies: unknown[] = [];
  const urls: string[] = [];
  const ok = await openCoverageTiles({
    serverKey: 'k',
    fetchImpl: (url, init) => {
      urls.push(url);
      if (url.includes('createSession')) {
        bodies.push(JSON.parse(typeof init?.body === 'string' ? init.body : ''));
        return Promise.resolve(Response.json({ session: 's1' }));
      }
      return Promise.resolve(new Response(new Uint8Array([1, 2])));
    },
  });
  expect(await ok({ z: 10, x: 582, y: 300 })).toEqual(new Uint8Array([1, 2]));
  expect(bodies[0]).toMatchObject({ layerTypes: ['layerStreetview'], overlay: true });
  expect(urls[1]).toBe('https://tile.googleapis.com/v1/2dtiles/10/582/300?session=s1&key=k');
  const refused = await openCoverageTiles({
    serverKey: 'k',
    fetchImpl: () => Promise.resolve(new Response('denied', { status: 403 })),
  }).then(
    () => null,
    (e: unknown) => e,
  );
  expect(String(refused)).toContain('Enable the Map Tiles API');
});

// Value: protects=the server key never reaches the terminal when a tile request fails on the
// way; fails_when=the raw fetch error is rethrown and printed with its path, the request URL
// with key= in it; why_new=Bun's fetch errors carry the URL; seam=none; no_claim=what Google
// writes in its own error bodies.
test('a tile request that never arrives fails without the key', async () => {
  const offline = Object.assign(new TypeError('Unable to connect'), {
    path: 'https://tile.googleapis.com/v1/createSession?key=secret-key',
  });
  const failed: unknown = await openCoverageTiles({
    serverKey: 'secret-key',
    fetchImpl: () => Promise.reject(offline),
  }).then(
    () => null,
    (e: unknown) => e,
  );
  expect(failed).toBeInstanceOf(Error);
  expect(Bun.inspect(failed)).toContain('Unable to connect');
  expect(Bun.inspect(failed)).not.toContain('secret-key');
});

// Value: protects=the key and the session token stay out of a transport error whose own message
// quotes the request URL; fails_when=a runtime writes the URL into the message and the scan prints
// key= and session= to the terminal; why_new=only the error's path was dropped, the message
// passed as it came; seam=none; no_claim=which runtimes quote the URL (Bun 1.4.2 does not).
test('a transport error that quotes the request URL names neither the key nor the session', async () => {
  const key = 'k/ey+1';
  const quoting = (url: string) => Promise.reject(new Error(`connect failed: ${url}`));
  const session = await openCoverageTiles({ serverKey: key, fetchImpl: quoting }).then(
    () => '',
    (e: unknown) => String(e),
  );
  const readTile = await openCoverageTiles({
    serverKey: key,
    fetchImpl: (url) =>
      url.includes('createSession')
        ? Promise.resolve(Response.json({ session: 's-77' }))
        : quoting(url),
  });
  const tile = await readTile({ z: 10, x: 1, y: 2 }).then(
    () => '',
    (e: unknown) => String(e),
  );
  for (const text of [session, tile]) {
    expect(text).toContain('connect failed');
    for (const secret of [key, encodeURIComponent(key), 's-77']) expect(text).not.toContain(secret);
  }
});

// Value: protects=the server key and the session token never reach the terminal when Google's
// answer to a failed tile repeats the request URL; fails_when=the error body is printed as it
// came, the key raw or URL-encoded and the session token in it; why_new=the error text carried
// the body unchanged; seam=none; no_claim=whether Google itself echoes URLs (a proxy on the way
// may), nor a key cut in half by the 300-character cap.
test('a failed tile request repeats no key or session token from the answer', async () => {
  const serverKey = 'secret/key+1';
  const echo = `${'x'.repeat(200)} 2dtiles/10/1/2?session=sess-token&key=${encodeURIComponent(serverKey)} raw=${serverKey}`;
  const readTile = await openCoverageTiles({
    serverKey,
    fetchImpl: (url) =>
      Promise.resolve(
        url.includes('createSession')
          ? new Response(JSON.stringify({ session: 'sess-token' }), { status: 200 })
          : new Response(echo, { status: 403 }),
      ),
  });
  const failed = await readTile({ z: 10, x: 1, y: 2 }).then(
    () => null,
    (e: unknown) => e,
  );
  const text = Bun.inspect(failed);
  expect(text).toContain('HTTP 403');
  for (const secret of ['secret', 'sess-token', encodeURIComponent(serverKey)]) {
    expect(text).not.toContain(secret);
  }
});

// Value: protects=the key and the session token stay out of the error when an answer's body breaks
// off or does not parse; fails_when=the body read or the JSON parse is left to throw as it came:
// Bun's error for a body cut on the way carries the request URL as its path, and a parse error
// quotes the body; why_new=only the request itself was redacted, not the reading of its answer;
// seam=none; no_claim=how often a connection drops in the middle of a tile.
test('a tile body cut off on the way or a session answer that does not parse hides the key', async () => {
  const serverKey = 'AIzaSecret1';
  const brokenSession = await openCoverageTiles({
    serverKey,
    fetchImpl: () => Promise.resolve(new Response(`{"session": ${serverKey}`)),
  }).then(
    () => null,
    (e: unknown) => e,
  );
  const cut = (url: string) =>
    new Response(
      new ReadableStream({
        pull: (c) => {
          c.error(Object.assign(new Error('The socket connection was closed'), { path: url }));
        },
      }),
    );
  const readTile = await openCoverageTiles({
    serverKey,
    fetchImpl: (url) =>
      Promise.resolve(
        url.includes('createSession') ? Response.json({ session: 'sess-token' }) : cut(url),
      ),
  });
  const brokenTile = await readTile({ z: 10, x: 1, y: 2 }).then(
    () => null,
    (e: unknown) => e,
  );
  expect(String(brokenSession)).toContain('Map Tiles session: JSON Parse error');
  expect(String(brokenTile)).toContain('Tile 10/1/2: The socket connection was closed');
  for (const failed of [brokenSession, brokenTile]) {
    expect(failed).toBeInstanceOf(Error);
    for (const secret of [serverKey, 'sess-token'])
      expect(Bun.inspect(failed)).not.toContain(secret);
  }
});

// Value: protects=the scan stays under Google's per-minute limits; fails_when=calls go out
// all at once and the metadata service answers 429 in the middle of a scan; why_new=the pacer
// is new; seam=none; no_claim=real time (clock double).
test('the pacer spaces calls out evenly', async () => {
  let clock = 0;
  const waits: number[] = [];
  const pace = createPacer(
    10,
    () => clock,
    (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  );
  await Promise.all([pace(), pace(), pace()]);
  expect(waits).toEqual([100, 200]);
  clock = 1000;
  await pace();
  expect(waits).toEqual([100, 200]);
});

// Value: protects=a spent tile quota or a refused key in the middle of a scan says what to do;
// fails_when=a 429 or 403 on a tile after the session opened reads as a bare HTTP error;
// why_new=the existing test covers a refused session only; seam=none; no_claim=retry timing.
test('a tile answered 429 or 403 after the session opened explains the fix', async () => {
  for (const [status, hint] of [
    [429, 'Run the scan again tomorrow'],
    [403, 'Enable the Map Tiles API'],
  ] as const) {
    const readTile = await openCoverageTiles({
      serverKey: 'k',
      fetchImpl: (url) =>
        Promise.resolve(
          url.includes('createSession')
            ? Response.json({ session: 's1' })
            : new Response('limit', { status }),
        ),
    });
    const failed = await readTile({ z: 10, x: 1, y: 2 }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(String(failed)).toContain(`Tile 10/1/2: HTTP ${String(status)}`);
    expect(String(failed)).toContain(hint);
  }
});

// Value: protects=a tile that Google answers with a 5xx is asked for again once, and a lasting 5xx
// stops the scan with its status; fails_when=a passing 5xx fails the half-hour scan, the retry is
// dropped, or a lasting 5xx is read as a tile; why_new=the retry only has the no-answer test;
// seam=none; no_claim=retry timing or backoff (fetch double).
test('a tile answered 5xx is asked for again once, then the scan stops', async () => {
  let tileCalls = 0;
  let lasting = false;
  const readTile = await openCoverageTiles({
    serverKey: 'k',
    fetchImpl: (url) => {
      if (url.includes('createSession')) return Promise.resolve(Response.json({ session: 's1' }));
      tileCalls += 1;
      return Promise.resolve(
        lasting || tileCalls === 1
          ? new Response('busy', { status: 503 })
          : new Response(new Uint8Array([7])),
      );
    },
  });
  expect(await readTile({ z: 10, x: 1, y: 2 })).toEqual(new Uint8Array([7]));
  expect(tileCalls).toBe(2);
  lasting = true;
  const failed = await readTile({ z: 10, x: 1, y: 2 }).then(
    () => null,
    (e: unknown) => e,
  );
  expect(String(failed)).toContain('HTTP 503');
});

// Value: protects=an answer to the session request without a token stops the scan before any tile;
// fails_when=the tiles are asked for with session=undefined and every one fails as a bare 400;
// why_new=the session tests cover refused keys only; seam=none; no_claim=Google's real answers.
test('a session answer without a token stops the scan', async () => {
  const failed = await openCoverageTiles({
    serverKey: 'k',
    fetchImpl: () => Promise.resolve(Response.json({})),
  }).then(
    () => null,
    (e: unknown) => e,
  );
  expect(String(failed)).toContain('holds no session token');
});

// Value: protects=a place at the poles or beyond the Mercator limit reads real tiles, never a row
// outside the grid; fails_when=a latitude of 89 gives a negative or too large row;
// why_new=the tile tests use mid latitudes only; seam=none; no_claim=what Google draws there.
test('tiles of a place near the poles stay inside the grid', () => {
  expect(tileOf({ lat: 89.9, lng: 0 }, 10).y).toBe(0);
  expect(tileOf({ lat: -89.9, lng: 0 }, 10).y).toBe(1023);
  const around = tilesAround({ lat: 84.9, lng: -179.99 }, 50, 8);
  expect(around.length).toBeGreaterThan(0);
  for (const t of around) {
    expect(t.y).toBeGreaterThanOrEqual(0);
    expect(t.y).toBeLessThan(256);
    expect(t.x).toBeGreaterThanOrEqual(0);
    expect(t.x).toBeLessThan(256);
  }
});
