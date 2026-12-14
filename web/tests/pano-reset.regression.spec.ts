import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer, type ViteDevServer } from 'vite';

const fixture = `<script>
  import { tick } from 'svelte';
  import PanoView from '${path.resolve('web/src/components/PanoView.svelte')}';
  let round = $state(1);
  let move = $state(true);
  const startsCovered = new URLSearchParams(location.search).has('covered');
  let covered = $state(startsCovered);
  let preloadAllowed = $state(startsCovered);
  let heading = $state(0);
  window.reports = [];
  window.stopPreload = async () => { preloadAllowed = false; await tick(); };
  window.openShutter = async () => { covered = false; preloadAllowed = false; await tick(); };
  window.nextRound = () => { round = 2; };
  window.updateRound = async () => { move = !move; await tick(); };
</script>
<PanoView fakeMode={false} browserMapsKey="test" panoId={round === 1 ? 'first' : 'second'} fakeSceneIndex={0} roundNumber={round} moveEnabled={move} {covered} {preloadAllowed} bind:heading onPanoLoaded={(round, counted) => window.reports.push([round, counted])} onClientError={() => {}} />
<output data-testid="compass-heading">{heading}</output>`;
const mapsMock = `
const camera = window.camera = { pano: '', heading: 0, pitch: 0, zoom: 0 };
window.turns = [];
const listeners = new Map();
function emit(event) { listeners.get(event)?.forEach(callback => callback()); }
window.panoReady = () => emit('status_changed');
const pano = {
 getStatus: () => 'OK', getPano: () => camera.pano,
 getPov: () => ({heading: camera.heading, pitch: camera.pitch}),
 addListener(event, callback) {
   if (!listeners.has(event)) listeners.set(event, new Set());
   const callbacks = listeners.get(event);
   callbacks.add(callback);
   return {remove() { callbacks.delete(callback); }};
 }, setOptions() {},
 setPano(id) { camera.pano = id; },
 setPov(pov) {
   camera.heading = pov.heading; camera.pitch = pov.pitch;
   window.turns.push(camera.heading);
   emit('pov_changed');
 },
 setZoom(zoom) { camera.zoom = zoom; }
};
export async function mountReusableStreetView() { return pano; }
`;

let temp: string | undefined;
let server: ViteDevServer | undefined;
let panoUrl: string;

test.beforeAll(async () => {
  temp = mkdtempSync(path.resolve('web/src/pano-fixture-'));
  const fixturePath = path.join(temp, 'Fixture.svelte');
  writeFileSync(fixturePath, fixture);
  writeFileSync(
    path.join(temp, 'entry.js'),
    "import { mount } from 'svelte'; import Component from './Fixture.svelte'; mount(Component, { target: document.body });",
  );
  writeFileSync(
    path.join(temp, 'index.html'),
    '<!doctype html><html><body><script type="module" src="./entry.js"></script></body></html>',
  );
  server = await createServer({
    configFile: path.resolve('vite.config.ts'),
    server: { port: 0, proxy: {} },
    plugins: [
      {
        name: 'mock-pano-loader',
        enforce: 'pre',
        resolveId(source, importer) {
          if (source === '../lib/maps-loader' && importer?.endsWith('/PanoView.svelte'))
            return '\0mock-pano-loader';
        },
        load(id) {
          if (id === '\0mock-pano-loader') return mapsMock;
        },
      },
    ],
  });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('Missing Vite address');
  panoUrl = `http://localhost:${address.port}/src/${path.basename(temp)}/index.html`;
});

test.afterAll(async () => {
  try {
    await server?.close();
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
});

// QA attribution: /tmp/geoaissr-qa-20261116/qa-report-geoaissr-2026-11-16.md
// protects=round camera reset for a reused panorama; fails_when=zoom survives a new round or same-round updates reset movement; why_new=existing fake-mode tests do not exercise the Google panorama camera; seam=none; no_claim=Google service behavior.
test('resets the reused panorama camera once per round', async ({ page }) => {
  await page.goto(panoUrl);
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { camera?: { pano: string } }).camera?.pano),
    )
    .toBe('first');
  await page.evaluate(async () => {
    const state = window as unknown as {
      camera: { pano: string; heading: number; pitch: number; zoom: number };
      updateRound: () => Promise<void>;
    };
    Object.assign(state.camera, { pano: 'moved', heading: 80, pitch: 30, zoom: 3 });
    await state.updateRound();
  });
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { camera: object }).camera))
    .toEqual({ pano: 'moved', heading: 80, pitch: 30, zoom: 3 });
  await page.evaluate(() => {
    (window as unknown as { nextRound: () => void }).nextRound();
  });
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { camera: object }).camera))
    .toEqual({ pano: 'second', heading: 0, pitch: 0, zoom: 0 });
});

interface MockPanoWindow {
  camera: { pano: string; heading: number; pitch: number; zoom: number };
  turns: number[];
  reports: [number, boolean][];
  panoReady: () => void;
  stopPreload: () => Promise<void>;
  openShutter: () => Promise<void>;
}

async function loadCoveredPano(page: Page, panoUrl: string): Promise<void> {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(60_000);
  await page.goto(`${panoUrl}?covered`);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Partial<MockPanoWindow>).camera?.pano))
    .toBe('first');
}

async function expectStartingView(page: Page): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).camera)).toEqual({
    pano: 'first',
    heading: 0,
    pitch: 0,
    zoom: 0,
  });
  await expect(page.getByTestId('compass-heading')).toHaveText('0');
}

// protects=one full hidden sweep with the original load accounting; fails_when=a heading is skipped, the start is not restored or readiness restarts the sweep; seam=mock Street View; no_claim=tile caching or billing.
test('preloads the full circle once and restores the starting view', async ({ page }) => {
  await loadCoveredPano(page, panoUrl);
  await page.evaluate(() => {
    (window as unknown as MockPanoWindow).panoReady();
  });
  await page.clock.runFor(1_800);
  await page.evaluate(() => {
    (window as unknown as MockPanoWindow).panoReady();
  });
  await page.clock.runFor(1_800);
  await expectStartingView(page);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).turns)).toEqual([
    0, 60, 120, 180, 240, 300, 0,
  ]);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).reports)).toEqual([
    [1, true],
  ]);
});

// protects=the handoff while a sweep is in flight; fails_when=a stale timer overwrites the player's own view; seam=mock Street View and browser clock; no_claim=Google render timing.
test('cancels the sweep under the shutter before handing over the camera', async ({ page }) => {
  await loadCoveredPano(page, panoUrl);
  await page.evaluate(() => {
    (window as unknown as MockPanoWindow).panoReady();
  });
  await page.clock.runFor(300);
  await expect(page.getByTestId('compass-heading')).toHaveText('60');
  await page.evaluate(() => (window as unknown as MockPanoWindow).stopPreload());
  await expectStartingView(page);
  await page.evaluate(async () => {
    const state = window as unknown as MockPanoWindow;
    await state.openShutter();
    Object.assign(state.camera, { heading: 80, pitch: 30, zoom: 3 });
  });
  await page.clock.runFor(1_800);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).camera)).toEqual({
    pano: 'first',
    heading: 80,
    pitch: 30,
    zoom: 3,
  });
});

// protects=late Street View readiness after the shutter opened; fails_when=an active round starts a sweep; seam=mock Street View and browser clock; no_claim=network timing.
test('skips the sweep when the panorama becomes ready after the shutter opens', async ({
  page,
}) => {
  await loadCoveredPano(page, panoUrl);
  await page.evaluate(async () => {
    const state = window as unknown as MockPanoWindow;
    await state.openShutter();
    state.panoReady();
  });
  await page.clock.runFor(1_800);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).turns)).toEqual([0]);
});
