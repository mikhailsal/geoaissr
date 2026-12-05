import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ASSET_BUILD_FILE } from '../../shared/build-assets.ts';
import { createPagesAssets } from './pages-assets.ts';

const build = 'a'.repeat(64);
const nextBuild = 'b'.repeat(64);
const workerFile = 'worker-avatar.js';

async function startFixture(response: (path: string) => Response) {
  const dir = await mkdtemp(join(tmpdir(), 'geo-pages-assets-'));
  const requests: string[] = [];
  const origin = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      requests.push(path);
      return response(path);
    },
  });
  const url = new URL('geoaissr/', origin.url).href;
  return {
    url,
    requests,
    app: createPagesAssets(dir, url),
    setBuild: (id: string) => writeFile(join(dir, ASSET_BUILD_FILE), id),
    async writeWorker() {
      await mkdir(join(dir, 'assets'));
      await writeFile(join(dir, 'assets', workerFile), '');
    },
    async stop() {
      await origin.stop(true);
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test('a missing or malformed build marker keeps requests on the game origin', async () => {
  const fx = await startFixture(() => new Response(build));
  try {
    expect(await fx.app.getBase()).toBeNull();
    await fx.setBuild('invalid');
    expect(await fx.app.getBase()).toBeNull();
    expect(fx.requests).toEqual([]);
  } finally {
    await fx.stop();
  }
});

test('the same build shares a lookup and a new build checks Pages again', async () => {
  const fx = await startFixture(
    (path) => new Response(path.includes(nextBuild) ? nextBuild : build),
  );
  try {
    await fx.setBuild(build);
    const base = fx.url + build + '/';
    expect(await Promise.all([fx.app.getBase(), fx.app.getBase()])).toEqual([base, base]);
    expect(fx.requests).toEqual(['/geoaissr/' + build + '/' + ASSET_BUILD_FILE]);
    await fx.setBuild(nextBuild);
    expect(await fx.app.getBase()).toBe(fx.url + nextBuild + '/');
    expect(fx.requests).toHaveLength(2);
  } finally {
    await fx.stop();
  }
});

test('a different build marker keeps the worker import local', async () => {
  const fx = await startFixture(() => new Response(nextBuild));
  try {
    await fx.setBuild(build);
    await fx.writeWorker();
    expect(await fx.app.getBase()).toBeNull();
    const worker = await fx.app.worker(workerFile);
    expect(await worker?.text()).toBe('await import("/assets/worker-avatar.js")');
  } finally {
    await fx.stop();
  }
});

test('the worker bootstrap only references existing built workers', async () => {
  const fx = await startFixture(() => new Response(build));
  try {
    await fx.setBuild(build);
    expect(await fx.app.worker('')).toBeNull();
    expect(await fx.app.worker('index-app.js')).toBeNull();
    expect(await fx.app.worker(workerFile)).toBeNull();
    expect(fx.requests).toEqual([]);
    await fx.writeWorker();
    const worker = await fx.app.worker(workerFile);
    expect(await worker?.text()).toContain(fx.url + build + '/assets/' + workerFile);
  } finally {
    await fx.stop();
  }
});

test('a redirect cannot advertise a Pages build', async () => {
  const fx = await startFixture((path) =>
    path === '/elsewhere'
      ? new Response(build)
      : new Response(null, { status: 302, headers: { location: '/elsewhere' } }),
  );
  try {
    await fx.setBuild(build);
    expect(await fx.app.getBase()).toBeNull();
    expect(fx.requests).toEqual(['/geoaissr/' + build + '/' + ASSET_BUILD_FILE]);
  } finally {
    await fx.stop();
  }
});
