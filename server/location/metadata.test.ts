import { expect, test } from 'bun:test';
import { OUTDOOR_CHECK_RADIUS_M, createMetadataClient } from './metadata.ts';
import { panoAt } from './test-helpers.ts';

// Value: protects=the counter the sampling tool reads counts every request sent, the second try of a lookup included; fails_when=a lookup Google answered at the second try counts once and the tool reports less traffic than it sent;
// why_new=the counter stood before the retry, and the metadata client had no test of its own; seam=none; no_claim=real Google answers (fetch double)
test('a lookup that is sent twice counts as two requests', async () => {
  let sent = 0;
  const client = createMetadataClient({
    serverKey: 'test-key',
    fetchImpl: () => {
      sent += 1;
      const body = JSON.stringify(panoAt({ lat: 1, lng: 2 }));
      return Promise.resolve(new Response(body, { status: sent === 1 ? 500 : 200 }));
    },
  });
  expect(await client.find({ lat: 1, lng: 2 }, 100)).toMatchObject({ lat: 1, lng: 2 });
  expect(await client.find({ lat: 1, lng: 2 }, 100)).toMatchObject({ lat: 1, lng: 2 });
  // Each find is a search and an outdoor check; the first search was sent twice.
  expect(client.lookupCount()).toBe(5);
});

/** A client whose search finds `found` and whose outdoor check at its spot answers `outdoors`. */
function twoStepClient(found: Record<string, unknown>, outdoors: Record<string, unknown>) {
  const sent: URLSearchParams[] = [];
  const client = createMetadataClient({
    serverKey: 'test-key',
    fetchImpl: (url) => {
      const params = new URL(url).searchParams;
      sent.push(params);
      const body = params.get('source') === 'outdoor' ? outdoors : found;
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    },
  });
  return { client, sent };
}

// Value: protects=a round searches Google's own panoramas, so a user upload beside an official
// panorama no longer hides it; fails_when=the search goes back to source=outdoor and the Vatican
// and Abu Dhabi find nothing again; why_new=find asked source=outdoor only; seam=none;
// no_claim=real Google answers (fetch double).
test('find searches official panoramas, then checks the one found outdoors at its own spot', async () => {
  const pano = panoAt({ lat: 41.9031, lng: 12.4535 });
  const { client, sent } = twoStepClient(pano, pano);
  expect(await client.find({ lat: 41.903, lng: 12.454 }, 400)).toMatchObject({ lat: 41.9031 });
  expect(sent.map((p) => [p.get('source'), p.get('location'), p.get('radius')])).toEqual([
    ['google', '41.903000,12.454000', '400'],
    ['outdoor', '41.903100,12.453500', String(OUTDOOR_CHECK_RADIUS_M)],
  ]);
});

/**
 * A client whose search finds `found`, whose outdoor check at its spot answers `atSpot`, whose
 * outdoor search at the point itself answers `atPoint`, and whose official search at the spot of
 * a street panorama answers `officialAtStreet` (that street panorama itself unless told).
 */
function indoorClient(
  found: Record<string, unknown>,
  atSpot: Record<string, unknown>,
  atPoint: Record<string, unknown>,
  officialAtStreet: Record<string, unknown> = atPoint,
) {
  return createMetadataClient({
    serverKey: 'test-key',
    fetchImpl: (url) => {
      const params = new URL(url).searchParams;
      const outdoor = params.get('source') === 'outdoor';
      const check = params.get('radius') === String(OUTDOOR_CHECK_RADIUS_M);
      const official = check ? officialAtStreet : found;
      const body = outdoor ? (check ? atSpot : atPoint) : official;
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    },
  });
}

// Value: protects=an official indoor panorama never becomes a round; fails_when=the outdoor check
// is dropped or accepts any panorama at the spot, and a round opens inside the Taj Mahal;
// why_new=source=google also returns indoor panoramas, which source=outdoor never did; seam=none;
// no_claim=real Google answers (fetch double).
test('find drops an official panorama the outdoor search does not know at its spot', async () => {
  const indoor = panoAt({ lat: 27.175, lng: 78.042 }, { pano_id: 'inside' });
  const outside = panoAt({ lat: 27.175, lng: 78.042 }, { pano_id: 'street' });
  const upload = panoAt({ lat: 27.176, lng: 78.043 }, { copyright: '© A. Tourist' });
  const none = { status: 'ZERO_RESULTS' };
  const at = indoor.location as never;
  expect(await indoorClient(indoor, none, none).find(at, 50)).toBeNull();
  expect(await indoorClient(indoor, outside, upload).find(at, 50)).toBeNull();
});

// Value: protects=an official street panorama in the search radius still makes the round when an
// indoor one stands nearer the point; fails_when=find gives up after the outdoor check and an
// airport whose terminal is nearer than its road loses its rounds; why_new=the search for
// official panoramas snaps to the nearest one, indoors too; seam=none; no_claim=real Google
// answers (fetch double).
test('an indoor panorama nearer the point gives way to an official street panorama', async () => {
  const indoor = panoAt({ lat: 51.47, lng: -0.454 }, { pano_id: 'terminal' });
  const street = panoAt({ lat: 51.471, lng: -0.452 }, { pano_id: 'road' });
  const found = await indoorClient(indoor, { status: 'ZERO_RESULTS' }, street).find(
    { lat: 51.4705, lng: -0.453 },
    500,
  );
  expect(found?.panoId).toBe('road');
});

// Value: protects=a user upload never makes a round when an indoor panorama sends find to the
// outdoor search, whatever its credit line says; fails_when=the outdoor search's answer passes on
// a copyright naming Google and a round opens on a photo by "Consultant Google Maps";
// why_new=the fallback kept only the copyright test; seam=none; no_claim=real Google answers.
test('a user upload credited to a Google name never stands in for an indoor panorama', async () => {
  const indoor = panoAt({ lat: 51.47, lng: -0.454 }, { pano_id: 'terminal' });
  const upload = panoAt(
    { lat: 51.471, lng: -0.452 },
    { pano_id: 'upload', copyright: '© Consultant Google Maps' },
  );
  const point = { lat: 51.4705, lng: -0.453 };
  const none = { status: 'ZERO_RESULTS' };
  expect(await indoorClient(indoor, none, upload, none).find(point, 500)).toBeNull();
  expect(await indoorClient(indoor, none, upload, indoor).find(point, 500)).toBeNull();
});

// Value: protects=find tells its caller which lookups never reached Google, so the place scan
// sends them again instead of writing a miss; fails_when=a dropped connection reads as "no
// panorama" and a flaky network pushes places under the bar; why_new=find gave null for both;
// seam=none; no_claim=real network errors (fetch double).
test('find reports a lookup that never reached Google, and not a miss', async () => {
  let offline = true;
  const client = createMetadataClient({
    serverKey: 'test-key',
    fetchImpl: () =>
      offline
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(Response.json({ status: 'ZERO_RESULTS' })),
  });
  let unreached = 0;
  const count = () => {
    unreached += 1;
  };
  expect(await client.find({ lat: 1, lng: 2 }, 100, count)).toBeNull();
  expect(unreached).toBe(1);
  offline = false;
  expect(await client.find({ lat: 1, lng: 2 }, 100, count)).toBeNull();
  expect(unreached).toBe(1);
});

// Value: protects=an outdoor check that keeps failing ends the search with GEO_GOOGLE_UNREACHABLE
// while the search itself works; fails_when=each working search resets the failure count and a
// round burns its 90 attempts, or a scan writes zero coverage for France; why_new=the outdoor
// check is a second request whose failures the search's success hid; seam=none; no_claim=real
// network errors (fetch double).
test('an outdoor check that keeps failing ends the search though the search works', async () => {
  const pano = panoAt({ lat: 48.85, lng: 2.35 });
  const client = createMetadataClient({
    serverKey: 'test-key',
    fetchImpl: (url) =>
      new URL(url).searchParams.get('source') === 'outdoor'
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(new Response(JSON.stringify(pano), { status: 200 })),
  });
  const outcomes: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    outcomes.push(
      await client.find({ lat: 48.85, lng: 2.35 }, 100).then(
        (fix) => (fix ? 'found' : 'miss'),
        (err: unknown) => (err as { code?: string }).code ?? 'error',
      ),
    );
  }
  expect(outcomes).toEqual(['miss', 'miss', 'GEO_GOOGLE_UNREACHABLE']);
});

// Value: protects=a server error of the metadata service is tried again and, when it lasts, stops
// the search instead of reading as "no panorama"; fails_when=a coverage scan during an outage
// records zero finds for France and the lobby loses the country; why_new=every status but OK was a
// miss; seam=none; no_claim=real Google answers (fetch double).
test('a metadata server error is retried and never counts as a miss for long', async () => {
  let failing = 1;
  const client = createMetadataClient({
    serverKey: 'test-key',
    fetchImpl: () => {
      const failed = failing > 0;
      failing -= 1;
      const body = failed ? { status: 'UNKNOWN_ERROR' } : panoAt({ lat: 1, lng: 2 });
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    },
  });
  expect(await client.find({ lat: 1, lng: 2 }, 100)).toMatchObject({ lat: 1, lng: 2 });
  failing = Infinity;
  const outcomes: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    outcomes.push(
      await client.find({ lat: 1, lng: 2 }, 100).then(
        (fix) => (fix ? 'found' : 'miss'),
        () => 'stopped',
      ),
    );
  }
  expect(outcomes).toEqual(['miss', 'miss', 'stopped']);
});

// Value: protects=a network failure of the outdoor check is a miss, never a found panorama and
// never a crash; fails_when=the check's null is read as "outdoors" and an unverified (maybe
// indoor) panorama becomes a round; why_new=the check is a second request with its own failure
// path; seam=none; no_claim=real Google answers (fetch double).
test('find gives no panorama when the outdoor check cannot reach Google', async () => {
  const pano = panoAt({ lat: 1, lng: 2 });
  const client = createMetadataClient({
    serverKey: 'test-key',
    fetchImpl: (url) =>
      new URL(url).searchParams.get('source') === 'outdoor'
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(new Response(JSON.stringify(pano), { status: 200 })),
  });
  expect(await client.find({ lat: 1, lng: 2 }, 100)).toBeNull();
});

// Value: protects=the bots' road walk still sees user uploads: query asks source=outdoor;
// fails_when=query switches to source=google and the bots lose the uploaded streets;
// why_new=find changed the source next to it; seam=none; no_claim=real Google answers.
test('query keeps asking the outdoor source', async () => {
  const { client, sent } = twoStepClient(panoAt({ lat: 1, lng: 2 }), panoAt({ lat: 1, lng: 2 }));
  await client.query(1, 2, 300);
  expect(sent.map((p) => p.get('source'))).toEqual(['outdoor']);
});
