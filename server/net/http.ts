import { wire } from '../../shared/i18n/wire.ts';
import { serveRoundTile } from '../images/street-view-tiles.ts';
import { version } from '../../package.json';
import { roomActivity } from '../rooms/activity.ts';
import { nmpzViewportSchema } from '../../shared/nmpz.ts';
import type { RoomTransport } from '../rooms/transport.ts';
import { randomBytes } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  ORBIT_ENGINE_BOOTSTRAP,
  ORBIT_WORKER_BOOTSTRAP,
  PAGES_ENTRY_BOOTSTRAP,
} from '../../shared/build-assets.ts';
import { clientAssetResponse, isClientAsset } from './asset-compression.ts';
import { pagesEntry, usePagesAssets, type PagesAssets } from './pages-assets.ts';
import type { RoomShell } from '../engine/shell.ts';
import { GeoError } from '../errors.ts';
import type { ThumbStore } from '../http/thumbs.ts';
import type { WsClientData, WsRoomCoordinator } from './ws.ts';

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.ogg': 'audio/ogg',
};

function resolveStaticAsset(
  staticDir: string,
  reqPath: string,
): { filePath: string; mime: string } | null {
  if (!existsSync(staticDir)) return null;
  const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const safePath = path.resolve(staticDir, rel);
  const rootWithSep = path.resolve(staticDir) + path.sep;
  if (safePath !== path.resolve(staticDir, 'index.html') && !safePath.startsWith(rootWithSep)) {
    return null;
  }
  if (existsSync(safePath) && statSync(safePath).isFile()) {
    const ext = path.extname(safePath).toLowerCase();
    return { filePath: safePath, mime: MIME_BY_EXT[ext] ?? 'application/octet-stream' };
  }
  const indexHtml = path.resolve(staticDir, 'index.html');
  if (!path.extname(rel) && existsSync(indexHtml)) {
    return { filePath: indexHtml, mime: 'text/html; charset=utf-8' };
  }
  return null;
}

export interface HttpServerHandle {
  port: number;
  baseUrl: string;
  stop: () => void;
}

export interface HttpServerOptions {
  rooms?: RoomTransport;
  port: number;
  staticDir: string;
  pagesAssets?: PagesAssets;
  shell: RoomShell;
  thumbStore: ThumbStore;
  wsCoordinator: WsRoomCoordinator;
  statistics?: (
    req: Request,
    url: URL,
    socketIp?: string,
  ) => Response | Promise<Response> | undefined;
  rateLimiter: { extractClientIp: (req: Request, socketIp?: string) => string };
}

async function staticResponse(
  asset: { filePath: string; mime: string },
  url: URL,
  req: Request,
  opts: HttpServerOptions,
) {
  const isHtml = asset.filePath.endsWith('index.html');
  const cache =
    isHtml || url.pathname === ORBIT_ENGINE_BOOTSTRAP
      ? 'no-store'
      : url.pathname.startsWith('/orbit/') || url.pathname.startsWith('/orbit-stage/')
        ? 'no-cache'
        : 'public, max-age=31536000, immutable';
  const headers = new Headers({ 'content-type': asset.mime, 'cache-control': cache });
  const read = req.method === 'GET' || req.method === 'HEAD';
  if (read && isClientAsset(opts.staticDir, asset.filePath)) {
    return clientAssetResponse(req, opts.staticDir, asset.filePath, headers);
  }
  const response = new Response(Bun.file(asset.filePath), { headers });
  const base = isHtml && opts.pagesAssets ? await opts.pagesAssets.getBase() : null;
  if (isHtml && opts.rooms)
    return new HTMLRewriter()
      .on('html', {
        element(e) {
          e.setAttribute('data-account-rooms', '');
        },
      })
      .transform(response);
  return base ? usePagesAssets(response, base) : response;
}

function upgrade(
  req: Request,
  srv: {
    requestIP: (r: Request) => { address: string } | null;
    upgrade: (r: Request, opts: { data: WsClientData }) => boolean;
  },
  opts: HttpServerOptions,
  url: URL,
): Response | undefined {
  const socketAddr = srv.requestIP(req)?.address ?? '127.0.0.1';
  const ip = opts.rateLimiter.extractClientIp(req, socketAddr);
  const accountRoom = opts.rooms?.upgrade(req, url, ip);
  if (accountRoom instanceof Response) return accountRoom;
  const gate = accountRoom ? { ok: true as const } : opts.wsCoordinator.canAcceptUpgrade(ip);
  if (!gate.ok) {
    return new Response(gate.message, { status: gate.status });
  }
  const viewport = nmpzViewportSchema.safeParse({
    width: Number(url.searchParams.get('vw')),
    height: Number(url.searchParams.get('vh')),
  });
  const upgraded = srv.upgrade(req, {
    data: {
      accountRoom,
      viewport: viewport.data,
      connId: randomBytes(8).toString('hex'),
      ip,
      authenticated: false,
      role: null,
      playerId: null,
      profileId: null,
      authTimer: null,
      authenticatedAt: null,
      lastSeqByPlayer: new Map(),
      countedPanoRounds: new Set(),
    },
  });
  return upgraded ? undefined : new Response(wire.en.upgradeFailed, { status: 400 });
}

function handleHttpFetch(
  req: Request,
  srv: {
    requestIP: (r: Request) => { address: string } | null;
    upgrade: (r: Request, opts: { data: WsClientData }) => boolean;
  },
  opts: HttpServerOptions,
): Response | Promise<Response> | undefined {
  const url = new URL(req.url);
  const statistics = opts.rooms
    ? opts.rooms.handle(req, url, srv.requestIP(req)?.address)
    : opts.statistics?.(req, url, srv.requestIP(req)?.address);
  if (statistics) return statistics;

  if (url.pathname === '/healthz') {
    const { rooms, activeMatches, playersOnline } =
      opts.rooms?.activity() ?? roomActivity([opts.shell.getState()]);
    const body = { ok: true, version, rooms, activeMatches, playersOnline };
    return Response.json(body, { headers: { 'cache-control': 'no-store' } });
  }

  if (url.pathname.startsWith('/thumb/')) {
    if (url.pathname.includes('/tiles/')) return serveRoundTile(req, url, opts.shell.getState());
    const id = url.pathname.slice('/thumb/'.length);
    const buf = opts.thumbStore.get(id);
    if (!buf) return new Response(wire.en.notFound, { status: 404 });
    return new Response(new Uint8Array(buf), {
      headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' },
    });
  }

  if (url.pathname === '/ws') return upgrade(req, srv, opts, url);

  if (url.pathname.startsWith('/fake-pano')) {
    const label = url.pathname.replace(/^\/fake-pano\/?/, '') || '0';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450"><rect width="800" height="240" fill="#314969"/><rect y="240" width="800" height="210" fill="#4C5447"/><polygon points="350,240 450,240 660,450 140,450" fill="#34383F"/><text x="400" y="210" text-anchor="middle" fill="#F4F1EA" font-family="sans-serif" font-size="22">FAKE PANO ${label.replace(/[^a-zA-Z0-9_-]/g, '')}</text></svg>`;
    return new Response(svg, {
      headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  if (url.pathname === PAGES_ENTRY_BOOTSTRAP && opts.pagesAssets) return pagesEntry();

  if (url.pathname === ORBIT_WORKER_BOOTSTRAP && opts.pagesAssets) {
    return opts.pagesAssets
      .worker(url.searchParams.get('file') ?? '')
      .then((response) => response ?? new Response(wire.en.notFound, { status: 404 }));
  }

  const asset = resolveStaticAsset(opts.staticDir, url.pathname);
  if (asset) return staticResponse(asset, url, req, opts);
  return new Response(wire.en.notFound, { status: 404 });
}

export function startAppHttpServer(opts: HttpServerOptions): HttpServerHandle {
  let server: ReturnType<typeof Bun.serve<WsClientData>>;
  try {
    server = Bun.serve<WsClientData>({
      hostname: '127.0.0.1',
      idleTimeout: opts.rooms ? 120 : undefined,
      port: opts.port,
      fetch: (req, srv) => handleHttpFetch(req, srv, opts),
      websocket: {
        maxPayloadLength: 32 * 1024,
        open(ws) {
          if (opts.rooms) opts.rooms.open(ws);
          else opts.wsCoordinator.openSocket(ws);
        },
        message(ws, msg) {
          const data = typeof msg === 'string' ? msg : Buffer.from(msg);
          if (opts.rooms) opts.rooms.message(ws, data);
          else opts.wsCoordinator.handleRawMessage(ws, data);
        },
        close(ws) {
          if (opts.rooms) opts.rooms.close(ws);
          else opts.wsCoordinator.closeSocket(ws);
        },
      },
    });
  } catch (err) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? err.code : undefined;
    const msg = err instanceof Error ? err.message : String(err);
    if (code === 'EADDRINUSE' || /in use|EADDRINUSE|failed to start server/i.test(msg)) {
      throw new GeoError({
        code: 'GEO_PORT_BUSY',
        causeDetail: `Port 127.0.0.1:${opts.port} is already in use (${msg})`,
      });
    }
    throw err;
  }

  const boundPort = server.port ?? opts.port;
  return {
    port: boundPort,
    baseUrl: `http://127.0.0.1:${boundPort}`,
    stop() {
      opts.wsCoordinator.closeAll();
      void server.stop(true);
    },
  };
}
