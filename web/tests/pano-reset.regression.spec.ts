import { expect, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { compass, hudPosition, readCompass } from './blink-camera';
import type { ClientViewState, QuotaMetricView } from '../../shared/protocol';

const metric: QuotaMetricView = {
  used: 0,
  ceiling: 100,
  percent: 0,
  dailyAvg: null,
  projectedMonth: null,
  status: 'ok',
};
const loadingView: ClientViewState = {
  matchId: 'mock-match',
  gen: 1,
  phase: 'ROUND_LOADING',
  viewerId: 'host',
  viewerIsHost: true,
  viewerIsSpectator: false,
  hostConnected: true,
  fakeMode: false,
  roundNumber: 1,
  totalRounds: 2,
  roundDurationSec: 60,
  moveEnabled: true,
  map: 'standard',
  region: 'world',
  replyLanguage: 'en',
  aiWaitWindowSec: 0,
  showMatchStandings: false,
  pauseEveryRounds: 1,
  pushEnabled: false,
  pushSeconds: 15,
  allowBotPush: false,
  countryBonusEnabled: false,
  countryMultiplier: 1.3,
  countryScoreCap: 4000,
  roundGrowthEnabled: false,
  roundGrowthPercent: 5,
  roundGrowthStartRound: 2,
  startBlockedReasons: [],
  tunnel: { mode: 'local', status: 'local', inviteUrl: null, changedSinceStart: false },
  quota: {
    metrics: { static: metric, pano: metric, map: metric },
    staticUsed: 0,
    staticCeiling: 100,
    staticWorstCase: 0,
    panoUsed: 0,
    panoCeiling: 100,
    panoWorstCase: 0,
    mapUsed: 0,
    mapCeiling: 100,
    mapWorstCase: 0,
    needsResetConfirm: false,
    sufficient: true,
  },
  players: [
    {
      id: 'host',
      name: 'Хост',
      color: 'p-1',
      wins6h: 0,
      isHost: true,
      isSpectator: false,
      connected: true,
      panoLoaded: false,
      hasPin: false,
      confirmed: false,
      totalScore: 0,
      answeredRounds: 0,
      totalDistanceKm: 0,
    },
  ],
  bots: [],
  availableHarnesses: [],
  loading: {
    waitingFor: [],
    startedLoadingAt: 60_000,
    countdownStartsAt: null,
    countdownSeconds: null,
    panoId: 'first',
    fakeSceneIndex: 0,
  },
};
const activeRound: NonNullable<ClientViewState['active']> = {
  panoId: 'first',
  fakeSceneIndex: 0,
  endsAt: 125_000,
  allHumansConfirmed: false,
  myPin: null,
  myConfirmed: false,
  confirmedCount: 0,
  playingHumanCount: 1,
  botProgress: [],
};

const fixture = `<script>
  import { tick } from 'svelte';
  import PanoView from '${path.resolve('web/src/components/PanoView.svelte')}';
  let round = $state(1);
  let move = $state(true);
  const params = new URLSearchParams(location.search);
  const startsCovered = params.has('covered');
  const roundScreen = params.has('round-screen');
  let covered = $state(startsCovered);
  let preloadAllowed = $state(startsCovered);
  let heading = $state(0);
  let view = $state(${JSON.stringify(loadingView)});
  if (params.has('blink')) view.blinkSeconds = 1;
  let clockOffset = $state(0);
  window.adjustClock = async (ms) => { clockOffset = ms; await tick(); };
  let countdownSeconds = $state(null);
  let shutterHeld = $state(false);
  const noop = () => {};
  const roundComponent = roundScreen ? Promise.all([
    import('${path.resolve('web/src/screens/Round.svelte')}'),
    import('${path.resolve('web/src/styles/global.css')}'),
  ]).then(([module]) => module.default) : null;
  window.countDownTo = async (seconds) => { countdownSeconds = seconds; await tick(); };
  window.activateRound = async () => {
    view = { ...view, phase: 'ROUND_ACTIVE', loading: undefined, active: ${JSON.stringify(activeRound)} };
    if (view.blinkSeconds) view.active.blinkEndsAt = Date.now() + 1000;
    shutterHeld = true;
    countdownSeconds = 0;
    await tick();
  };
  window.revealRound = async () => { shutterHeld = false; countdownSeconds = null; await tick(); };
  window.reports = [];
  window.panoErrors = [];
  const report = (round, counted) => { window.reports.push([round, counted]); };
  const reportError = (source, code, message) => { window.panoErrors.push([source, code, message]); };
  window.stopPreload = async () => { preloadAllowed = false; await tick(); };
  window.openShutter = async () => { covered = false; preloadAllowed = false; await tick(); };
  window.nextRound = () => { round = 2; };
  window.updateRound = async () => { move = !move; await tick(); };
</script>
{#if roundScreen}
  {#await roundComponent then Round}
    <Round {view} browserMapsKey="test" localPin={null} submittingGuess={false}
      offlinePinWarning={false} mapsJsFatalError={null} remainingMs={60_000} {countdownSeconds}
      blinkRemainingMs={view.active?.blinkEndsAt ? view.active.blinkEndsAt - Date.now() - clockOffset : null}
      {shutterHeld} pinnedMapSize={null} onPanoLoaded={report} onClientError={reportError}
      onEditProfile={noop} onMapLoaded={noop} onSetPin={noop} onSubmitGuess={noop}
      onRetryRound={noop} onEndMatch={noop} />
  {/await}
{:else}
  <PanoView fakeMode={false} browserMapsKey="test" panoId={round === 1 ? 'first' : 'second'} fakeSceneIndex={0} roundNumber={round} moveEnabled={move} {covered} {preloadAllowed} bind:heading onPanoLoaded={report} onClientError={reportError} />
  <output data-testid="compass-heading">{heading}</output>
{/if}`;
const mapsMock = `
const params = new URLSearchParams(location.search);
const camera = window.camera = { pano: params.has('cached') ? 'first' : '', heading: 0, pitch: 0, zoom: 0 };
let status = 'OK';
window.turns = [];
const listeners = new Map();
window.captureTurn = () => {
  const queued = [...listeners.get('pov_changed')];
  window.deliverTurn = (heading) => {
    camera.heading = heading;
    queued.forEach(callback => callback());
  };
  return queued.length;
};
function emit(event) { listeners.get(event)?.forEach(callback => callback()); }
window.delayStatus = () => { status = null; };
window.panoReady = () => { status ??= 'OK'; emit('status_changed'); };
window.setPanoStatus = (next) => { status = next; emit('status_changed'); };
window.listenerCounts = () => ({
  status: listeners.get('status_changed')?.size ?? 0,
  pov: listeners.get('pov_changed')?.size ?? 0,
});
window.pointerClicks = 0;
const control = document.createElement('button');
control.type = 'button';
control.dataset.testid = 'street-view-control';
control.textContent = 'Street View camera';
control.style.cssText = 'position: absolute; left: 25%; top: 45%';
control.addEventListener('click', () => { window.pointerClicks += 1; });
control.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    pano.setPov({ heading: camera.heading + 45, pitch: camera.pitch });
  }
});
const pano = {
 getStatus: () => status, getPano: () => camera.pano,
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
export async function mountReusableStreetView(_key, host) {
  if (params.has('round-screen')) host.append(control);
  return pano;
}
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
    // Keep parallel fixtures out of this cache and prebundle the lazy Round dependency before use.
    cacheDir: path.join(temp, '.vite'),
    optimizeDeps: {
      entries: [path.join(temp, 'index.html')],
      include: ['@googlemaps/js-api-loader'],
    },
    server: { port: 0, proxy: {}, hmr: false },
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

interface Camera {
  pano: string;
  heading: number;
  pitch: number;
  zoom: number;
}

interface MockPanoWindow {
  captureTurn: () => number;
  deliverTurn: (heading: number) => void;
  camera: Camera;
  turns: number[];
  reports: [number, boolean][];
  panoReady: () => void;
  delayStatus: () => void;
  stopPreload: () => Promise<void>;
  openShutter: () => Promise<void>;
  countDownTo: (seconds: number) => Promise<void>;
  activateRound: () => Promise<void>;
  adjustClock: (ms: number) => Promise<void>;
  revealRound: () => Promise<void>;
  pointerClicks: number;
  panoErrors: [string, string, string][];
  setPanoStatus: (status: string) => void;
  listenerCounts: () => { status: number; pov: number };
  updateRound: () => Promise<void>;
  nextRound: () => void;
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

async function mountRound(page: Page, blink = false): Promise<void> {
  const origin = new URL(panoUrl).origin;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      await route.abort();
    } else if (url.pathname === '/src/lib/maps-loader.ts') {
      // Leave GuessMap mounted but replace its external provider. PanoView uses the Vite mock.
      await route.fulfill({
        contentType: 'text/javascript',
        body: `export async function mountReusableGuessMap() {
          return { setClickHandler() {}, resetView() {}, setPin() {}, triggerResize() {} };
        }
        export function loadGoogleMapsLibraries() {
          throw new Error('The ordinary panorama must use its Vite mock');
        }
        export function subscribeMapsAuthFailure() {
          throw new Error('The ordinary panorama must not mount the NMPZ viewer');
        }`,
      });
    } else {
      await route.continue();
    }
  });
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(60_000);
  await page.goto(`${panoUrl}?round-screen${blink ? '&blink' : ''}`);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Partial<MockPanoWindow>).camera?.pano))
    .toBe('first');
}

async function cameraState(page: Page): Promise<Camera> {
  return page.evaluate(() => (window as unknown as MockPanoWindow).camera);
}

async function turnsTaken(page: Page): Promise<number[]> {
  return page.evaluate(() => (window as unknown as MockPanoWindow).turns);
}

async function emitReady(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as MockPanoWindow).panoReady();
  });
}

async function countDownTo(page: Page, seconds: number): Promise<void> {
  await page.evaluate((value) => (window as unknown as MockPanoWindow).countDownTo(value), seconds);
  await expect(page.locator('.loading-veil .countdown')).toHaveText(String(seconds));
}

async function activateWithHeldZero(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as MockPanoWindow).activateRound());
  await expect(page.locator('.loading-veil .countdown')).toHaveText('0');
  // The HUD is mounted only in the active phase, even while the shutter still covers it.
  await expect(page.locator('.compass-tape')).toHaveAccessibleName('Направление: N, 0°');
}

async function clickStreetViewAtItsCoordinates(page: Page): Promise<void> {
  const box = await page.getByTestId('street-view-control').boundingBox();
  if (!box) throw new Error('Missing mock provider control');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function expectCoveredControlsInert(page: Page): Promise<void> {
  const control = page.getByTestId('street-view-control');
  await control.evaluate((button) => {
    button.focus();
  });
  await expect(control).not.toBeFocused();
  await page.keyboard.press('ArrowRight');
  await clickStreetViewAtItsCoordinates(page);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).pointerClicks)).toBe(0);
}

// Value: protects=the loading-to-active shutter handoff of the camera, compass and browser controls; fails_when=healthy loading cannot sweep, the sweep runs into the last second, or focus and pointer input go to the wrong surface; why_new=the standalone panorama fixture cannot prove countdown or input wiring; seam=none; no_claim=live tile warming or native Google keyboard behavior.
test('restores the Round camera at one and hands browser input over only after held zero', async ({
  page,
}) => {
  await mountRound(page);
  const start = { pano: 'first', heading: 0, pitch: 0, zoom: 0 };
  await expect(page.locator('.loading-veil .loading-label')).toHaveText('Загружаем панораму…');
  await expectCoveredControlsInert(page);
  expect(await turnsTaken(page)).toEqual([0]);
  await emitReady(page);
  await page.clock.runFor(300);
  expect(await cameraState(page)).toEqual({ ...start, heading: 60 });
  await countDownTo(page, 2);
  await page.clock.runFor(1_000);
  expect(await cameraState(page)).toEqual({ ...start, heading: 240 });

  await countDownTo(page, 1);
  expect(await cameraState(page)).toEqual(start);
  await page.clock.runFor(1_000);
  expect(await turnsTaken(page)).toEqual([0, 60, 120, 180, 240, 0]);
  await activateWithHeldZero(page);
  await expectCoveredControlsInert(page);
  expect(await turnsTaken(page)).toEqual([0, 60, 120, 180, 240, 0]);

  await page.evaluate(() => (window as unknown as MockPanoWindow).revealRound());
  await page.clock.runFor(500);
  await expect(page.locator('.loading-veil')).toHaveCount(0);
  const control = page.getByTestId('street-view-control');
  await control.focus();
  await expect(control).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await clickStreetViewAtItsCoordinates(page);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).pointerClicks)).toBe(1);
  await expect(page.locator('.compass-tape')).toHaveAccessibleName('Направление: NE, 45°');
  await page.clock.runFor(1_800);
  expect(await cameraState(page)).toEqual({ ...start, heading: 45 });
  expect(await turnsTaken(page)).toEqual([0, 60, 120, 180, 240, 0, 45]);
});

// Value: protects immediate camera restoration if the countdown skips one; fails when the held zero displays the swept heading or a queued turn survives; seam=mock Street View and browser clock.
test('restores the Round camera when a sweep jumps from two to held zero', async ({ page }) => {
  await mountRound(page);
  await countDownTo(page, 2);
  await emitReady(page);
  await page.clock.runFor(300);
  expect(await turnsTaken(page)).toEqual([0, 60]);

  await activateWithHeldZero(page);
  expect(await cameraState(page)).toEqual({ pano: 'first', heading: 0, pitch: 0, zoom: 0 });
  await page.clock.runFor(300);
  expect(await turnsTaken(page)).toEqual([0, 60, 0]);
});

// Value: protects=the starting view when readiness first arrives in the last second or repeats at active held zero; fails_when=either phase starts an unconsumed sweep; why_new=cancelling an earlier sweep cannot catch a late start because that sweep already used the one-shot key; seam=none; no_claim=live SDK event timing.
test('counts late readiness without starting a sweep at one or active held zero', async ({
  page,
}) => {
  await mountRound(page);
  await countDownTo(page, 1);
  await emitReady(page);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).reports)).toEqual([
    [1, true],
  ]);
  await page.clock.runFor(350);
  expect(await turnsTaken(page)).toEqual([0]);

  await activateWithHeldZero(page);
  await emitReady(page);
  await page.clock.runFor(350);
  expect(await turnsTaken(page)).toEqual([0]);
});

// Value: protects=the starting camera and visible error when Street View fails during a sweep; fails_when=the sweep keeps turning, the camera is not restored, or the provider error is dropped; why_new=existing cancellation only toggles permission and the provider previously always reported OK; seam=none; no_claim=real provider failure and recovery rates.
test('restores and reports a non-OK provider status mid-sweep', async ({ page }) => {
  await loadCoveredPano(page, panoUrl);
  await emitReady(page);
  await page.clock.runFor(300);
  await expect(page.getByTestId('compass-heading')).toHaveText('60');
  await page.evaluate(() => {
    (window as unknown as MockPanoWindow).setPanoStatus('ZERO_RESULTS');
  });
  await expectStartingView(page);
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText('Панорама не загрузилась');
  expect(await alert.evaluate((element) => element.closest('[inert]') === null)).toBe(true);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).panoErrors)).toEqual([
    ['pano', 'ZERO_RESULTS', 'StreetView status: ZERO_RESULTS'],
  ]);
  await page.clock.runFor(1_800);
  expect(await turnsTaken(page)).toEqual([0, 60, 0]);
});

// Value: protects=the replacement panorama when readiness or a queued turn belongs to a different ID; fails_when=the old sweep starts on or resets the replacement camera; why_new=existing tests never change provider identity while the same sweep is eligible; seam=none; no_claim=which identity changes the live SDK emits.
test('leaves a different panorama alone at readiness and at the next sweep step', async ({
  page,
}) => {
  await loadCoveredPano(page, panoUrl);
  const replacement = { pano: 'replacement', heading: 80, pitch: 30, zoom: 3 };
  await page.evaluate((camera) => {
    Object.assign((window as unknown as MockPanoWindow).camera, camera);
  }, replacement);
  await emitReady(page);
  await page.clock.runFor(300);
  expect(await cameraState(page)).toEqual(replacement);
  expect(await turnsTaken(page)).toEqual([0]);

  await page.evaluate(() => {
    Object.assign((window as unknown as MockPanoWindow).camera, {
      pano: 'first',
      heading: 0,
      pitch: 0,
      zoom: 0,
    });
  });
  await emitReady(page);
  await page.clock.runFor(300);
  expect(await cameraState(page)).toMatchObject({ pano: 'first', heading: 60 });
  await page.evaluate((camera) => {
    Object.assign((window as unknown as MockPanoWindow).camera, camera);
  }, replacement);
  await page.clock.runFor(1_800);
  expect(await cameraState(page)).toEqual(replacement);
  expect(await turnsTaken(page)).toEqual([0, 60]);
});

// Value: protects=a cached panorama sweeping without a new status event and a provider rebind retiring the old sweep and subscriptions; fails_when=cached readiness is ignored or the old sweep writes through to the rebound provider; why_new=other sweeps manually emit readiness and the existing rebind has no live sweep; seam=none; no_claim=Google cache residency or event ordering.
test('sweeps a cached panorama and retires its pending turn on rebind', async ({ page }) => {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(60_000);
  await page.goto(`${panoUrl}?covered&cached`);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Partial<MockPanoWindow>).reports))
    .toEqual([[1, true]]);
  await page.clock.runFor(300);
  await expect(page.getByTestId('compass-heading')).toHaveText('60');

  // An options rebind keeps the same ID, so identity alone cannot stop a leaked timer.
  await page.evaluate(() => (window as unknown as MockPanoWindow).updateRound());
  await expectStartingView(page);
  await page.clock.runFor(300);
  expect(await turnsTaken(page)).toEqual([0, 60, 0]);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).listenerCounts())).toEqual(
    {
      status: 1,
      pov: 1,
    },
  );

  await page.evaluate(() => {
    (window as unknown as MockPanoWindow).nextRound();
  });
  await expect
    .poll(() => cameraState(page))
    .toEqual({ pano: 'second', heading: 0, pitch: 0, zoom: 0 });
  await emitReady(page);
  await page.clock.runFor(300);
  expect(await turnsTaken(page)).toEqual([0, 60, 0, 0, 60]);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).reports)).toEqual([
    [1, true],
    [2, true],
  ]);
});

// Value: protects=the Blink cutoff across clock corrections; fails_when=the camera returns after a backwards clock adjustment; why_new=the original clock only moved forward; seam=none; no_claim=real network timing.
test('one-second Blink opens immediately and removes only the camera at the deadline', async ({
  page,
}) => {
  await mountRound(page, true);
  await emitReady(page);
  await page.evaluate(() => (window as unknown as MockPanoWindow).activateRound());
  await page.clock.runFor(1);
  await expect(page.locator('.loading-veil')).toHaveCount(0);
  const map = page.locator('.map-dock:not([inert])');
  await expect(map).toBeVisible();
  await clickStreetViewAtItsCoordinates(page);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).pointerClicks)).toBe(1);
  await page.clock.runFor(998);
  await expect(page.getByTestId('street-view-control')).toBeVisible();
  await page.clock.runFor(1);
  await expect(page.getByText('Время вышло, дальше по памяти')).toBeVisible();
  await expect(page.getByTestId('street-view-control')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).listenerCounts())).toEqual(
    { status: 0, pov: 0 },
  );
  await expect(map).toBeVisible();
  await page.evaluate(() => (window as unknown as MockPanoWindow).adjustClock(-500));
  await expect(page.getByText('Время вышло, дальше по памяти')).toBeVisible();
  await expect(page.getByTestId('street-view-control')).toHaveCount(0);
  await expect(map).toBeVisible();
});

// protects=real north at cutoff; fails_when=zero disappears or an unpainted or queued turn moves the tape; no_claim=live provider timing.
test('Blink freezes a visible 0° instead of the latest callback and ignores a detached listener', async ({
  page,
}) => {
  await mountRound(page, true);
  await emitReady(page);
  await page.evaluate(() => (window as unknown as MockPanoWindow).activateRound());
  await page.clock.runFor(20);
  const captured = await page.evaluate(() => (window as unknown as MockPanoWindow).captureTurn());
  expect(captured).toBe(1);
  const turn = async (heading: number) =>
    page.evaluate((degrees) => {
      (window as unknown as MockPanoWindow).deliverTurn(degrees);
    }, heading);
  await turn(90);
  await page.clock.runFor(20);
  await expect(compass(page)).toHaveAccessibleName('Направление: E, 90°');
  const east = await readCompass(page);
  await turn(0);
  await page.clock.runFor(959);
  await expect(compass(page)).toHaveAccessibleName('Направление: N, 0°');
  const north = await readCompass(page);
  expect(north.transform).not.toBe(east.transform);
  const position = await hudPosition(page);
  // At 999 ms the next animation frame falls after the 1000 ms Blink deadline.
  await turn(1);
  await page.clock.runFor(1);
  await expect(page.getByText('Время вышло, дальше по памяти')).toBeVisible();
  await expect(page.getByTestId('street-view-control')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).listenerCounts())).toEqual(
    { status: 0, pov: 0 },
  );
  expect(await readCompass(page)).toEqual(north);
  expect(await hudPosition(page)).toEqual(position);
  await turn(225);
  await page.clock.runFor(32);
  expect((await cameraState(page)).heading).toBe(225);
  expect(await readCompass(page)).toEqual(north);
});

// protects=frame-committed Blink turns; fails_when=provider animation starves the tape or a final uncommitted turn flashes before expiry; no_claim=live provider timing.
test('Blink keeps up with consecutive animation-frame turns and freezes the last committed one', async ({
  page,
}) => {
  await mountRound(page, true);
  await emitReady(page);
  await page.evaluate(() => (window as unknown as MockPanoWindow).activateRound());
  await page.clock.runFor(951);
  const north = await readCompass(page);
  expect(north.name).toBe('Направление: N, 0°');
  const captured = await page.evaluate(() => {
    const provider = window as unknown as MockPanoWindow;
    const count = provider.captureTurn();
    let degrees = 0;
    const turn = () => {
      degrees += 45;
      // Queue the provider's next callback ahead of the tape's pending frame.
      if (degrees < 180) requestAnimationFrame(turn);
      provider.deliverTurn(degrees);
    };
    requestAnimationFrame(turn);
    return count;
  });
  expect(captured).toBe(1);
  await page.clock.runFor(16);
  expect((await cameraState(page)).heading).toBe(45);
  expect(await readCompass(page)).toEqual(north);
  await page.clock.runFor(16);
  const east = await readCompass(page);
  expect(east.name).toBe('Направление: E, 90°');
  expect(east.transform).not.toBe(north.transform);
  // The third callback runs in the final frame before the 1000 ms cutoff.
  await page.clock.runFor(16);
  expect((await cameraState(page)).heading).toBe(135);
  expect(await readCompass(page)).toEqual(east);
  await page.clock.runFor(1);
  await expect(page.getByText('Время вышло, дальше по памяти')).toBeVisible();
  await expect(page.getByTestId('street-view-control')).toHaveCount(0);
  expect(await readCompass(page)).toEqual(east);
  await page.clock.runFor(16);
  expect((await cameraState(page)).heading).toBe(180);
  expect(await readCompass(page)).toEqual(east);
});

// Value: protects=usage accounting across Blink expiry; fails_when=an outstanding load is lost or counted twice; why_new=earlier tests delivered status before expiry; seam=none; no_claim=real provider billing.
test('Blink accounts once for a pending panorama and detaches its listeners', async ({ page }) => {
  await checkBlinkLoad(page, false);
});

test('Blink counts a delayed status only when the panorama closes', async ({ page }) => {
  await checkBlinkLoad(page, true);
});

async function checkBlinkLoad(page: Page, delayed: boolean): Promise<void> {
  await mountRound(page, true);
  if (delayed) {
    await page.evaluate(() => {
      (window as unknown as MockPanoWindow).delayStatus();
    });
  }
  await page.evaluate(() => (window as unknown as MockPanoWindow).activateRound());
  await page.clock.runFor(1);
  await expect(page.locator('.loading-veil')).toHaveCount(0);
  await page.clock.runFor(998);
  await expect(page.getByTestId('street-view-control')).toBeVisible();
  if (delayed) {
    expect(await page.evaluate(() => (window as unknown as MockPanoWindow).reports)).toEqual([]);
  }
  await page.clock.runFor(1);
  await expect(page.getByText('Время вышло, дальше по памяти')).toBeVisible();
  await emitReady(page);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).reports)).toEqual([
    [1, true],
  ]);
  expect(await page.evaluate(() => (window as unknown as MockPanoWindow).listenerCounts())).toEqual(
    { status: 0, pov: 0 },
  );
}
