import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import type { ServerMessage } from '../../shared/protocol';
import { startIsolatedFakeServer } from './helpers';

test.beforeAll(() => {
  mkdirSync('.gstack/tmp', { recursive: true });
  execFileSync('bun', [
    'build',
    'web/src/lib/maps-loader.ts',
    '--target=browser',
    '--outfile=.gstack/tmp/maps-loader-test.js',
  ]);
  execFileSync('bun', [
    'build',
    'web/src/lib/fake-canvas.ts',
    '--tsconfig-override',
    'tsconfig.web.json',
    '--target=browser',
    '--outfile=.gstack/tmp/fake-canvas-test.js',
  ]);
});

async function startRound(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill('Оля');
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Начать' }).click();
  await expect(page.getByTestId('fake-guess-map')).toBeVisible({ timeout: 12_000 });
  await expect(page.locator('.map-dock:not([inert])')).toHaveCount(1);
}

async function expectControlsAboveMap(dock: Locator, controls: Locator): Promise<void> {
  const [map, toolbar] = await Promise.all([dock.boundingBox(), controls.boundingBox()]);
  if (!map || !toolbar) throw new Error('The desktop map and its toolbar must both be visible');
  expect(toolbar.x).toBe(map.x);
  expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(map.y);
}

async function expectShortMapHits(page: Page, dock: Locator, sizes: Locator): Promise<void> {
  await page.setViewportSize({ width: 900, height: 560 });
  await expect(dock).toHaveCSS('width', '612px');
  await expect(page.locator('.timer-pill')).toBeVisible();
  await expectControlsAboveMap(dock, sizes);
  const hits = await sizes.evaluate((group) =>
    Array.from(group.querySelectorAll('button'), (button) => {
      const { left, right, top, bottom, width, height } = button.getBoundingClientRect();
      const xs = [left + 1, left + width / 2, right - 1];
      const ys = [top + 1, top + height / 2, bottom - 1];
      return xs.every((x) => ys.every((y) => button.contains(document.elementFromPoint(x, y))));
    }),
  );
  expect(hits).toEqual([true, true, true]);
  await page.setViewportSize({ width: 1568, height: 900 });
}

test('all three minimap sizes can be pinned without changing automatic hover expansion', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 2 });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1568, height: 900 });
    await startRound(page, server.hostUrl);
    const dock = page.getByRole('region', { name: 'Карта догадки' });
    const sizes = dock.getByRole('group', { name: 'Размер карты' });
    const shrink = sizes.getByRole('button', { name: 'Уменьшить размер карты' });
    const enlarge = sizes.getByRole('button', { name: 'Увеличить размер карты' });
    const pin = sizes.getByRole('button', { name: 'Зафиксировать размер карты' });

    await page.mouse.move(0, 0);
    await expect(dock).toHaveCSS('width', '340px');
    await expectControlsAboveMap(dock, sizes);
    await pin.focus();
    await expect(pin).toBeFocused();
    await pin.click();
    await dock.hover();
    await expect(dock).toHaveCSS('width', '340px');
    await pin.click();
    await dock.hover();
    await expect(dock).toHaveCSS('width', '560px');
    await page.mouse.move(0, 0);
    await expect(dock).toHaveCSS('width', '340px');

    await dock.hover();
    await enlarge.click();
    await expect(dock).toHaveCSS('width', '760px');
    await expect(dock).toHaveCSS('height', '570px');
    await expectControlsAboveMap(dock, sizes);
    await expect(enlarge).toBeDisabled();
    await page.mouse.move(0, 0);
    await expect(dock).toHaveCSS('width', '340px');
    await dock.hover();
    await expect(dock).toHaveCSS('width', '760px');
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(0, 0);
    await expect(dock).toHaveCSS('width', '760px');
    await expectShortMapHits(page, dock, sizes);
    await shrink.click();
    await page.mouse.move(0, 0);
    await expect(dock).toHaveCSS('width', '560px');
    await shrink.click();
    await page.mouse.move(0, 0);
    await expect(dock).toHaveCSS('width', '340px');
    await dock.hover();
    await expect(dock).toHaveCSS('width', '340px');
    await expect(shrink).toBeDisabled();

    await page.setViewportSize({ width: 375, height: 800 });
    await page.keyboard.press('m');
    await expect(dock).toHaveCSS('width', '375px');
    await expect(dock).toHaveCSS('height', '800px');
    await expect(sizes).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(dock).toBeHidden();
    await page.setViewportSize({ width: 1568, height: 900 });

    await page
      .getByTestId('fake-guess-map')
      .locator('canvas')
      .click({ position: { x: 100, y: 100 } });
    await page.getByRole('button', { name: 'Угадать' }).click();
    await page.getByRole('button', { name: 'Дальше', exact: true }).click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true', { timeout: 12_000 });
    await dock.hover();
    await expect(dock).toHaveCSS('width', '340px');
    await pin.press('Enter');
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    await expect(dock).toHaveCSS('width', '560px');
    await page.mouse.move(0, 0);
    await expect(dock).toHaveCSS('width', '340px');
  } finally {
    await server.stop();
  }
});

test.describe('wide touch screens', () => {
  test.use({ hasTouch: true });

  test('map sizing targets are visible and tappable without hover', async ({ page }) => {
    const server = await startIsolatedFakeServer({ rounds: 1 });
    try {
      await startRound(page, server.hostUrl);
      const sizes = page.getByRole('group', { name: 'Размер карты' });
      await expect(sizes).toHaveCSS('opacity', '1');
      const buttons = sizes.getByRole('button');
      await expect(buttons).toHaveCount(3);
      for (const button of await buttons.all()) {
        const box = await button.boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(44);
        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
      const pin = sizes.getByRole('button', { name: 'Зафиксировать размер карты' });
      await pin.tap();
      await expect(pin).toHaveAttribute('aria-pressed', 'true');
    } finally {
      await server.stop();
    }
  });
});

async function expectHiddenControlsPassThrough(sizes: Locator): Promise<void> {
  const hits = await sizes.evaluate((group) =>
    Array.from(group.querySelectorAll('button'), (button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      return hit !== null && !group.contains(hit);
    }),
  );
  expect(hits).toEqual([true, true, true]);
}

async function assertComparableMapMarkers(page: Page, bundle: string): Promise<void> {
  const fakeCanvasBundle = readFileSync('.gstack/tmp/fake-canvas-test.js', 'utf8');
  const markerBounds = await page.evaluate(
    async ({ source, pinSource }) => {
      const fake = (await import(
        URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
      )) as typeof import('../src/lib/fake-canvas');
      const pinModule = (await import(
        URL.createObjectURL(new Blob([pinSource], { type: 'text/javascript' }))
      )) as typeof import('../src/lib/maps-loader');
      const baseline = document.createElement('canvas');
      const marked = document.createElement('canvas');
      baseline.width = marked.width = 100;
      baseline.height = marked.height = 100;
      const baselineContext = baseline.getContext('2d');
      const context = marked.getContext('2d');
      if (!baselineContext || !context) throw new Error('2D canvas context unavailable');
      const camera = { centerLat: 0, centerLng: 0, zoom: 1 };
      fake.renderFakeMapCanvas(baselineContext, 100, 100, camera, [], []);
      fake.renderFakeMapCanvas(
        context,
        100,
        100,
        camera,
        [{ id: 'participant', label: '', lat: 0, lng: 0, fillHex: '#c81414', inkHex: '#000000' }],
        [],
      );
      const before = baselineContext.getImageData(0, 0, 100, 100).data;
      const after = context.getImageData(0, 0, 100, 100).data;
      const points: Array<{ x: number; y: number }> = [];
      for (let y = 35; y < 65; y += 1) {
        for (let x = 35; x < 65; x += 1) {
          const offset = (y * 100 + x) * 4;
          if (
            before[offset] !== after[offset] ||
            before[offset + 1] !== after[offset + 1] ||
            before[offset + 2] !== after[offset + 2]
          ) {
            points.push({ x, y });
          }
        }
      }
      const fakeDiameter =
        Math.max(...points.map((point) => point.x)) -
        Math.min(...points.map((point) => point.x)) +
        1;
      const pin = pinModule.buildPinElement({
        id: 'participant',
        lat: 0,
        lng: 0,
        fillHex: '#c81414',
        inkHex: '#000000',
        label: '',
      });
      document.body.appendChild(pin);
      const domDiameter = pin.getBoundingClientRect().width;
      pin.remove();
      return { fakeDiameter, domDiameter };
    },
    { source: fakeCanvasBundle, pinSource: bundle },
  );
  // Allow 3px for the fake 2px outline and subpixel rasterization.
  expect(markerBounds.fakeDiameter).toBeGreaterThan(0);
  expect(Math.abs(markerBounds.fakeDiameter - markerBounds.domDiameter)).toBeLessThanOrEqual(3);
}

// Value: protects=minimap opacity states, pin geometry under global CSS and comparable fake canvas marker size;
// fails_when=an active state stays translucent, idle stays opaque or marker dimensions diverge;
// why_new=existing game flow does not compare these map contracts; seam=none;
// no_claim=fake mode does not load Google tiles or dispatch live Google overlays.
test('round minimap opacity and real pin geometry', async ({ page }) => {
  const server = await startIsolatedFakeServer({ seedBot: true, rounds: 1 });
  try {
    await startRound(page, server.hostUrl);
    const dock = page.locator('.map-dock');
    // The size buttons show only while the pointer or the focus is on the map.
    const sizeControls = dock.locator('.size-controls');
    await page.mouse.move(0, 0);
    await expect(dock).toHaveCSS('opacity', '0.8');
    await expect(sizeControls).toHaveCSS('opacity', '0');
    await expectHiddenControlsPassThrough(sizeControls);
    await dock.hover();
    await expect(dock).toHaveCSS('opacity', '1');
    await expect(sizeControls).toHaveCSS('opacity', '1');
    await page.mouse.move(0, 0);
    await expect(sizeControls).toHaveCSS('opacity', '0');
    await expectHiddenControlsPassThrough(sizeControls);
    await dock.focus();
    await page.keyboard.press('Tab');
    const firstSize = sizeControls.getByRole('button').first();
    await expect(firstSize).toBeFocused();
    await expect(sizeControls).toHaveCSS('opacity', '1');
    await firstSize.blur();
    await expect(sizeControls).toHaveCSS('opacity', '0');
    await dock.getByRole('button', { name: 'Приблизить карту' }).focus();
    await expect(dock).toHaveCSS('opacity', '1');
    await expect(sizeControls).toHaveCSS('opacity', '1');
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    await page.keyboard.press('m');
    await expect(dock).toHaveCSS('opacity', '1');
    const bundle = readFileSync('.gstack/tmp/maps-loader-test.js', 'utf8');
    const geometry = await page.evaluate(async (source) => {
      const module = (await import(
        URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
      )) as typeof import('../src/lib/maps-loader');
      return [{}, { isAi: true }, { isTarget: true }].map((kind) => {
        const pin = module.buildPinElement({
          id: 'test',
          lat: 0,
          lng: 0,
          fillHex: 'red',
          inkHex: 'black',
          label: 'A',
          ...kind,
        });
        document.body.appendChild(pin);
        const rect = pin.getBoundingClientRect();
        const result = {
          width: rect.width,
          height: rect.height,
          radius: getComputedStyle(pin).borderRadius,
        };
        pin.remove();
        return result;
      });
    }, bundle);
    for (const pin of geometry) {
      expect(pin.width).toBe(pin.height);
      expect(pin.height).toBeLessThan(44);
      expect(pin.radius).not.toBe('5px');
      expect(Number.parseFloat(pin.radius)).toBeGreaterThanOrEqual(pin.width / 2);
    }
    await assertComparableMapMarkers(page, bundle);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Карта' }).click();
    // The sheet takes focus on open. Check that it stays opaque even after losing focus.
    await expect(dock).toBeFocused();
    await dock.blur();
    await page.mouse.move(-20, -20);
    expect(await dock.evaluate((element) => element.matches(':hover'))).toBe(false);
    expect(await dock.evaluate((element) => element.contains(document.activeElement))).toBe(false);
    await expect(dock).toHaveCSS('opacity', '1');
  } finally {
    await server.stop();
  }
});

// Value: protects=physical overlapping target click opens exact pano URL in a new tab;
// fails_when=target loses hit priority or open arguments differ; why_new=existing results flow has no target popup assertion;
// seam=none; no_claim=fake canvas does not exercise Google OverlayView.
test('results target opens Street View', async ({ page }) => {
  const server = await startIsolatedFakeServer({ seedBot: true, rounds: 1 });
  let target = { lat: 0, lng: 0 };
  try {
    await page.routeWebSocket('**/*', (socket) => {
      const remote = socket.connectToServer();
      remote.onMessage((message) => {
        if (typeof message !== 'string') {
          socket.send(message);
          return;
        }
        const parsed = JSON.parse(message) as ServerMessage;
        if (parsed.type === 'state' && parsed.view.results) {
          const results = parsed.view.results;
          target = { lat: results.targetLat, lng: results.targetLng };
          for (const entry of results.entries) {
            entry.lat = target.lat;
            entry.lng = target.lng;
          }
        }
        socket.send(JSON.stringify(parsed));
      });
    });
    await page.addInitScript(() => {
      window.open = (...args) => {
        (window as unknown as { openArgs: unknown[] }).openArgs = args;
        return null;
      };
    });
    await startRound(page, server.hostUrl);
    await page
      .getByTestId('fake-guess-map')
      .locator('canvas')
      .click({ position: { x: 100, y: 100 } });
    await page.getByRole('button', { name: 'Угадать' }).click();
    await expect(page.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 15_000 });
    const canvas = page.getByTestId('offline-results-map').locator('canvas');
    await expect(page.getByTestId('results-map')).toHaveCSS('opacity', '1');
    await canvas.click();
    expect(
      await page.evaluate(() => (window as unknown as { openArgs: unknown[] }).openArgs),
    ).toEqual([
      `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${target.lat},${target.lng}`,
      '_blank',
      'noopener,noreferrer',
    ]);
  } finally {
    await server.stop();
  }
});
