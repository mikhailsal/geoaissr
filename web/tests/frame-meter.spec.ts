import { expect, test, type Page } from '@playwright/test';
import {
  assertAxeClean,
  assertNoHorizontalOverflow,
  startIsolatedFakeServer,
  type StartedFakeApp,
} from './helpers';

let server: StartedFakeApp | undefined;

test.beforeAll(async () => {
  server = await startIsolatedFakeServer({ seedBot: true });
});

test.afterAll(async () => {
  await server?.stop();
});

async function enterLobby(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
  const notice = page.getByRole('button', { name: 'Понятно', exact: true });
  if (await notice.isVisible()) await notice.click();
}

test('the version switches the frame meter, and the browser remembers the choice', async ({
  page,
}) => {
  if (!server) throw new Error('E2E server was not initialized');
  await page.goto(server.hostUrl);
  await page.getByLabel('Ваше имя').fill('Хост');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await enterLobby(page);
  const stage = page.getByRole('region', { name: 'Сцена лобби' });
  const version = stage.getByTitle('Версия игры');
  const meter = stage.getByTitle(/^Кадров в секунду/u);
  const reading = /фигуры\s+\d+\s*\/\s*страница\s+\d+\s+к\/с/u;

  await expect(version).toHaveAttribute('aria-pressed', 'false');
  await expect(meter).toHaveCount(0);

  await version.click();
  await expect(version).toHaveAttribute('aria-pressed', 'true');
  await expect(meter).toHaveText(reading);
  await assertAxeClean(page, 'lobby with the frame meter');
  if (process.env.METER_SHOT) await page.screenshot({ path: process.env.METER_SHOT });
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(meter).toBeInViewport({ ratio: 1 });
  await assertNoHorizontalOverflow(page);
  if (process.env.METER_SHOT)
    await page.screenshot({ path: process.env.METER_SHOT.replace('.png', '-narrow.png') });
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.reload();
  await enterLobby(page);
  await expect(version).toHaveAttribute('aria-pressed', 'true');
  await expect(meter).toHaveText(reading);

  await version.click();
  await expect(meter).toHaveCount(0);
  await page.reload();
  await enterLobby(page);
  await expect(version).toHaveAttribute('aria-pressed', 'false');
  await expect(meter).toHaveCount(0);
});

// Value: protects=figure rate reads no figure while reduced motion holds every figure still;
// fails_when=movingViews counts views held still, so a still lobby reads 0 instead of a dash;
// why_new=the test above only runs with motion, so the reduced filter in movingViews is unseen;
// seam=none; no_claim=real frame rates (fake server, headless Chromium timing)
test('with reduced motion no figure is counted as moving', async ({ page }) => {
  if (!server) throw new Error('E2E server was not initialized');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(server.hostUrl);
  await page.getByLabel('Ваше имя').fill('Хост');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await enterLobby(page);
  const stage = page.getByRole('region', { name: 'Сцена лобби' });
  await stage.getByTitle('Версия игры').click();
  const meter = stage.getByTitle(/^Кадров в секунду/u);
  await expect(meter).toHaveText(/фигуры\s+—\s*\/\s*страница\s+\d+\s+к\/с/u);
});

// Value: protects=a browser that refuses storage for the meter key still opens the lobby and shows
// the meter on click, until the page reloads;
// fails_when=saved() loses its try/catch, so a refused getItem throws while the page loads and the
// lobby never shows the version switch;
// why_new=the first test runs with working storage, so neither catch block in
// frame-meter.svelte.ts runs;
// seam=none; no_claim=the catch in toggle() (without it the click still works and only a page
// error is logged), other storage failures, browsers that refuse every key
test('a browser that refuses storage still shows the meter until the page reloads', async ({
  page,
}) => {
  if (!server) throw new Error('E2E server was not initialized');
  await page.addInitScript(() => {
    type StorageCall = (this: Storage, ...args: string[]) => unknown;
    const methods = Storage.prototype as unknown as Record<string, StorageCall | undefined>;
    for (const name of ['getItem', 'setItem', 'removeItem']) {
      const original = methods[name];
      if (!original) continue;
      methods[name] = function (this: Storage, ...args: string[]): unknown {
        if (args[0] === 'geoaissr.frame-meter.v1') {
          throw new DOMException('storage refused', 'SecurityError');
        }
        return original.apply(this, args);
      };
    }
  });
  await page.goto(server.hostUrl);
  await page.getByLabel('Ваше имя').fill('Хост');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await enterLobby(page);
  const stage = page.getByRole('region', { name: 'Сцена лобби' });
  const version = stage.getByTitle('Версия игры');
  const meter = stage.getByTitle(/^Кадров в секунду/u);

  await version.click();
  await expect(version).toHaveAttribute('aria-pressed', 'true');
  await expect(meter).toHaveText(/фигуры\s+\d+\s*\/\s*страница\s+\d+\s+к\/с/u);

  await page.reload();
  await enterLobby(page);
  await expect(version).toHaveAttribute('aria-pressed', 'false');
  await expect(meter).toHaveCount(0);
});
