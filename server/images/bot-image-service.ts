import sharp from 'sharp';
import type { BotImageSize } from '../../shared/bot-tools.ts';
import {
  NMPZ_FOV,
  NMPZ_MAX_HEIGHT,
  NMPZ_MAX_WIDTH,
  NMPZ_PITCH,
  type FrameSize,
} from '../../shared/nmpz.ts';
import type { ReplayFrame } from '../../shared/replay-frame.ts';
import { RevisitUnavailable, type RoundTarget } from '../engine/types.ts';
import { GeoError } from '../errors.ts';
import type { ThumbStore } from '../http/thumbs.ts';
import type { FetchLike } from '../location.ts';
import { STATIC_FRAME_ATTEMPTS, type QuotaManager } from '../storage/quota.ts';
import {
  annotateStreetViewImage,
  createThumb,
  formatImageLabel,
  normalizeHeadingDeg,
} from './label.ts';

export interface RenderedBotImage {
  jpeg: Buffer;
  thumbId: string;
  thumbUrl: string;
  fullId: string;
  fullUrl: string;
  label: string;
  replay?: ReplayFrame;
}

export interface BotImageService {
  prepareStartViews: (target: RoundTarget, stillWanted?: () => boolean) => Promise<void>;
  getObserveViews: (opts: {
    target: RoundTarget;
    size: BotImageSize;
  }) => Promise<RenderedBotImage[]>;
  getLookView: (opts: {
    panoId: string;
    lat: number;
    lng: number;
    heading: number;
    pitch: number;
    fov: number;
    size: BotImageSize;
    fakeSceneIndex: number;
  }) => Promise<RenderedBotImage>;
  getMoveView: (opts: {
    panoId: string;
    lat: number;
    lng: number;
    heading: number;
    step: number;
    size: BotImageSize;
    fakeSceneIndex: number;
  }) => Promise<RenderedBotImage>;
  clearRound: () => void;
}

const CARDINAL_HEADINGS = [0, 90, 180, 270] as const;

const FAKE_PALETTES = [
  { r: 58, g: 88, b: 122 },
  { r: 105, g: 82, b: 64 },
  { r: 54, g: 104, b: 84 },
  { r: 120, g: 76, b: 88 },
  { r: 86, g: 92, b: 118 },
  { r: 124, g: 106, b: 62 },
  { r: 66, g: 78, b: 92 },
] as const;

export async function createFakeRawFrame(
  sceneIndex: number,
  heading: number,
  pitch: number,
  fov: number,
  dimensions?: FrameSize,
): Promise<Buffer> {
  const pal = FAKE_PALETTES[Math.abs(sceneIndex) % FAKE_PALETTES.length] ?? FAKE_PALETTES[0];
  const scale = 90 / fov;
  const shift = Math.round((normalizeHeadingDeg(heading) / 360) * 40);
  const sky = `rgb(${Math.min(255, pal.r + shift)},${Math.min(255, pal.g + Math.round(pitch * 0.2) + 20)},${Math.min(255, pal.b + 25)})`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640">
    <rect width="640" height="640" fill="${sky}"/>
    <g transform="translate(320 320) scale(${scale})">
      <rect x="-320" y="40" width="640" height="300" fill="rgb(72,92,60)"/>
      <path d="M -180 320 L -35 40 L 35 40 L 180 320 Z" fill="rgb(90,90,90)"/>
      <rect x="65" y="-60" width="45" height="70" fill="rgb(230,210,130)"/>
      <rect x="83" y="10" width="8" height="70" fill="rgb(55,45,35)"/>
    </g>
  </svg>`;
  const raw = await sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer();
  return dimensions
    ? sharp(raw)
        .resize({ ...dimensions, fit: 'cover' })
        .jpeg()
        .toBuffer()
    : raw;
}

interface FrameFetchOptions {
  revisit?: boolean;
  stillWanted: () => boolean;
  reserve?: (count: number) => boolean;
}

async function fetchStaticWithRetry(
  url: string,
  fetchImpl: FetchLike,
  quotaManager: QuotaManager,
  replay?: { keepForMatch: number },
  options?: FrameFetchOptions,
): Promise<Buffer> {
  const attempts = replay ? 1 : STATIC_FRAME_ATTEMPTS;
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (options && !options.stillWanted()) throw new Error('Round preparation cancelled');
    const reserved = options?.reserve?.(1) ?? quotaManager.tryReserveStatic(1, replay);
    if (!reserved) {
      throw new GeoError({
        code: 'GEO_QUOTA_CEILING',
        causeDetail: 'Static Street View monthly quota ceiling reached',
      });
    }
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(8_000) });
      if (res.status === 403) {
        throw new GeoError({
          code: 'GEO_GOOGLE_KEY_DENIED',
          causeDetail: 'Google Street View Static API returned HTTP 403',
        });
      }
      if (res.status === 429) {
        throw new GeoError({
          code: 'GEO_GOOGLE_QUOTA',
          causeDetail: 'Google Street View Static API returned HTTP 429',
        });
      }
      if (res.status === 404) {
        if (options?.revisit) throw new RevisitUnavailable();
        throw new Error('Panorama unavailable for this view (404)');
      }
      if (res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`);
        continue;
      }
      if (!res.ok) {
        throw new Error(`Street View Static HTTP ${res.status}`);
      }
      const arr = await res.arrayBuffer();
      return Buffer.from(arr);
    } catch (err) {
      if (err instanceof GeoError || err instanceof RevisitUnavailable) throw err;
      lastErr = err;
    }
  }
  throw new Error(lastErr instanceof Error ? lastErr.message : 'Street View Static request failed');
}

async function renderLabeled(
  raw: Buffer,
  thumbStore: ThumbStore,
  replay: ReplayFrame,
): Promise<RenderedBotImage> {
  const label = formatImageLabel(replay.action, replay.heading, replay.step);
  const jpeg = await annotateStreetViewImage(raw, replay.size, label);
  const thumbBuf = await createThumb(jpeg);
  const fullId = thumbStore.put(jpeg, 'full');
  const thumbId = thumbStore.put(thumbBuf, 'thumb');
  return {
    jpeg,
    thumbId,
    thumbUrl: `/thumb/${thumbId}`,
    fullId,
    fullUrl: `/thumb/${fullId}`,
    label: label.fullText,
    replay,
  };
}

interface RawFrameDeps {
  serverKey: string | null;
  quotaManager: QuotaManager;
  fetchImpl: FetchLike;
  rawCache: Map<string, Promise<Buffer>>;
}

interface CameraFrame {
  panoId: string;
  heading: number;
  pitch: number;
  fov: number;
  fakeSceneIndex?: number;
  dimensions?: FrameSize;
}

async function fetchRawFrame(
  deps: RawFrameDeps,
  params: CameraFrame,
  replay?: { keepForMatch: number },
  options?: FrameFetchOptions,
): Promise<Buffer> {
  // Fixed frames retain the requested bearing, including tenths, in live and replay requests.
  const heading = params.dimensions ? params.heading : normalizeHeadingDeg(params.heading);
  const pitch = params.dimensions ? params.pitch : Math.round(params.pitch);
  const fov = params.dimensions ? params.fov : Math.round(params.fov);
  if (params.fakeSceneIndex !== undefined) {
    return createFakeRawFrame(params.fakeSceneIndex, heading, pitch, fov, params.dimensions);
  }
  if (!deps.serverKey) {
    throw new GeoError({
      code: 'GEO_ENV_KEY_MISSING',
      causeDetail: 'GOOGLE_MAPS_SERVER_KEY is missing',
    });
  }
  const qs = new URLSearchParams({
    size: params.dimensions ? `${params.dimensions.width}x${params.dimensions.height}` : '640x640',
    pano: params.panoId,
    heading: String(heading),
    pitch: String(pitch),
    fov: String(fov),
    source: 'outdoor',
    return_error_code: 'true',
    key: deps.serverKey,
  });
  return fetchStaticWithRetry(
    `https://maps.googleapis.com/maps/api/streetview?${qs.toString()}`,
    deps.fetchImpl,
    deps.quotaManager,
    replay,
    options,
  );
}

async function fetchRawCached(
  deps: RawFrameDeps,
  params: CameraFrame,
  preparation?: FrameFetchOptions,
): Promise<Buffer> {
  const key = JSON.stringify([
    params.panoId,
    normalizeHeadingDeg(params.heading),
    Math.round(params.pitch),
    Math.round(params.fov),
  ]);
  const cache = deps.rawCache;
  const existing = cache.get(key);
  if (existing) return existing;

  const promise = fetchRawFrame(deps, params, undefined, {
    reserve: deps.quotaManager.tryReservePanorama,
    revisit: preparation?.revisit,
    stillWanted: () => deps.rawCache === cache && (preparation?.stillWanted() ?? true),
  });
  cache.set(key, promise);
  try {
    return await promise;
  } catch (err) {
    cache.delete(key);
    throw err;
  }
}

function observeFrames(target: RoundTarget, size: BotImageSize, fakeMode: boolean): ReplayFrame[] {
  return CARDINAL_HEADINGS.map((heading) => ({
    panoId: target.panoId,
    heading,
    pitch: 0,
    fov: 90,
    size,
    action: 'observe',
    fakeSceneIndex: fakeMode ? target.fakeSceneIndex : undefined,
  }));
}

async function validateNmpzImage(jpeg: Buffer, dimensions: FrameSize): Promise<Buffer> {
  try {
    const image = sharp(jpeg, {
      failOn: 'warning',
      limitInputPixels: NMPZ_MAX_WIDTH * NMPZ_MAX_HEIGHT,
    });
    const { width, height, format } = await image.metadata();
    if (width !== dimensions.width || height !== dimensions.height || format !== 'jpeg') {
      throw new Error('Unexpected frame metadata');
    }
    // JPEG headers can be valid even when scan data is truncated. Keep the original bytes.
    await image.raw().toBuffer();
  } catch {
    throw new Error('Street View returned an invalid NMPZ frame');
  }
  return jpeg;
}

export function formatReplayImage(raw: Buffer, frame: ReplayFrame): Promise<Buffer> {
  if (frame.dimensions) return validateNmpzImage(raw, frame.dimensions);
  return annotateStreetViewImage(
    raw,
    frame.size,
    formatImageLabel(frame.action, frame.heading, frame.step),
  );
}

async function prepareNmpzFrame(
  deps: RawFrameDeps,
  opts: { fakeMode: boolean; thumbStore: ThumbStore },
  target: RoundTarget,
  dimensions: FrameSize,
  stillWanted: () => boolean,
  manualRetry?: boolean,
): Promise<RoundTarget['nmpzFrame']> {
  // New games choose a random direction. A wider recorded view is locked in the SDK
  // for humans; the single bot frame still uses an honest Static API field of view.
  const { opening } = target;
  const heading = opening?.heading ?? Math.floor(Math.random() * 360);
  const replay: ReplayFrame = {
    panoId: target.panoId,
    heading,
    pitch: opening?.pitch ?? NMPZ_PITCH,
    fov: opening && opening.horizontalFov <= 120 ? opening.horizontalFov : NMPZ_FOV,
    size: 640,
    dimensions,
    action: 'observe',
    fakeSceneIndex: opts.fakeMode ? target.fakeSceneIndex : undefined,
  };
  const jpeg = await fetchRawFrame(deps, replay, undefined, {
    stillWanted,
    revisit: !!opening,
    // A prior missing ID may have spent this round's allowance. The retry guard
    // consumes that allowance first and can use only unreserved surplus thereafter.
    reserve: manualRetry || opening ? deps.quotaManager.tryReserveStaticRetry : undefined,
  });
  if (!stillWanted()) return undefined;
  await validateNmpzImage(jpeg, dimensions);
  if (!stillWanted()) return undefined;
  return { ...dimensions, heading, jpeg, replay, url: `/thumb/${opts.thumbStore.put(jpeg)}` };
}

function nmpzObserveView({
  jpeg,
  url,
  heading,
  replay,
}: NonNullable<RoundTarget['nmpzFrame']>): RenderedBotImage {
  if (!jpeg.length) throw new Error('No NMPZ frame available for the bot');
  const id = url.slice('/thumb/'.length);
  return {
    jpeg,
    thumbId: id,
    thumbUrl: url,
    fullId: id,
    fullUrl: url,
    label: `Heading ${heading}°`,
    ...(replay && { replay }),
  };
}

interface ImageServiceOptions {
  serverKey: string | null;
  fakeMode: boolean;
  quotaManager: QuotaManager;
  thumbStore: ThumbStore;
  fetchImpl?: FetchLike;
}

interface PreparedImageService extends BotImageService {
  prepareNmpzFrame: (
    target: RoundTarget,
    size: FrameSize,
    stillWanted: () => boolean,
    manualRetry?: boolean,
  ) => Promise<RoundTarget['nmpzFrame']>;
  renderReplayFrame: (frame: ReplayFrame, keepForMatch?: number) => Promise<Buffer>;
}

export function createBotImageService(opts: ImageServiceOptions): PreparedImageService {
  const deps: RawFrameDeps = {
    serverKey: opts.serverKey,
    quotaManager: opts.quotaManager,
    fetchImpl: opts.fetchImpl ?? ((u, init) => fetch(u, init)),
    rawCache: new Map(),
  };

  return {
    prepareNmpzFrame: (target, size, stillWanted, manualRetry) =>
      prepareNmpzFrame(deps, opts, target, size, stillWanted, manualRetry),
    async prepareStartViews(target, stillWanted = () => true) {
      const preparation = { stillWanted, revisit: !!target.opening };
      await Promise.all(
        observeFrames(target, 640, opts.fakeMode).map((frame) =>
          fetchRawCached(deps, frame, preparation),
        ),
      );
    },
    async getObserveViews({ target, size }) {
      if (target.nmpzFrame) return [nmpzObserveView(target.nmpzFrame)];
      return Promise.all(
        observeFrames(target, size, opts.fakeMode).map(async (frame) =>
          renderLabeled(await fetchRawCached(deps, frame), opts.thumbStore, frame),
        ),
      );
    },
    async getLookView({ panoId, heading, pitch, fov, size, fakeSceneIndex }) {
      const frame: ReplayFrame = {
        panoId,
        heading,
        pitch,
        fov,
        size,
        action: 'look',
        fakeSceneIndex: opts.fakeMode ? fakeSceneIndex : undefined,
      };
      return renderLabeled(await fetchRawCached(deps, frame), opts.thumbStore, frame);
    },
    async getMoveView({ panoId, heading, step, size, fakeSceneIndex }) {
      const frame: ReplayFrame = {
        panoId,
        heading,
        pitch: 0,
        fov: 90,
        size,
        action: 'move',
        step,
        fakeSceneIndex: opts.fakeMode ? fakeSceneIndex : undefined,
      };
      return renderLabeled(await fetchRawCached(deps, frame), opts.thumbStore, frame);
    },
    async renderReplayFrame(frame, keepForMatch = 0) {
      const raw = await fetchRawFrame(deps, frame, { keepForMatch });
      return formatReplayImage(raw, frame);
    },
    clearRound() {
      // Invalidate outstanding panorama retries as well as cached images.
      deps.rawCache = new Map();
    },
  };
}
