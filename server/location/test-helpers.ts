import type { LatLng } from '../../shared/score.ts';
import { seededRng } from '../maps/rng.ts';
import { createLocationService, type LocationService } from './service.ts';

/** What the Street View metadata double answers for one lookup; a thrown error is a dead network. */
export type MetadataAnswer = (probe: LatLng, lookup: number) => Record<string, unknown>;

export function panoAt(pos: LatLng, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: 'OK',
    pano_id: `pano-${pos.lat.toFixed(4)},${pos.lng.toFixed(4)}`,
    copyright: '© Google',
    location: { lat: pos.lat, lng: pos.lng },
    ...extra,
  };
}

/**
 * A metadata fetch double. A search lookup (`source=google`) is recorded and answered by
 * `answer`; the outdoor check that follows a find gets the panorama found at that spot back, so
 * every panorama the double hands out stands outdoors.
 */
export function metadataDouble(answer: MetadataAnswer): {
  fetchImpl: (url: string) => Promise<Response>;
  requests: { probe: LatLng; radius: number }[];
} {
  const requests: { probe: LatLng; radius: number }[] = [];
  const found = new Map<string, Record<string, unknown>>();
  const fetchImpl = (url: string): Promise<Response> => {
    const params = new URL(url).searchParams;
    const location = params.get('location') ?? '';
    const [lat = 0, lng = 0] = location.split(',').map(Number);
    let body: Record<string, unknown>;
    if (params.get('source') === 'outdoor') {
      body = found.get(location) ?? { status: 'ZERO_RESULTS' };
    } else {
      const probe = { lat, lng };
      requests.push({ probe, radius: Number(params.get('radius')) });
      body = answer(probe, requests.length);
      const at = body.location as LatLng | undefined;
      if (at) found.set(`${at.lat.toFixed(6)},${at.lng.toFixed(6)}`, body);
    }
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  };
  return { fetchImpl, requests };
}

/**
 * A location service over a metadata double. By default every lookup finds a panorama exactly
 * at the probe, so a round is found at the first attempt and shows where the sampler aimed.
 */
export function serviceWithDouble(
  opts: {
    seed?: number;
    answer?: MetadataAnswer;
  } = {},
): { svc: LocationService; requests: { probe: LatLng; radius: number }[] } {
  const { fetchImpl, requests } = metadataDouble(opts.answer ?? ((probe) => panoAt(probe)));
  const svc = createLocationService({
    serverKey: 'test-key',
    rng: seededRng(opts.seed ?? 1),
    fetchImpl,
  });
  return { svc, requests };
}
