import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { planNmpzTiles, TILE_SIDE, type NmpzTilePlan } from '../../shared/nmpz-tiles.ts';
import type { FrameSize } from '../../shared/nmpz.ts';
import type { RoomState } from '../engine/types.ts';
import type { QuotaManager } from '../storage/quota.ts';
import type { TileLease } from '../storage/tile-quota.ts';

const metadata = z.object({
  panoId: z.string(),
  imageWidth: z.number().int().positive().max(16384),
  imageHeight: z.number().int().positive().max(8192),
  tileWidth: z.literal(TILE_SIDE),
  tileHeight: z.literal(TILE_SIDE),
  heading: z.number(),
  tilt: z.number(),
  roll: z.number(),
  copyright: z.string().min(1),
  reportProblemLink: z
    .string()
    .url()
    .refine((link) => link.startsWith('https://')),
});

interface Options {
  serverKey: string | null;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  quotaManager: QuotaManager;
}
interface Camera {
  panoId: string;
  heading: number;
  bounds: FrameSize;
  players: string[];
  stillWanted: () => boolean;
}
export interface TileAccess {
  forViewer: (id: string, admitParticipant?: boolean) => NmpzTilePlan | undefined;
  read: (
    tile: string,
    ticket: string,
    viewerId: string | undefined,
    signal: AbortSignal,
  ) => Promise<Response>;
}
const miss = () => new Response(null, { status: 404 });

/** Only the session and the original round panorama may reach Google's tile endpoint. */
async function source(opts: Options, camera: Camera, signal: AbortSignal) {
  const key = opts.serverKey;
  if (!key) return;
  const request = opts.fetchImpl ?? fetch;
  const base = 'https://tile.googleapis.com/v1';
  const post = await request(`${base}/createSession?${new URLSearchParams({ key })}`, {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mapType: 'streetview', language: 'ru-RU', region: 'US' }),
  });
  if (!post.ok || !camera.stillWanted()) return;
  const { session } = z.object({ session: z.string().min(1) }).parse(await post.json());
  const query = new URLSearchParams({ key, session, panoId: camera.panoId }).toString();
  const res = await request(`${base}/streetview/metadata?${query}`, { signal, redirect: 'error' });
  if (!res.ok) return;
  const meta = metadata.parse(await res.json());
  if (meta.panoId !== camera.panoId || meta.imageWidth !== meta.imageHeight * 2) return;
  const plan = planNmpzTiles(camera.bounds, camera.heading, meta);
  if (!plan) return;
  plan.credits = { copyright: meta.copyright, reportProblemLink: meta.reportProblemLink };
  return {
    plan,
    load: async (tile: string, abort: AbortSignal) => {
      const response = await request(`${base}/streetview/tiles/${tile}?${query}`, {
        signal: abort,
        redirect: 'error',
      });
      const type = response.headers.get('content-type')?.split(';')[0];
      if (!response.ok || !type || !['image/jpeg', 'image/png', 'image/webp'].includes(type))
        return miss();
      return new Response(response.body, {
        headers: {
          'Content-Type': type,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    },
  };
}

function createViewer() {
  return {
    ticket: randomBytes(18).toString('hex'),
    counts: new Map<string, number>(),
    reloadHeld: false,
  };
}

/** Each initial, returning or repeat view must fit before its first billable tile. */
function authorize(
  camera: Camera,
  provider: NonNullable<Awaited<ReturnType<typeof source>>>,
  lease: TileLease,
  signal: AbortSignal,
): TileAccess {
  const { plan, load } = provider;
  const allowed = new Set(plan.tiles.map(({ x, y }) => `${plan.zoom}/${x}/${y}`));
  const viewers = new Map(camera.players.map((id) => [id, createViewer()]));
  return {
    forViewer(id, admitParticipant = false) {
      if (signal.aborted) return;
      let entry = viewers.get(id);
      if (!entry) {
        // Absent seats did not affect the frozen camera or reserve tiles at round start.
        if (!admitParticipant || !lease.extend(plan.tiles.length)) return;
        entry = createViewer();
        viewers.set(id, entry);
      }
      return { ...plan, ticket: entry.ticket };
    },
    async read(tile, ticket, viewerId, client) {
      if (signal.aborted || client.aborted || !allowed.has(tile)) return miss();
      const entry =
        viewerId === undefined
          ? [...viewers.values()].find((v) => v.ticket === ticket)
          : viewers.get(viewerId);
      if (!entry || entry.ticket !== ticket) return miss();
      const count = entry.counts.get(tile) ?? 0;
      if (count >= 2) return miss();
      // Fetches run in parallel. Claim the entire reload synchronously before starting any of them.
      if (count === 1 && !entry.reloadHeld) {
        if (!lease.extend(plan.tiles.length)) return miss();
        entry.reloadHeld = true;
      }
      if (!lease.take()) return miss();
      entry.counts.set(tile, count + 1);
      try {
        return await load(tile, AbortSignal.any([client, signal, AbortSignal.timeout(5000)]));
      } catch {
        // Do not log SDK URLs or propagate API responses containing keys or session IDs.
        return miss();
      }
    },
  };
}

export function createStreetViewTiles(opts: Options) {
  let controller = new AbortController();
  return {
    async prepare(camera: Camera): Promise<TileAccess | null> {
      if (
        !opts.quotaManager.holdTiles ||
        !camera.players.length ||
        !camera.stillWanted() ||
        !opts.quotaManager.getCeilings().streetViewTiles ||
        opts.quotaManager.needsResetConfirm()
      )
        return null;
      const { signal } = controller;
      try {
        const provider = await source(
          opts,
          camera,
          AbortSignal.any([signal, AbortSignal.timeout(3000)]),
        );
        if (!provider || signal.aborted || !camera.stillWanted()) return null;
        const lease = opts.quotaManager.holdTiles(
          provider.plan.tiles.length * camera.players.length,
        );
        if (!lease) return null;
        signal.addEventListener('abort', lease.release, { once: true });
        return authorize(camera, provider, lease, signal);
      } catch {
        return null;
      }
    },
    clear() {
      controller.abort();
      controller = new AbortController();
    },
  };
}

export function serveRoundTile(req: Request, url: URL, state: RoomState, profileId?: string) {
  const frame = state.loadingOrActive?.target?.nmpzFrame;
  const ticket = req.headers.get('X-NMPZ-View');
  if (
    req.method !== 'GET' ||
    !ticket ||
    !frame?.tiles ||
    !url.pathname.startsWith(`${frame.url}/tiles/`)
  )
    return miss();
  const id = profileId
    ? Object.values(state.players).find((p) => p.profileId === profileId)?.id
    : undefined;
  if (profileId && !id) return miss();
  return frame.tiles.read(url.pathname.slice(frame.url.length + 7), ticket, id, req.signal);
}
