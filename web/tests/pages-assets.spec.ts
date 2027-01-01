import { expect, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import {
  ASSET_BUILD_FILE,
  ASSET_CDN_META,
  ORBIT_WORKER_BOOTSTRAP,
} from '../../shared/build-assets';
import { observeAudio, trace } from './audio-observer';
import { startIsolatedFakeServer } from './helpers';

const site = path.resolve(import.meta.dirname, '../../dist/pages');
const types: Record<string, string> = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

function assetHandler(requests: string[], served: string[], fail: (asset: string) => boolean) {
  return (req: IncomingMessage, res: ServerResponse) => {
    // Match the project prefix and content-addressed layout served by Pages.
    const name = /^\/geoaissr\/([a-f0-9]{64}\/(?:[\w-]+\/)?[\w.-]+)$/.exec(req.url ?? '')?.[1];
    res.setHeader('access-control-allow-origin', '*');
    if (!name) {
      res.writeHead(404).end();
      return;
    }
    requests.push(name);
    const file = path.join(site, name);
    if (fail(name) || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    served.push(name);
    res.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream');
    createReadStream(file).pipe(res);
  };
}

async function startPages(fail: (asset: string) => boolean) {
  const requests: string[] = [];
  const served: string[] = [];
  const server = createServer(assetHandler(requests, served, fail));
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing asset server port');
  return {
    requests,
    served,
    baseUrl: `http://127.0.0.1:${address.port}/geoaissr`,
    stop: () =>
      new Promise<void>((done) => {
        server.close(() => {
          done();
        });
        server.closeAllConnections();
      }),
  };
}

async function joinLobby(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill('Игрок');
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.locator('article canvas[data-avatar-renderer]').first()).toBeVisible({
    timeout: 15_000,
  });
}

test.beforeAll(() => {
  execFileSync('bun', ['run', 'scripts/package-pages-assets.ts'], { stdio: 'inherit' });
});

test('loads the Pages build and starts its avatar worker from the game origin', async ({
  page,
}) => {
  const pages = await startPages(() => false);
  const game = await startIsolatedFakeServer({ pagesAssetBase: pages.baseUrl });
  try {
    await observeAudio(page);
    await joinLobby(page, game.guestUrl);
    const base = await page.locator(`meta[name="${ASSET_CDN_META}"]`).getAttribute('content');
    expect(base).toMatch(/\/[a-f0-9]{64}\/$/);
    expect(base?.startsWith(pages.baseUrl + '/')).toBe(true);
    await expect
      .poll(async () => (await trace(page)).starts.map((source) => source.url))
      .toContain(`${base}audio/round-loop-suspense.ogg`);
    await expect.poll(async () => (await trace(page)).decoded).toContain(`${base}audio/swoosh.ogg`);
    expect(
      page
        .workers()
        .some((worker) => worker.url().startsWith(game.baseUrl + ORBIT_WORKER_BOOTSTRAP + '?')),
    ).toBe(true);
    expect(pages.served).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/\/assets\/index-[\w-]+\.js$/),
        expect.stringMatching(/\/assets\/index-[\w-]+\.css$/),
        expect.stringMatching(/\/assets\/worker-[\w-]+\.js$/),
        expect.stringMatching(/\/assets\/[\w-]+\.woff2$/),
        expect.stringMatching(/\/orbit-stage\/lunar-drift\.webp$/),
      ]),
    );
  } finally {
    await game.stop();
    await pages.stop();
  }
});

test('plays bundled audio when the published music is missing or an effect cannot decode', async ({
  page,
}) => {
  const music = '/audio/round-loop-suspense.ogg';
  const effect = '/audio/swoosh.ogg';
  const pages = await startPages((asset) => asset.endsWith(music));
  const game = await startIsolatedFakeServer({ pagesAssetBase: pages.baseUrl });
  try {
    await observeAudio(page);
    await page.route(
      (url) => url.href.startsWith(pages.baseUrl + '/') && url.pathname.endsWith(effect),
      (route) => route.fulfill({ contentType: 'audio/ogg', body: 'Not an audio recording.' }),
    );
    await joinLobby(page, game.guestUrl);
    await expect
      .poll(async () => (await trace(page)).starts.map((source) => source.url))
      .toContain(game.baseUrl + music);
    await expect.poll(async () => (await trace(page)).decoded).toContain(game.baseUrl + effect);
    expect(pages.requests.some((asset) => asset.endsWith(music))).toBe(true);
  } finally {
    await game.stop();
    await pages.stop();
  }
});

test('returns to local scripts, CSS, and the avatar worker when Pages files are missing', async ({
  page,
}) => {
  const pages = await startPages((asset) => !asset.endsWith('/' + ASSET_BUILD_FILE));
  const game = await startIsolatedFakeServer({ pagesAssetBase: pages.baseUrl });
  try {
    await joinLobby(page, game.guestUrl);
    await expect(page.locator('head link[rel="stylesheet"]')).toHaveAttribute(
      'href',
      /^\/assets\/index-[\w-]+\.css$/,
    );
    expect(pages.requests.some((asset) => /\/assets\/worker-[\w-]+\.js$/.test(asset))).toBe(true);
    expect(
      page
        .workers()
        .some((worker) => worker.url().startsWith(game.baseUrl + ORBIT_WORKER_BOOTSTRAP + '?')),
    ).toBe(true);
  } finally {
    await game.stop();
    await pages.stop();
  }
});

test('uses the bundled assets when the exact build is absent on Pages', async ({ page }) => {
  const pages = await startPages(() => true);
  const game = await startIsolatedFakeServer({ pagesAssetBase: pages.baseUrl });
  try {
    await page.goto(game.guestUrl);
    await expect(page.getByLabel('Ваше имя')).toBeVisible();
    await expect(page.locator('head link[rel="stylesheet"]')).toHaveAttribute(
      'href',
      /^\/assets\/index-[\w-]+\.css$/,
    );
    await expect(page.locator(`meta[name="${ASSET_CDN_META}"]`)).toHaveCount(0);
    expect(pages.requests).toEqual([expect.stringMatching(/\/asset-build\.txt$/)]);
  } finally {
    await game.stop();
    await pages.stop();
  }
});

test('recovers the local software renderer when the Pages engine chunk is missing', async ({
  page,
}) => {
  const pages = await startPages((asset) => /\/assets\/engine-[\w-]+\.js$/.test(asset));
  const game = await startIsolatedFakeServer({ pagesAssetBase: pages.baseUrl });
  try {
    const sockets: string[] = [];
    page.on('websocket', (socket) => sockets.push(socket.url()));
    await page.addInitScript(() => {
      Object.defineProperty(globalThis, 'OffscreenCanvas', {
        value: undefined,
        configurable: true,
      });
    });
    await joinLobby(page, game.guestUrl);
    expect(pages.requests.some((asset) => /\/assets\/engine-[\w-]+\.js$/.test(asset))).toBe(true);
    expect(pages.served.some((asset) => /\/assets\/index-[\w-]+\.js$/.test(asset))).toBe(true);
    expect(sockets).toHaveLength(1);
    await expect(page.getByRole('article', { name: 'Игрок', exact: true })).toHaveCount(1);
  } finally {
    await game.stop();
    await pages.stop();
  }
});

test('uses local entry and CSS when the proxy only allows same-origin assets', async ({ page }) => {
  const pages = await startPages(() => false);
  const game = await startIsolatedFakeServer({ pagesAssetBase: pages.baseUrl });
  try {
    await page.route(game.baseUrl + '/', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: {
          ...response.headers(),
          'content-security-policy': "script-src 'self'; style-src 'self' 'unsafe-inline'",
        },
      });
    });
    const response = await page.goto(game.guestUrl);
    expect(response?.headers()['content-security-policy']).toMatch(/script-src 'self'/);
    await expect(page.getByRole('heading', { name: 'geoaissr', exact: true })).toBeVisible();
    await expect(page.locator('head link[rel="stylesheet"]')).toHaveAttribute(
      'href',
      /^\/assets\/index-[\w-]+\.css$/,
    );
    await expect(page.locator(`meta[name="${ASSET_CDN_META}"]`)).toHaveCount(1);
  } finally {
    await game.stop();
    await pages.stop();
  }
});
