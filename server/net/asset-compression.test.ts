import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { RoomShell } from '../engine/shell.ts';
import { createThumbStore } from '../http/thumbs.ts';
import { gzipAssetPath } from './asset-compression.ts';
import { startAppHttpServer, type HttpServerHandle } from './http.ts';
import { createPagesAssets } from './pages-assets.ts';
import type { WsRoomCoordinator } from './ws.ts';

const entry = '/assets/index-app.js';
const worker = '/assets/worker-avatar.js';
const sheet = '/assets/index-app.css';
const small = '/assets/tiny.js';
const root = await mkdtemp(join(tmpdir(), 'geo-compression-'));
const dist = join(root, 'dist');
let server: HttpServerHandle;

function fixture(path: string) {
  const plain = Buffer.from(`/* ${path} */\n`.repeat(64));
  return { plain, gzip: gzipSync(plain, { level: 1 }) };
}

beforeAll(async () => {
  await mkdir(join(dist, 'assets'), { recursive: true });
  for (const path of [entry, worker, sheet]) {
    const file = join(dist, path);
    const compressed = gzipAssetPath(dist, file);
    const { plain, gzip } = fixture(path);
    await mkdir(dirname(compressed), { recursive: true });
    await writeFile(file, plain);
    await writeFile(compressed, gzip);
  }
  await writeFile(join(dist, small), '0');
  await writeFile(join(dist, 'orbit-engine.js'), 'export default 1');
  const html = `<html><head><script type="module" src="${entry}"></script></head></html>`;
  await writeFile(join(dist, 'index.html'), html);
  server = startAppHttpServer({
    port: 0,
    staticDir: dist,
    pagesAssets: {
      ...createPagesAssets(dist, 'https://example.invalid/'),
      getBase: () => Promise.resolve('https://example.invalid/build/'),
    },
    shell: {} as RoomShell,
    thumbStore: createThumbStore(),
    wsCoordinator: { closeAll: (): void => undefined } as WsRoomCoordinator,
    rateLimiter: { extractClientIp: () => '127.0.0.1' },
  });
});

afterAll(async () => {
  server.stop();
  await rm(root, { recursive: true, force: true });
});

function request(path: string, encoding?: string, method = 'GET', range?: string) {
  const headers = new Headers();
  if (encoding !== undefined) headers.set('Accept-Encoding', encoding);
  if (range) headers.set('Range', range);
  return fetch(server.baseUrl + path, { method, headers, decompress: false });
}

function expectAsset(response: Response, path: string, encoding: string | null, size: number) {
  const mime = path.endsWith('.css') ? 'text/css' : 'application/javascript';
  const { headers } = response;
  expect(response.status).toBe(200);
  expect(headers.get('content-type')).toBe(`${mime}; charset=utf-8`);
  expect(headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  expect(headers.get('vary')?.toLowerCase()).toContain('accept-encoding');
  expect(headers.get('content-encoding')).toBe(encoding);
  expect(headers.get('content-length')).toBe(String(size));
}

test('scripts, the avatar worker and CSS serve gzip at the original URL', async () => {
  for (const path of [entry, worker, sheet]) {
    const { plain, gzip } = fixture(path);
    for (const accept of ['br, GZip;q=0.8', '*;q=0.5']) {
      const response = await request(path, accept);
      expectAsset(response, path, 'gzip', gzip.length);
      const wire = Buffer.from(await response.arrayBuffer());
      expect(wire).toEqual(gzip);
      expect(gunzipSync(wire)).toEqual(plain);
    }
  }
});

test('identity stays cache-safe for absent, empty, excluded and less preferred gzip', async () => {
  const { plain } = fixture(entry);
  for (const accept of [undefined, '', 'br', 'gzip;q=0, *', 'gzip;q=0.2, identity;q=0.7']) {
    const response = await request(entry, accept);
    expectAsset(response, entry, null, plain.length);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(plain);
  }
});

test('malformed weights do not exclude identity or override a valid wildcard', async () => {
  const { plain, gzip } = fixture(entry);
  expectAsset(await request(entry, '*;q=.5'), entry, null, plain.length);
  expectAsset(await request(entry, 'gzip;q=2, *'), entry, 'gzip', gzip.length);
});

test('HEAD reports the selected representation without sending bytes', async () => {
  const { plain, gzip } = fixture(worker);
  for (const compressed of [true, false]) {
    const response = await request(worker, compressed ? 'gzip' : 'identity', 'HEAD');
    const bytes = compressed ? gzip : plain;
    expectAsset(response, worker, compressed ? 'gzip' : null, bytes.length);
    expect((await response.arrayBuffer()).byteLength).toBe(0);
  }
});

test('missing gzip falls back only when identity is acceptable', async () => {
  const response = await request(small, 'gzip');
  expectAsset(response, small, null, 1);
  expect(await response.text()).toBe('0');
  expect((await request(small, 'gzip, identity;q=0')).status).toBe(406);
  expect((await request(entry, '*;q=0')).status).toBe(406);
});

test('range offsets never slice the compressed stream', async () => {
  const range = 'bytes=0-3';
  const identity = await request(entry, 'gzip', 'GET', range);
  expect(identity.headers.has('content-encoding')).toBe(false);
  const { plain, gzip } = fixture(entry);
  const body = Buffer.from(await identity.arrayBuffer());
  expect(body).toEqual(identity.status === 206 ? plain.subarray(0, 4) : plain);
  const compressed = await request(entry, 'gzip, identity;q=0', 'GET', range);
  expectAsset(compressed, entry, 'gzip', gzip.length);
  expect(Buffer.from(await compressed.arrayBuffer())).toEqual(gzip);
});

test('the side tree and .gz suffix are not public URLs', async () => {
  const sidecar = gzipAssetPath(dist, join(dist, entry));
  expect((await request('/' + relative(root, sidecar), 'gzip')).status).toBe(404);
  expect((await request(entry + '.gz', 'gzip')).status).toBe(404);
});

test('rewritten HTML and bootstrap scripts stay uncompressed and uncached', async () => {
  const pages = [
    ['/', `https://example.invalid/build${entry}`],
    ['/pages-entry.js', 'data-pages-entry'],
    ['/orbit-worker.js?file=worker-avatar.js', worker],
    ['/orbit-engine.js', 'export default 1'],
  ] as const;
  for (const [path, fragment] of pages) {
    const response = await request(path, 'gzip');
    expect(response.status).toBe(200);
    expect(response.headers.has('content-encoding')).toBe(false);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toContain(fragment);
  }
});
