import sharp from 'sharp';
import type { FetchLike } from '../../server/location/metadata.ts';
import type { LatLng } from '../../shared/score.ts';

/**
 * Google's Street View coverage layer (the blue lines of Google Maps) read through the Map Tiles
 * API: https://developers.google.com/maps/documentation/tile/session_tokens. Each tile request
 * counts against the project's tile quota (15,000 a day by default, 100,000 a month free of
 * charge); the session request does not. The server key needs the Map Tiles API enabled and
 * allowed in its API restrictions.
 */
const TILES_API = 'https://tile.googleapis.com/v1';
/** Tile requests a project may send a day unless its owner raised the quota. */
export const TILE_DAY_QUOTA = 15_000;
export const TILE_SIZE = 256;
/** Web Mercator stops here; the tiles hold nothing further north or south. */
const MAX_LAT = 85.0511;

export interface TileId {
  z: number;
  x: number;
  y: number;
}

function tileX(lng: number, z: number): number {
  return Math.floor(((lng + 180) / 360) * 2 ** z);
}

function tileY(lat: number, z: number): number {
  const clamped = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const s = Math.sin((clamped * Math.PI) / 180);
  const y = Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z);
  return Math.max(0, Math.min(2 ** z - 1, y));
}

/** The tile of the zoom that holds the point. */
export function tileOf(pos: LatLng, z: number): TileId {
  const n = 2 ** z;
  return { z, x: ((tileX(pos.lng, z) % n) + n) % n, y: tileY(pos.lat, z) };
}

/**
 * The tiles of the zoom that cover a circle around the centre: its bounding box, wrapped across
 * the 180th meridian (the airports of Fiji and Kiribati sit on it).
 */
export function tilesAround(centre: LatLng, km: number, z: number): TileId[] {
  const n = 2 ** z;
  const dLat = km / 111.32;
  const cosLat = Math.max(0.01, Math.cos((centre.lat * Math.PI) / 180));
  const dLng = Math.min(180, km / (111.32 * cosLat));
  const tiles: TileId[] = [];
  const seen = new Set<number>();
  for (let x = tileX(centre.lng - dLng, z); x <= tileX(centre.lng + dLng, z); x += 1) {
    const wrapped = ((x % n) + n) % n;
    if (seen.has(wrapped)) continue;
    seen.add(wrapped);
    for (let y = tileY(centre.lat + dLat, z); y <= tileY(centre.lat - dLat, z); y += 1) {
      tiles.push({ z, x: wrapped, y });
    }
  }
  return tiles;
}

/** The centre of a pixel of a tile, by its index (`row * 256 + column`). */
export function pixelCentre(tile: TileId, index: number): LatLng {
  const n = 2 ** tile.z;
  const gx = (tile.x + ((index % TILE_SIZE) + 0.5) / TILE_SIZE) / n;
  const gy = (tile.y + (Math.floor(index / TILE_SIZE) + 0.5) / TILE_SIZE) / n;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * gy))) * 180) / Math.PI;
  return { lat, lng: gx * 360 - 180 };
}

/**
 * A pixel of a covered street: the layer draws streets in rgb(84, 159, 185) at half opacity, with
 * fainter edges of the same colour. Photospheres are circles of other colours (a dark teal ring
 * around a pale fill); they are single user photos and do not count. Faint edges are left out.
 */
export function isLinePixel(r: number, g: number, b: number, a: number): boolean {
  return a >= 64 && Math.abs(r - 84) <= 16 && Math.abs(g - 159) <= 8 && Math.abs(b - 185) <= 10;
}

/** What a tile holds: its line pixels, and how many other pixels it draws (photospheres). */
export interface TilePixels {
  lines: number[];
  others: number;
}

/** Decodes a coverage tile (PNG with transparency) into its line pixels. */
export async function readTilePixels(png: Uint8Array): Promise<TilePixels> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== TILE_SIZE || info.height !== TILE_SIZE || info.channels !== 4) {
    throw new Error(`Unexpected coverage tile ${info.width}x${info.height}x${info.channels}`);
  }
  const lines: number[] = [];
  let others = 0;
  for (let i = 0; i < TILE_SIZE * TILE_SIZE; i += 1) {
    const at = i * 4;
    const a = data[at + 3] ?? 0;
    if (a === 0) continue;
    if (isLinePixel(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0, a)) lines.push(i);
    else others += 1;
  }
  return { lines, others };
}

/** Text for an error message with each secret cut out, as written and as a URL carries it. */
export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets.filter(Boolean)) {
    out = out.replaceAll(secret, '***').replaceAll(encodeURIComponent(secret), '***');
  }
  return out;
}

async function apiError(res: Response, what: string, secrets: readonly string[]): Promise<Error> {
  // Cut before the cap, or a key that straddles it leaves a part behind.
  const body = redact(await res.text().catch(() => ''), secrets).slice(0, 300);
  if (res.status === 403) {
    return new Error(
      `${what}: HTTP 403. Enable the Map Tiles API in the project of GOOGLE_MAPS_SERVER_KEY and ` +
        `allow it in the key's API restrictions (README, "How to get Google Maps Platform keys"). ${body}`,
    );
  }
  if (res.status === 429) {
    return new Error(
      `${what}: HTTP 429, the tile quota is spent (15,000 tiles a day by default). Run the scan ` +
        `again tomorrow. ${body}`,
    );
  }
  return new Error(`${what}: HTTP ${res.status} ${body}`);
}

/** Sends a request again once when Google answers 5xx or the request never arrives. */
async function fetchTwice(
  fetchImpl: FetchLike,
  url: string,
  secrets: readonly string[],
  init?: RequestInit,
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(15_000) });
      if (res.status < 500) return res;
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
  }
  // The message alone: Bun's fetch error carries the request URL, and with it the key. The
  // message is redacted too: another runtime or a later Bun may quote the URL in it.
  const message = lastError instanceof Error ? lastError.message : 'Map Tiles request failed';
  throw new Error(redact(message, secrets));
}

/**
 * Reads the body of an answer. A body cut off on the way throws an error whose path is the
 * request URL, key included, and a parse error quotes the body: only a new, redacted error leaves.
 */
async function readBody<T>(read: () => Promise<T>, what: string, secrets: readonly string[]) {
  try {
    return await read();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'the answer could not be read';
    throw new Error(`${what}: ${redact(message, secrets)}`);
  }
}

/** Opens a Map Tiles session with the coverage layer alone and returns a tile reader. */
export async function openCoverageTiles(opts: {
  serverKey: string;
  fetchImpl?: FetchLike;
}): Promise<(tile: TileId) => Promise<Uint8Array>> {
  const fetchImpl: FetchLike = opts.fetchImpl ?? ((u, init) => fetch(u, init));
  const key = encodeURIComponent(opts.serverKey);
  const res = await fetchTwice(
    fetchImpl,
    `${TILES_API}/createSession?key=${key}`,
    [opts.serverKey],
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mapType: 'roadmap',
        language: 'en-US',
        region: 'US',
        layerTypes: ['layerStreetview'],
        overlay: true,
        imageFormat: 'png',
      }),
    },
  );
  if (!res.ok) throw await apiError(res, 'Map Tiles session', [opts.serverKey]);
  const answer: unknown = await readBody(() => res.json(), 'Map Tiles session', [opts.serverKey]);
  const { session } = answer as { session?: string };
  if (!session) throw new Error('Map Tiles session: the answer holds no session token');
  return async (tile) => {
    const url = `${TILES_API}/2dtiles/${tile.z}/${tile.x}/${tile.y}?session=${session}&key=${key}`;
    const what = `Tile ${tile.z}/${tile.x}/${tile.y}`;
    const tileRes = await fetchTwice(fetchImpl, url, [opts.serverKey, session]);
    if (!tileRes.ok) throw await apiError(tileRes, what, [opts.serverKey, session]);
    const body = await readBody(() => tileRes.arrayBuffer(), what, [opts.serverKey, session]);
    return new Uint8Array(body);
  };
}

/**
 * Spaces out calls to at most `perSecond`: Google allows 6,000 tile and 6,000 metadata requests a
 * minute per project, and the game itself may be sending lookups with the same key.
 */
export function createPacer(
  perSecond: number,
  now: () => number = () => performance.now(),
  sleep: (ms: number) => Promise<unknown> = (ms) => Bun.sleep(ms),
): () => Promise<void> {
  let next = 0;
  return async () => {
    const t = now();
    const at = Math.max(t, next);
    next = at + 1000 / perSecond;
    if (at > t) await sleep(at - t);
  };
}
