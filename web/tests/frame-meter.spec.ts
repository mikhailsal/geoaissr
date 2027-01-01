import { closeLobbyDialog } from './lobby-navigation';
import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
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
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await enterLobby(page);
  const stage = page.getByRole('region', { name: 'Сцена лобби' });
  const version = stage.getByTitle('Версия игры');
  const meter = stage.getByTitle(/^Кадров в секунду/u);
  // Both rates above zero: the figures' frames reach the meter, not only the page's.
  const reading = /фигуры\s+[1-9]\d*\s*\/\s*страница\s+[1-9]\d*\s+к\/с/u;

  await expect(version).toHaveAttribute('aria-pressed', 'false');
  await expect(meter).toHaveCount(0);

  await version.click();
  await expect(version).toHaveAttribute('aria-pressed', 'true');
  await expect(meter).toHaveText(reading);
  await assertAxeClean(page, 'lobby with the frame meter');
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(meter).toBeInViewport({ ratio: 1 });
  await assertNoHorizontalOverflow(page);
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

test('the page rate stays visible through a match and can be switched off at the final', async ({
  page,
}) => {
  const room = await startIsolatedFakeServer({ rounds: 1 });
  try {
    await page.goto(room.hostUrl);
    const version = page.getByTitle('Версия игры');
    const meter = page.getByTitle('Кадров в секунду: страница', { exact: true });
    const reading = /^\s*[1-9]\d*\s+к\/с\s*$/u;
    await expect(version).toBeVisible();
    await page.getByLabel('Ваше имя').fill('Хост');
    await page.getByTestId('diagnostics-consent').check();
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await enterLobby(page);
    await version.click();

    await page.getByRole('button', { name: 'Начать', exact: true }).click();
    await expect(meter).toBeInViewport();
    await expect(meter).toHaveText(reading);
    const canvas = page.getByTestId('fake-guess-map').locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 12_000 });
    // The map is mounted while the shutter still holds on the 0 and takes every pointer.
    await expect(page.locator('.loading-veil')).toHaveCount(0);
    const versionBox = await version.boundingBox();
    const playersBox = await page
      .getByRole('complementary', { name: 'Участники раунда' })
      .boundingBox();
    if (!versionBox || !playersBox) throw new Error('Round HUD did not render');
    // Value: protects=the gap above the player list lets the panorama receive input;
    // fails_when=the meter and list wrapper intercepts the gap; why_new=visibility alone misses hit targets;
    // seam=none; no_claim=hit testing uses the fake panorama.
    const hitPanorama = await page.evaluate(
      ([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-fake-pano="true"]'),
      [versionBox.x + 2, playersBox.y - 2] as const,
    );
    expect(hitPanorama).toBe(true);
    await page.setViewportSize({ width: 375, height: 667 });
    await expect(meter).toBeInViewport({ ratio: 1 });
    await assertNoHorizontalOverflow(page);
    const menu = page.getByRole('button', { name: 'Меню хоста' });
    await menu.click();
    // The meter overlaps the menu's left edge at this viewport width.
    await page
      .getByRole('menuitem', { name: 'Завершить партию' })
      .click({ position: { x: 3, y: 10 }, trial: true });
    await menu.click();
    await page.setViewportSize({ width: 1280, height: 720 });

    await canvas.click({ position: { x: 100, y: 100 } });
    await page.getByRole('button', { name: 'Угадать', exact: true }).click();
    const final = page.getByRole('button', { name: 'К итогам', exact: true });
    await expect(final).toBeVisible({ timeout: 12_000 });
    await expect(meter).toHaveText(reading);
    await final.click();
    const back = page.getByRole('button', { name: 'В лобби', exact: true });
    await expect(back).toBeVisible();
    await expect(meter).toHaveText(reading);
    await expect(version).toHaveAttribute('aria-pressed', 'true');
    await version.click();
    await expect(meter).toHaveCount(0);
    await back.click();
    await enterLobby(page);
    await expect(version).toHaveAttribute('aria-pressed', 'false');
  } finally {
    await room.stop();
  }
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
  await page.getByTestId('diagnostics-consent').check();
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
  await page.getByTestId('diagnostics-consent').check();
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

/** Where the lobby controls of the header stand, in page pixels. */
function headerControls(page: Page): Promise<number[][]> {
  return page
    .getByRole('region', { name: 'Сцена лобби' })
    .locator('header')
    .evaluate((header) =>
      [...header.querySelectorAll('nav button, .utilities button')].map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
      }),
    );
}

// Value: protects=the stage pager and the other header controls keep their places and stay
// clickable while the meter is shown;
// fails_when=the reading takes width in the header row: at 720 px it covered the next-page button;
// why_new=the tests above have one stage page, so no pager shares the row with the reading;
// seam=none; no_claim=upright phones under 390 px, where the controls may wrap to a second row
test('the meter leaves the header controls of a lobby with two stage pages in place', async ({
  browser,
}) => {
  const room = await startIsolatedFakeServer({ seedBot: true });
  const pages = await Promise.all(
    Array.from({ length: 4 }, () => ruPage(browser, { reducedMotion: 'reduce' })),
  );
  const [host, ...guests] = pages as [Page, ...Page[]];
  const join = async (page: Page, invitation: string, name: string): Promise<void> => {
    await page.goto(invitation);
    await page.getByLabel('Ваше имя').fill(name);
    await page.getByTestId('diagnostics-consent').check();
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await enterLobby(page);
  };
  try {
    await join(host, room.hostUrl, 'Хост');
    await Promise.all(guests.map((page, i) => join(page, room.guestUrl, `Гость ${i + 1}`)));
    const launcher = host.getByRole('button', { name: 'Список ИИ' });
    for (const count of [2, 3, 4]) {
      await launcher.click();
      const list = host.getByRole('dialog', { name: 'Список ИИ' });
      await list.getByRole('button', { name: 'Добавить ИИ' }).click();
      await expect(list.getByRole('listitem')).toHaveCount(count);
      await closeLobbyDialog(list);
      await expect(launcher).toBeFocused();
      await expect(host.getByRole('button', { name: /^Настройки ИИ: /u })).toHaveCount(
        Math.min(count, 3),
      );
    }
    const pager = host.getByRole('navigation', { name: 'Страницы сцены' });
    await expect(pager).toContainText('1 / 2');
    await pager.getByRole('button', { name: 'Следующие участники' }).click();
    await expect(pager).toContainText('2 / 2');
    await pager.getByRole('button', { name: 'Предыдущие участники' }).click();
    const next = pager.getByRole('button', { name: 'Следующие участники' });
    const version = host.getByTitle('Версия игры');
    const meter = host.getByTitle(/^Кадров в секунду/u);
    for (const [width, height] of [
      [390, 740],
      [568, 320],
      [653, 280],
      [720, 400],
      [1280, 720],
    ] as const) {
      await host.setViewportSize({ width, height });
      await version.click();
      await expect(meter).toBeInViewport({ ratio: 1 });
      await next.click({ trial: true });
      // Read after the clicks: right after a resize the header may still have its old layout.
      const shown = await headerControls(host);
      await version.click();
      await expect(meter).toHaveCount(0);
      await expect
        .poll(() => headerControls(host), { message: `Header controls at ${width}×${height}` })
        .toEqual(shown);
    }
  } finally {
    await Promise.all(pages.map((page) => page.close()));
    await room.stop();
  }
});
