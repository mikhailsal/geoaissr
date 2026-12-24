import { expect, test } from 'bun:test';
import { RevisitUnavailable, type Revisit } from '../engine/types.ts';
import { createFakeLocationService, createLocationService, type FetchLike } from '../location.ts';
import { countryForIso } from '../maps/countries.ts';

const opening = { heading: 137.1, pitch: 0, horizontalFov: 90 };
const view: Revisit = {
  panoId: 'same+id=',
  lat: 48.8566,
  lng: 2.3522,
  countryId: countryForIso('FR').id,
  countryNameRu: 'Франция',
  fakeSceneIndex: 1,
  opening,
};
const found = {
  status: 'OK',
  pano_id: view.panoId,
  location: { lat: view.lat, lng: view.lng },
  copyright: '© Google',
};
const request = { map: 'dejavu', region: 'europe', excludeCountryIds: [view.countryId] } as const;
function prepare(fetchImpl: FetchLike) {
  const service = createLocationService({ serverKey: 'test', fetchImpl });
  return service.prepareRoundLocation({ ...request, revisit: view });
}

// Value: protects=exact panorama and place; fails_when=nearby imagery replaces a missing view;
// no_claim=synthetic Metadata responses, not provider availability.
test('revisit queries only by panorama ID, never by coordinates or a fresh country roll', async () => {
  const calls: URLSearchParams[] = [];
  const target = await prepare((url) => {
    calls.push(new URL(url).searchParams);
    return Promise.resolve(Response.json(found));
  });
  expect(target).toEqual({ ...view, map: 'dejavu', region: 'europe' });
  expect(calls).toHaveLength(1);
  expect(calls[0]?.get('pano')).toBe(view.panoId);
  expect(calls[0]?.has('location')).toBe(false);
  expect(calls[0]?.has('radius')).toBe(false);
  for (const data of [
    { status: 'NOT_FOUND' },
    { status: 'ZERO_RESULTS' },
    { ...found, pano_id: 'neighbor' },
    { ...found, location: { ...found.location, lat: view.lat + 0.000001 } },
  ]) {
    const error = await prepare(() => Promise.resolve(Response.json(data))).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(RevisitUnavailable);
  }
});

test('quota, credentials, malformed replies and outages must not consume a candidate', async () => {
  const cases: [FetchLike, string][] = [
    [() => Promise.resolve(Response.json({ status: 'REQUEST_DENIED' })), 'GEO_GOOGLE_KEY_DENIED'],
    [() => Promise.resolve(new Response(null, { status: 429 })), 'GEO_GOOGLE_QUOTA'],
    [() => Promise.resolve(Response.json({ status: 'OK' })), 'GEO_GOOGLE_UNREACHABLE'],
    [() => Promise.reject(new Error('offline')), 'GEO_GOOGLE_UNREACHABLE'],
  ];
  for (const [fetchImpl, code] of cases) {
    const error = await prepare(fetchImpl).catch((e: unknown) => e);
    expect(error).toMatchObject({ code });
    expect(error).not.toBeInstanceOf(RevisitUnavailable);
  }
});

test('fake replay restores the saved scene without advancing the fake draw or inventing a replacement', async () => {
  const fake = createFakeLocationService();
  const revisit = { ...view, panoId: 'fake-paris' };
  expect(await fake.prepareRoundLocation({ ...request, revisit })).toMatchObject(revisit);
  for (const invalid of [
    { ...revisit, fakeSceneIndex: 0 },
    { ...revisit, panoId: 'fake-gone' },
    view,
  ]) {
    const error = await fake
      .prepareRoundLocation({ ...request, revisit: invalid })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RevisitUnavailable);
  }
  const first = await fake.prepareRoundLocation({
    map: 'standard',
    region: 'world',
    excludeCountryIds: [],
  });
  expect(first.panoId).toBe('fake-moscow');
});
