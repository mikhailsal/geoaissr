import type { LatLng } from '../../shared/score.ts';
import { GeoError } from '../errors.ts';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface SvMetadataResponse {
  status: string;
  pano_id?: string;
  copyright?: string;
  location?: { lat: number; lng: number };
  /** Month the panorama was shot, `YYYY-MM`. Absent for some panoramas. */
  date?: string;
  error_message?: string;
}

/** A panorama a round can start at. */
export interface PanoFix extends LatLng {
  panoId: string;
  /** Year the panorama was shot, or null when Google does not say. */
  year: number | null;
}

/** After this many lookups in a row that never reached Google, the round is given up. */
export const MAX_TRANSPORT_FAILURES = 3;

/**
 * `google`: official panoramas only, indoor ones too. `outdoor`: outdoor panoramas only, user
 * uploads too. The service refuses both at once.
 */
type MetadataSource = 'google' | 'outdoor';

/** The outdoor search at a panorama's own spot finds that panorama when it stands outdoors. */
export const OUTDOOR_CHECK_RADIUS_M = 5;

async function fetchMetadataWithRetry(
  url: string,
  fetchImpl: FetchLike,
): Promise<SvMetadataResponse> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(5_000) });
      if (res.status === 401 || res.status === 403) {
        throw new GeoError({
          code: 'GEO_GOOGLE_KEY_DENIED',
          causeDetail: `Google Street View Metadata API returned HTTP ${res.status}`,
        });
      }
      if (res.status === 429) {
        throw new GeoError({
          code: 'GEO_GOOGLE_QUOTA',
          causeDetail: 'Google Street View Metadata API returned HTTP 429',
        });
      }
      if (res.status >= 500) {
        lastError = new Error(`HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as SvMetadataResponse;
      // Google's server error: the same request may succeed when sent again. It is not "no
      // panorama here", so it never counts as a miss of a round or of a coverage scan.
      if (data.status === 'UNKNOWN_ERROR') {
        lastError = new Error('Street View Metadata UNKNOWN_ERROR');
        continue;
      }
      return data;
    } catch (err) {
      if (err instanceof GeoError) throw err;
      lastError = err;
    }
  }
  throw new Error(
    lastError instanceof Error ? lastError.message : 'Street View metadata request failed',
  );
}

function parseYear(date: string | undefined): number | null {
  const year = Number((date ?? '').slice(0, 4));
  return Number.isInteger(year) && year > 2000 ? year : null;
}

/** Keeps only an official Google panorama with a usable position. */
export function validateMetadataPayload(data: SvMetadataResponse): PanoFix | null {
  if (data.status === 'REQUEST_DENIED') {
    throw new GeoError({
      code: 'GEO_GOOGLE_KEY_DENIED',
      causeDetail: data.error_message ?? 'Street View Metadata REQUEST_DENIED',
    });
  }
  if (data.status === 'OVER_DAILY_LIMIT' || data.status === 'OVER_QUERY_LIMIT') {
    throw new GeoError({
      code: 'GEO_GOOGLE_QUOTA',
      causeDetail: data.error_message ?? `Street View Metadata ${data.status}`,
    });
  }
  if (data.status !== 'OK' || !data.pano_id || !data.location) {
    return null;
  }
  if (!Number.isFinite(data.location.lat) || !Number.isFinite(data.location.lng)) {
    return null;
  }
  if (typeof data.copyright !== 'string' || !/google/i.test(data.copyright)) {
    return null;
  }
  return {
    panoId: data.pano_id,
    lat: data.location.lat,
    lng: data.location.lng,
    year: parseYear(data.date),
  };
}

/** One lookup of a client: null when it never reached Google, which `onUnreached` hears of. */
type Lookup = (
  source: MetadataSource,
  pos: LatLng,
  radiusM: number,
  onUnreached: (() => void) | undefined,
) => Promise<SvMetadataResponse | null>;

/** The `find` of a metadata client, over the client's own lookup. */
async function findOfficialOutdoor(
  lookup: Lookup,
  pos: LatLng,
  radiusM: number,
  onUnreached?: () => void,
): Promise<PanoFix | null> {
  // `outdoor` alone returns the nearest outdoor panorama, often a user upload that hides an
  // official one beside it (every lookup at the Vatican); `google` sees through those but may
  // return an indoor panorama, which the outdoor search does not know at the same spot.
  const raw = await lookup('google', pos, radiusM, onUnreached);
  const fix = raw && validateMetadataPayload(raw);
  if (!fix) return null;
  const check = await lookup('outdoor', fix, OUTDOOR_CHECK_RADIUS_M, onUnreached);
  if (!check) return null;
  if (validateMetadataPayload(check)?.panoId === fix.panoId) return fix;
  // Indoors: a street panorama of the point may still be there (an airport's terminal stands
  // nearer than its road). The outdoor search finds it, user uploads too, and an upload's
  // credit line may name Google: only Google's own search at its spot vouches for it.
  const street = await lookup('outdoor', pos, radiusM, onUnreached);
  const streetFix = street && validateMetadataPayload(street);
  if (!streetFix) return null;
  const official = await lookup('google', streetFix, OUTDOOR_CHECK_RADIUS_M, onUnreached);
  if (!official) return null;
  return validateMetadataPayload(official)?.panoId === streetFix.panoId ? streetFix : null;
}

/** By-ID lookups never search around the archived coordinates. Only an explicit miss can
 * discard a candidate: a malformed response or broken connection must remain retryable. */
async function exactPanorama(panoId: string, key: string, fetchImpl: FetchLike) {
  const params = new URLSearchParams({ pano: panoId, key });
  const url = `https://maps.googleapis.com/maps/api/streetview/metadata?${params.toString()}`;
  const data = await fetchMetadataWithRetry(url, fetchImpl).catch((err: unknown) => {
    if (err instanceof GeoError) throw err;
    throw new GeoError({
      code: 'GEO_GOOGLE_UNREACHABLE',
      causeDetail: 'Street View metadata unavailable',
    });
  });
  if (data.status === 'ZERO_RESULTS' || data.status === 'NOT_FOUND') return null;
  const fix = validateMetadataPayload(data);
  if (!fix) {
    throw new GeoError({
      code: 'GEO_GOOGLE_UNREACHABLE',
      causeDetail: 'Invalid Street View panorama metadata',
    });
  }
  return fix.panoId === panoId ? fix : null;
}

export interface MetadataClient {
  byId: (panoId: string) => Promise<PanoFix | null>;
  /**
   * One raw lookup of any outdoor panorama, user uploads included (the bots walk the road with
   * it). Throws when Google could not be reached.
   */
  query: (lat: number, lng: number, radius?: number) => Promise<SvMetadataResponse | null>;
  /**
   * A lookup for the samplers: an official outdoor panorama near a point, or null when there is
   * none. It asks for Google's own panoramas, then asks for an outdoor one at the spot found, so
   * an indoor panorama is dropped; when it is, an outdoor panorama of the point stands in once
   * Google's own search finds it at its spot. A lookup that never reached Google also gives null,
   * until `MAX_TRANSPORT_FAILURES` of one source in a row end the search with
   * `GEO_GOOGLE_UNREACHABLE`; `onUnreached` hears of each such lookup (the place scan sends the
   * find again instead of counting a miss).
   */
  find: (pos: LatLng, radiusM: number, onUnreached?: () => void) => Promise<PanoFix | null>;
  /** Requests sent so far, the second try of a lookup included; for the sampling tool. */
  lookupCount: () => number;
}

export function createMetadataClient(opts: {
  serverKey: string;
  fetchImpl?: FetchLike;
}): MetadataClient {
  const send: FetchLike = opts.fetchImpl ?? ((u, init) => fetch(u, init));
  let requests = 0;
  // Counted where a request leaves: a lookup that is tried twice is two requests.
  const fetchImpl: FetchLike = (u, init) => {
    requests += 1;
    return send(u, init);
  };
  // Counted per source: a search that keeps working must not hide a check that keeps failing.
  const failuresInRow = new Map<MetadataSource, number>();

  function request(
    source: MetadataSource,
    lat: number,
    lng: number,
    radius: number,
  ): Promise<SvMetadataResponse> {
    const params = new URLSearchParams({
      location: `${lat.toFixed(6)},${lng.toFixed(6)}`,
      radius: String(radius),
      source,
      key: opts.serverKey,
    });
    const url = `https://maps.googleapis.com/maps/api/streetview/metadata?${params.toString()}`;
    return fetchMetadataWithRetry(url, fetchImpl);
  }

  function query(lat: number, lng: number, radius = 5000): Promise<SvMetadataResponse> {
    return request('outdoor', lat, lng, radius);
  }

  /** A lookup that never reached Google is null, until too many of them come in a row. */
  async function lookup(
    source: MetadataSource,
    pos: LatLng,
    radiusM: number,
    onUnreached: (() => void) | undefined,
  ): Promise<SvMetadataResponse | null> {
    try {
      const raw = await request(source, pos.lat, pos.lng, radiusM);
      failuresInRow.set(source, 0);
      return raw;
    } catch (err) {
      if (err instanceof GeoError) throw err;
      const failures = (failuresInRow.get(source) ?? 0) + 1;
      failuresInRow.set(source, failures >= MAX_TRANSPORT_FAILURES ? 0 : failures);
      if (failures >= MAX_TRANSPORT_FAILURES) {
        throw new GeoError({
          code: 'GEO_GOOGLE_UNREACHABLE',
          causeDetail: err instanceof Error ? err.message : String(err),
        });
      }
      onUnreached?.();
      return null;
    }
  }

  return {
    query,
    byId: (panoId) => exactPanorama(panoId, opts.serverKey, fetchImpl),
    find: (pos, radiusM, onUnreached) => findOfficialOutdoor(lookup, pos, radiusM, onUnreached),
    lookupCount: () => requests,
  };
}
