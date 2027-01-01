import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { transformWithEsbuild } from 'vite';
import type { ClientMessage, ClientViewState, ServerMessage } from '../../shared/protocol';
import {
  MATCH_RECORD_VERSION,
  profilesFileSchema,
  type MatchRecord,
} from '../../shared/storage-schemas';
import { startIsolatedFakeServer, type StartedFakeApp } from './helpers';
import { closeLobbyDialog, openLobbyDialog } from './lobby-navigation';

// Only the width requires the SDK here: a level 90° still could match this direction.
const opening = { heading: 137.4, pitch: 0, horizontalFov: 180 };
const panoId = 'fake-moscow';
const wide = { width: 1280, height: 720 };
const classic = { width: 1024, height: 768 };

function seedInteractive(app: StartedFakeApp) {
  const profiles: unknown = JSON.parse(
    readFileSync(path.join(app.dataDir, 'profiles.json'), 'utf8'),
  );
  const host = profilesFileSchema.parse(profiles).profiles[0];
  if (!host) throw new Error('Missing registered host');
  const id = 'original-seat';
  const profileId = host.profileId;
  const exposedAtMs = Date.now() - 120_000;
  const record: MatchRecord = {
    version: MATCH_RECORD_VERSION,
    matchId: 'original-interactive',
    startedAt: new Date(exposedAtMs - 5000).toISOString(),
    endedAt: new Date(exposedAtMs + 20_000).toISOString(),
    map: 'standard',
    region: 'world',
    plannedRounds: 1,
    playedRounds: 1,
    moveEnabled: true,
    participants: [
      {
        id,
        profileId,
        name: host.nick,
        color: host.color,
        isAi: false,
        rank: 1,
        totalScore: 300,
        answeredRounds: 1,
        totalDistanceKm: 1842,
      },
    ],
    humanVsAi: { visible: false, humansTotal: 300, aiTotal: 0 },
    rounds: [
      {
        roundNumber: 1,
        countryId: 'RUS',
        countryName: 'Russia',
        targetLat: 55.7558,
        targetLng: 37.6173,
        fakeSceneIndex: 0,
        humanWaitMs: null,
        bots: [],
        answers: [{ id, lat: 52.52, lng: 13.405, roundScore: 300, distanceKm: 1842 }],
        privateOpening: {
          panoId,
          ...opening,
          camera: { mode: 'moving' },
          roundDurationSec: 60,
          attempts: [
            {
              id,
              profileId,
              exposedAtMs,
              outcome: 'confirmed',
              elapsedMs: 16400,
              clockShortened: false,
            },
          ],
        },
      },
    ],
  };
  appendFileSync(path.join(app.dataDir, 'matches.jsonl'), JSON.stringify(record) + '\n');
}

// Load the same instrumented Street View as the camera regressions, plus the inert guess map
// needed by the full round screen. No provider script, image or tile leaves the browser.
async function installSdk(page: Page, app: StartedFakeApp) {
  const file = 'web/tests/street-view-sdk-fixture.ts';
  const sdk = await transformWithEsbuild(readFileSync(file, 'utf8'), file, {
    format: 'iife',
    globalName: 'sdkFixture',
  });
  await page.addInitScript({
    content: `${sdk.code}
    sdkFixture.installStreetViewFixture();
    const loadFixture = google.maps.importLibrary;
    google.maps.importLibrary = async () => {
      const library = await loadFixture();
      library.event.clearListeners = () => {};
      library.Map = class {
        resize() {}
        setCenter() {}
        setZoom() {}
        addListener() { return { remove() {} }; }
      };
      return library;
    };`,
  });
  const requests: string[] = [];
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== app.baseUrl || url.pathname.startsWith('/thumb/')) {
      requests.push(url.pathname);
      await route.abort();
    } else await route.continue();
  });
  return requests;
}

type Receipt = Extract<ClientMessage, { type: 'pano_loaded' | 'view_rendered' }>;

// Keep the real server's camera projection and receipt validation. Only select the SDK adapter
// instead of the fake canvas. countedLoad is the billing signal, not an actual provider charge.
async function observe(page: Page) {
  const views: ClientViewState[] = [];
  const diagnostics: Extract<ClientMessage, { type: 'client_error' }>[] = [];
  const accepted: Receipt[] = [];
  const sent: Receipt[] = [];
  await page.routeWebSocket('**/*', (socket) => {
    const upstream = socket.connectToServer();
    const pending = new Map<number, Receipt>();
    socket.onMessage((message) => {
      const cmd = JSON.parse(message.toString()) as ClientMessage;
      if (cmd.type === 'client_error') diagnostics.push(cmd);
      if (cmd.type === 'pano_loaded' || cmd.type === 'view_rendered') {
        pending.set(cmd.seq, cmd);
        sent.push(cmd);
      }
      upstream.send(message);
    });
    upstream.onMessage((message) => {
      const msg = JSON.parse(message.toString()) as ServerMessage;
      if (msg.type === 'hello_ok' || msg.type === 'profile_login_ok')
        msg.browserMapsKey = 'fixture';
      if (msg.type === 'ack') {
        const receipt = pending.get(msg.seq);
        if (receipt && msg.result === 'ok') accepted.push(receipt);
        pending.delete(msg.seq);
      }
      if (msg.type === 'state' && (msg.view.loading || msg.view.active)) {
        views.push(msg.view);
        socket.send(JSON.stringify({ ...msg, view: { ...msg.view, fakeMode: false } }));
      } else socket.send(JSON.stringify(msg));
    });
  });
  return { views, accepted, sent, diagnostics };
}

type Wire = Awaited<ReturnType<typeof observe>>;

async function startReplay(page: Page, app: StartedFakeApp, blink: boolean, missing = false) {
  await page.goto(app.hostUrl);
  await page.getByLabel('Ваше имя').fill('Оля');
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
  seedInteractive(app);
  await page.goto('about:blank');
  await app.restart();
  const requests = await installSdk(page, app);
  const wire = await observe(page);
  const url = new URL(app.hostUrl);
  url.searchParams.set('opening', '1');
  url.searchParams.set('fixed', '1');
  if (missing) url.searchParams.set('unavailable', '1');
  await page.goto(url.href);
  const settings = await openLobbyDialog(page, 'Настройки партии');
  await settings.getByTestId('map-select').selectOption('dejavu');
  await expect(settings.getByTestId('dejavu-count')).toHaveText('Общих панорам: 1');
  const camera = settings.getByRole('group', { name: 'Режим панорамы' });
  const mode = camera.getByRole('checkbox', { name: blink ? 'Blink' : 'NMPZ', exact: true });
  await mode.check();
  await camera.getByRole('checkbox', { name: 'С движением', exact: true }).uncheck();
  await expect(mode).toBeDisabled();
  if (blink) {
    await camera.getByRole('radio', { name: 'NMPZ', exact: true }).check();
    const duration = camera.getByLabel('Время просмотра панорамы (с)');
    await duration.fill('3');
    await duration.press('Tab');
  }
  await closeLobbyDialog(settings);
  await page.getByRole('button', { name: 'Начать', exact: true }).click();
  return { wire, requests, host: page.getByTestId('google-panorama') };
}

async function expectCamera(host: Locator) {
  await expect(host).toHaveAttribute('data-pano', panoId);
  await expect(host).toHaveAttribute(
    'data-pov',
    JSON.stringify({ heading: opening.heading, pitch: opening.pitch }),
  );
  await expect(host).toHaveAttribute('data-zoom', '0');
}

async function expectLocked(host: Locator) {
  await expectCamera(host);
  for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart', 'dblclick']) {
    await host.dispatchEvent(type);
  }
  await expect(host).toHaveAttribute('data-camera-inputs', '0');
  await host.dispatchEvent('mock-sdk-camera-change');
  await expectCamera(host);
}

async function expectRender(host: Locator, wire: Wire, mounts: number) {
  await expect.poll(() => wire.accepted.length).toBe(mounts * 2 - 1);
  expect(wire.accepted.at(-1)).toMatchObject({
    type: 'pano_loaded',
    roundNumber: 1,
    countedLoad: true,
  });
  expect(wire.sent).toEqual(wire.accepted);
  await host.dispatchEvent('mock-status');
  await expect.poll(() => wire.accepted.length).toBe(mounts * 2);
  const active = wire.views.at(-1);
  expect(active?.active).toMatchObject({ opening, panoId });
  expect(wire.accepted.at(-1)).toMatchObject({
    type: 'view_rendered',
    matchId: active?.matchId,
    gen: active?.gen,
    roundNumber: 1,
    ...opening,
  });
}

function expectPrivate(wire: Wire) {
  const prepared = wire.views.find((v) => v.loading?.nmpzFrame);
  expect(prepared?.loading).toMatchObject({ opening, panoId });
  expect(JSON.stringify(wire.views)).not.toMatch(
    /"(?:previous|previousByProfile|privateOpening|candidates|profiles|dejavuCount)"|original-interactive|original-seat/,
  );
}

test('180° interactive → NMPZ locks the SDK on both aspect ratios, including reconnect and failure', async ({
  page,
}) => {
  await page.setViewportSize(wide);
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  try {
    const { wire, requests, host } = await startReplay(page, app, false);
    await expectRender(host, wire, 1);
    await expectLocked(host);
    await page.setViewportSize(classic);
    await expectLocked(host);
    await page.reload();
    await expectRender(host, wire, 2);
    await expectLocked(host);
    await page.evaluate(() => {
      const url = new URL(location.href);
      url.searchParams.set('unavailable', '1');
      history.replaceState(null, '', url);
    });
    await page.reload();
    const fixed = page.locator('[data-controls=nmpz]');
    await expect(fixed.getByRole('alert')).toBeVisible();
    await expect(fixed.locator('img')).toHaveCount(0);
    expect(wire.sent).toHaveLength(4);
    expect(requests).toEqual([]);
    expectPrivate(wire);
  } finally {
    await app.stop();
  }
});

test('Blink removes the locked SDK and reconnect cannot recover its opening after expiry', async ({
  page,
}) => {
  await page.setViewportSize(classic);
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  try {
    const { wire, requests, host } = await startReplay(page, app, true);
    await expectRender(host, wire, 1);
    await expectCamera(host);
    const expired = page.getByText('Время вышло, дальше по памяти');
    await expect(expired).toBeVisible();
    await expect(host).toHaveCount(0);
    await page.reload();
    await expect(expired).toBeVisible();
    await expect(host).toHaveCount(0);
    const scene = wire.views.at(-1)?.active;
    expect(scene?.blinkEndsAt).toBeDefined();
    expect(scene?.opening).toBeUndefined();
    expect(scene?.panoId).toBeUndefined();
    expect(scene?.nmpzFrame).toBeUndefined();
    expect(wire.sent).toHaveLength(2);
    expect(requests).toEqual([]);
    expectPrivate(wire);
  } finally {
    await app.stop();
  }
});

// Value: protects=first-mount failure signal; fails_when=locked SDK only hides the missing view locally or sends readiness;
// why_new=reload failures happen after play starts; seam=SDK fixture and authenticated socket; no_claim=provider metadata miss
test('initial locked ZERO_RESULTS reports this loading generation before any readiness', async ({
  page,
}) => {
  await page.setViewportSize(wide);
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  try {
    const { wire } = await startReplay(page, app, false, true);
    await expect.poll(() => wire.diagnostics.some((d) => d.code === 'ZERO_RESULTS')).toBe(true);
    const prepared = wire.views.find((view) => view.loading?.nmpzFrame);
    expect(prepared?.loading?.panoId).toBe(panoId);
    expect(wire.diagnostics).toContainEqual(
      expect.objectContaining({ source: 'pano', code: 'ZERO_RESULTS', gen: prepared?.gen }),
    );
    expect(wire.sent).toEqual([]);
    expectPrivate(wire);
  } finally {
    await app.stop();
  }
});
