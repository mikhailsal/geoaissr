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
