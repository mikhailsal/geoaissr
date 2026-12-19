import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { GeoError } from '../errors.ts';
import { createThumbStore } from '../http/thumbs.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { createBotImageService } from './bot-image-service.ts';

test('bot image service uses in-round cache and reserves static quota before fetch', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-img-'));
  try {
    const quota = createQuotaManager(path.join(dir, 'quota.json'));
    const thumbs = createThumbStore();
    const rawJpg = await sharp({
      create: { width: 640, height: 640, channels: 3, background: { r: 90, g: 120, b: 140 } },
    })
      .jpeg()
      .toBuffer();

    const requestedUrls: string[] = [];
    const svc = createBotImageService({
      serverKey: 'srv-key',
      fakeMode: false,
      quotaManager: quota,
      thumbStore: thumbs,
      fetchImpl: (url) => {
        requestedUrls.push(url);
        return Promise.resolve(new Response(new Uint8Array(rawJpg), { status: 200 }));
      },
    });

    const target = {
      panoId: 'p-cache',
      lat: 50,
      lng: 10,
      countryId: '276',
      countryNameRu: 'Германия',
      map: 'standard' as const,
      region: 'europe' as const,
      fakeSceneIndex: 0,
    };
    await svc.prepareStartViews(target);
    expect(requestedUrls.length).toBe(4);
    expect(requestedUrls[0]).toContain('return_error_code=true');
    expect(quota.getState().staticRequests).toBe(4);

    // Second call for a smaller bot reuses cache without hitting Google or quota again.
    const views = await svc.getObserveViews({ target, size: 256 });
    expect(views.length).toBe(4);
    expect(requestedUrls.length).toBe(4);
    expect(quota.getState().staticRequests).toBe(4);
    const first = views[0];
    expect(first).toBeDefined();
    if (first) {
      const thumbBuf = thumbs.get(first.thumbId);
      const fullBuf = thumbs.get(first.fullId);
      expect(thumbBuf).not.toBeNull();
      expect(fullBuf).not.toBeNull();
      expect(first.fullUrl).toBe(`/thumb/${first.fullId}`);
      if (thumbBuf && fullBuf) {
        const thumbMeta = await sharp(thumbBuf).metadata();
        const fullMeta = await sharp(fullBuf).metadata();
        expect(thumbMeta.width).toBe(160);
        expect(fullMeta.width).toBe(256);
      }
    }

    svc.clearRound();
    thumbs.clear();
    if (!first?.replay) throw new Error('Camera parameters were not recorded');
    const archived = await svc.renderReplayFrame(first.replay);
    expect((await sharp(archived).metadata()).width).toBe(256);
    expect(requestedUrls).toHaveLength(5);
    expect(requestedUrls.at(-1)).toBe(requestedUrls[0]);
    expect(quota.getState().staticRequests).toBe(5);
    expect(thumbs.size()).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an unsuccessful archive frame consumes at most one Static request', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-img-archive-'));
  try {
    const quota = createQuotaManager(path.join(dir, 'quota.json'));
    const svc = createBotImageService({
      serverKey: 'srv-key',
      fakeMode: false,
      quotaManager: quota,
      thumbStore: createThumbStore(),
      fetchImpl: () => Promise.resolve(new Response('err', { status: 500 })),
    });
    const failure = await svc
      .renderReplayFrame({
        panoId: 'saved',
        heading: 0,
        pitch: 0,
        fov: 90,
        size: 256,
        action: 'observe',
      })
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(failure).toMatchObject({ message: 'HTTP 500' });
    expect(quota.getState().staticRequests).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=the archive allowance survives restarts without consuming the live allowance; fails_when=replay spending keeps drawing after its share is exhausted; why_new=single-frame accounting does not exercise the cap or durability; seam=none.
test('archive frame loads stop at their monthly allowance after restart', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-img-replay-budget-'));
  try {
    const file = path.join(dir, 'quota.json');
    const options = { ceilings: { staticRequests: 20 } };
    const month = Date.UTC(2026, 10, 30);
    let calls = 0;
    const create = () => {
      const quotaManager = createQuotaManager(file, () => month, options);
      const service = createBotImageService({
        serverKey: 'test-key',
        fakeMode: false,
        quotaManager,
        thumbStore: createThumbStore(),
        fetchImpl: () => {
          calls++;
          return Promise.resolve(new Response(null, { status: 500 }));
        },
      });
      return { quotaManager, service };
    };
    const frame = {
      panoId: 'saved',
      heading: 0,
      pitch: 0,
      fov: 90,
      size: 256,
      action: 'look',
    } as const;
    const first = create();
    expect(first.quotaManager.tryReserveStatic(16)).toBe(true);
    function tryFrame(service: typeof first.service, keepForMatch = 0) {
      return service.renderReplayFrame(frame, keepForMatch).catch((error: unknown) => error);
    }
    expect(await tryFrame(first.service, 3)).toMatchObject({ message: 'HTTP 500' });
    const restarted = create();
    expect(await tryFrame(restarted.service, 3)).toMatchObject({ code: 'GEO_QUOTA_CEILING' });
    expect(await tryFrame(restarted.service, 2)).toMatchObject({ message: 'HTTP 500' });
    expect(await tryFrame(restarted.service)).toMatchObject({
      code: 'GEO_QUOTA_CEILING',
    });
    expect(calls).toBe(2);
    expect(restarted.quotaManager.tryReserveStatic(2)).toBe(true);
    expect(restarted.quotaManager.getState().staticRequests).toBe(20);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=an unknown monthly ledger blocks paid replay while fake frames stay usable; fails_when=replay spends from the empty fallback ledger; why_new=the archive allowance case starts with a readable ledger; seam=none.
test('replay does not fetch paid frames while quota reset needs confirmation', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-img-replay-reset-'));
  try {
    const file = path.join(dir, 'quota.json');
    writeFileSync(file, 'invalid quota');
    const quotaManager = createQuotaManager(file);
    expect(quotaManager.needsResetConfirm()).toBe(true);
    let calls = 0;
    const service = createBotImageService({
      serverKey: 'test-key',
      fakeMode: false,
      quotaManager,
      thumbStore: createThumbStore(),
      fetchImpl: () => {
        calls++;
        return Promise.resolve(new Response(null, { status: 500 }));
      },
    });
    const frame = {
      panoId: 'saved',
      heading: 0,
      pitch: 0,
      fov: 90,
      size: 256,
      action: 'look',
    } as const;
    expect(await service.renderReplayFrame(frame).catch((error: unknown) => error)).toMatchObject({
      code: 'GEO_QUOTA_CEILING',
    });
    expect(
      (await service.renderReplayFrame({ ...frame, fakeSceneIndex: 0 })).length,
    ).toBeGreaterThan(0);
    expect(calls).toBe(0);
    expect(quotaManager.getState().staticRequests).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bot image service maps HTTP 403 to GEO_GOOGLE_KEY_DENIED without retry', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-img403-'));
  try {
    const quota = createQuotaManager(path.join(dir, 'quota.json'));
    const svc = createBotImageService({
      serverKey: 'bad-key',
      fakeMode: false,
      quotaManager: quota,
      thumbStore: createThumbStore(),
      fetchImpl: () => Promise.resolve(new Response('forbidden', { status: 403 })),
    });
    let caught: unknown;
    try {
      await svc.getLookView({
        panoId: 'p-403',
        lat: 0,
        lng: 0,
        heading: 45,
        pitch: 0,
        fov: 90,
        size: 400,
        fakeSceneIndex: 0,
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(GeoError);
    expect((caught as GeoError).code).toBe('GEO_GOOGLE_KEY_DENIED');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bot image service reserves static quota per retry attempt on 500 -> 200', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-img-retry-'));
  try {
    const quota = createQuotaManager(path.join(dir, 'quota.json'));
    const rawJpg = await sharp({
      create: { width: 256, height: 256, channels: 3, background: { r: 30, g: 60, b: 90 } },
    })
      .jpeg()
      .toBuffer();
    let calls = 0;
    const svc = createBotImageService({
      serverKey: 'srv-key',
      fakeMode: false,
      quotaManager: quota,
      thumbStore: createThumbStore(),
      fetchImpl: () => {
        calls += 1;
        if (calls === 1) return Promise.resolve(new Response('err', { status: 500 }));
        return Promise.resolve(new Response(new Uint8Array(rawJpg), { status: 200 }));
      },
    });
    await svc.getLookView({
      panoId: 'p-retry',
      lat: 0,
      lng: 0,
      heading: 0,
      pitch: 0,
      fov: 90,
      size: 256,
      fakeSceneIndex: 0,
    });
    expect(calls).toBe(2);
    expect(quota.getState().staticRequests).toBe(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// protects=fake zoom changes projected feature scale; fails_when=fov is ignored or scene is uniform; no_claim=photorealistic perspective.
test('fake frame enlarges the same sign when fov narrows', async () => {
  const { createFakeRawFrame } = await import('./bot-image-service.ts');
  const sharp = (await import('sharp')).default;
  const measure = async (fov: number) => {
    const frame = await createFakeRawFrame(0, 0, 0, fov);
    const { data, info } = await sharp(frame).raw().toBuffer({ resolveWithObject: true });
    let count = 0;
    for (let y = 200; y < 320; y += 1) {
      for (let x = 320; x < 560; x += 1) {
        const i = (y * info.width + x) * info.channels;
        if ((data[i] ?? 0) > 180 && (data[i + 1] ?? 0) > 160 && (data[i + 2] ?? 0) > 90) count += 1;
      }
    }
    return count;
  };
  const normal = await measure(90);
  const zoomed = await measure(45);
  expect(normal).toBeGreaterThan(1000);
  expect(zoomed).toBeGreaterThan(normal * 3);
});

// Value: protects=one billed JPEG with the requested physical dimensions goes to humans and all bots;
// fails_when=bot resolution settings cause rerenders or JPEG bytes differ; seam=Static API fetch and live thumbnail store.
test('NMPZ shares exactly one Static API image regardless of the bot size', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-nmpz-'));
  try {
    const size = { width: 448, height: 252 };
    const jpeg = await sharp({ create: { ...size, channels: 3, background: 'red' } })
      .jpeg()
      .toBuffer();
    const quota = createQuotaManager(path.join(dir, 'quota.json'));
    const thumbs = createThumbStore();
    const requests: URL[] = [];
    const svc = createBotImageService({
      serverKey: 'test',
      fakeMode: false,
      quotaManager: quota,
      thumbStore: thumbs,
      fetchImpl: (url) => {
        requests.push(new URL(url));
        return Promise.resolve(new Response(new Uint8Array(jpeg)));
      },
    });
    const target = {
      panoId: 'shared-pano',
      lat: 50,
      lng: 10,
      countryId: '276',
      countryNameRu: 'Германия',
      map: 'standard' as const,
      region: 'europe' as const,
      fakeSceneIndex: 0,
    };
    const nmpzFrame = await svc.prepareNmpzFrame(target, size, () => true);
    expect(nmpzFrame).toBeDefined();
    const round = { ...target, nmpzFrame };
    const [smallBot, largeBot] = await Promise.all([
      svc.getObserveViews({ target: round, size: 256 }),
      svc.getObserveViews({ target: round, size: 640 }),
    ]);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.searchParams.get('pano')).toBe(target.panoId);
    expect(requests[0]?.searchParams.get('pitch')).toBe('0');
    expect(requests[0]?.searchParams.get('fov')).toBe('90');
    expect(requests[0]?.searchParams.get('size')).toBe('448x252');
    expect(quota.getState().staticRequests).toBe(1);
    expect(nmpzFrame?.jpeg).toEqual(jpeg);
    expect(smallBot).toEqual(largeBot);
    expect(smallBot).toHaveLength(1);
    expect(smallBot[0]).toMatchObject({ jpeg, fullUrl: nmpzFrame?.url, thumbUrl: nmpzFrame?.url });
    expect(thumbs.get(smallBot[0]?.fullId ?? '')).toEqual(jpeg);
    const replay = smallBot[0]?.replay;
    if (!replay) throw new Error('Missing replay camera');
    expect(replay).toMatchObject({
      panoId: target.panoId,
      dimensions: size,
      heading: nmpzFrame?.heading,
      pitch: 0,
      fov: 90,
    });
    expect(requests[0]?.searchParams.get('heading')).toBe(String(replay.heading));
    thumbs.clear();
    expect(await svc.renderReplayFrame(replay)).toEqual(jpeg);
    expect(requests).toHaveLength(2);
    expect(requests[1]?.search).toBe(requests[0]?.search);
    expect(quota.getState().replayStaticRequests).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const nmpzTarget = {
  panoId: 'request-still',
  lat: 50,
  lng: 10,
  countryId: '276',
  countryNameRu: 'Германия',
  map: 'standard',
  region: 'europe',
  fakeSceneIndex: 0,
} as const;
const nmpzDimensions = { width: 320, height: 180 };

// Value: protects=invalid provider payloads never become a round image;
// fails_when=a square JPEG or a non-JPEG is exposed as the shared still; seam=Static API response.
test('NMPZ rejects wrong dimensions, format, and a truncated JPEG before publishing', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-nmpz-invalid-'));
  try {
    const options = { channels: 3, background: 'red' } as const;
    const wrongSize = await sharp({ create: { width: 320, height: 320, ...options } })
      .jpeg()
      .toBuffer();
    const wrongFormat = await sharp({ create: { ...nmpzDimensions, ...options } })
      .png()
      .toBuffer();
    const valid = await sharp({ create: { ...nmpzDimensions, ...options } })
      .jpeg()
      .toBuffer();
    const truncated = valid.subarray(0, valid.length - 50);
    expect(await sharp(truncated).metadata()).toMatchObject({ ...nmpzDimensions, format: 'jpeg' });
    const quota = createQuotaManager(path.join(dir, 'quota.json'));
    const thumbStore = createThumbStore();
    for (const payload of [wrongSize, wrongFormat, truncated]) {
      const svc = createBotImageService({
        serverKey: 'test',
        fakeMode: false,
        quotaManager: quota,
        thumbStore,
        fetchImpl: () => Promise.resolve(new Response(new Uint8Array(payload))),
      });
      const outcome = await svc
        .prepareNmpzFrame(nmpzTarget, nmpzDimensions, () => true)
        .catch((error: unknown) => error);
      expect(outcome).toMatchObject({ message: 'Street View вернул неподходящий кадр NMPZ' });
      expect(thumbStore.size()).toBe(0);
    }
    expect(quota.getState().staticRequests).toBe(3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=an in-flight NMPZ request does not publish a stale image or debit a retry after cancellation;
// fails_when=a superseded round stores a still or pays a second Static request; seam=deferred provider response.
test('cancelling an in-flight NMPZ request prevents publication and a billed retry', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-nmpz-cancelled-'));
  try {
    const jpeg = await sharp({ create: { ...nmpzDimensions, channels: 3, background: 'red' } })
      .jpeg()
      .toBuffer();
    const quota = createQuotaManager(path.join(dir, 'quota.json'));
    const thumbStore = createThumbStore();
    for (const status of [200, 503]) {
      const pending = Promise.withResolvers<Response>();
      let stillWanted = true;
      let calls = 0;
      const svc = createBotImageService({
        serverKey: 'test',
        fakeMode: false,
        quotaManager: quota,
        thumbStore,
        fetchImpl: () => {
          calls += 1;
          return pending.promise;
        },
      });
      const frame = svc.prepareNmpzFrame(nmpzTarget, nmpzDimensions, () => stillWanted);
      expect(calls).toBe(1);
      stillWanted = false;
      pending.resolve(new Response(new Uint8Array(jpeg), { status }));
      if (status === 200) expect(await frame).toBeUndefined();
      else {
        expect(await frame.catch((error: unknown) => error)).toMatchObject({
          message: 'Подготовка раунда отменена',
        });
      }
      expect(calls).toBe(1);
      expect(thumbStore.size()).toBe(0);
    }
    expect(quota.getState().staticRequests).toBe(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
