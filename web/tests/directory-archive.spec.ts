import { capture } from './results-screens';
import { expect, test } from '@playwright/test';
import { enroll, startRooms } from './account-rooms-helpers';

// /ship: Value: protects=opening and exiting statistics from an empty directory;
// fails_when=statistics require a seat or closing the archive loses the directory;
// why_new=in-room statistics do not exercise this entry; seam=none; no_claim=historical frame rendering.
test('directory statistics open and return without creating a room', async ({ page }) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'archive-owner');
    const version = await page.getByTitle('Версия игры').innerText();
    await page.getByTitle('Версия игры').click();
    await expect(page.getByTitle(/^Кадров в секунду/)).toHaveText(/[1-9]\d* к\/с/);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика' });
    await expect(dialog.getByText('geoaissr', { exact: true })).toBeVisible();
    await expect(dialog.getByTitle('Версия игры')).toHaveText(version);
    await expect(dialog.getByTitle(/^Кадров в секунду/)).toBeVisible();
    await dialog.getByTitle('Версия игры').click();
    await expect(page.getByTitle(/^Кадров в секунду/)).toHaveCount(0);
    await expect(dialog.getByText(/Сыграйте первую партию/)).toBeVisible();
    await dialog.getByRole('button', { name: 'К комнатам' }).first().click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Пока нет открытых комнат')).toBeVisible();
  } finally {
    await server.stop();
  }
});

// Value: the suggested name survives a successful creation but never replaces an edit on refresh.
test('the panorama offers a profile default, then the last room name on this device', async ({
  page,
}) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'explorer');
    const field = page.getByLabel('Название комнаты');
    await expect(field).toHaveValue('Комната · explorer');
    await expect(page.getByText('geoaissr', { exact: true })).toBeVisible();
    await expect(page.getByTitle('Версия игры')).toHaveText(/^v\d+\.\d+\.\d+$/);
    const art = page.locator('img.landscape');
    await expect
      .poll(() => art.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await field.fill('  Перевал  ');
    const refresh = page.waitForResponse((r) => r.url().endsWith('/api/rooms'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await refresh;
    await expect(field).toHaveValue('  Перевал  ');
    await page.getByRole('button', { name: 'Создать комнату' }).click();
    await expect(page.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    await page.goto(new URL('/', server.url).href);
    await expect(page.getByRole('heading', { name: 'Перевал' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Закрыть комнату' })).toBeInViewport({
      ratio: 1,
    });
    await capture(page, 'rooms-seated');
    await page.setViewportSize({ width: 360, height: 740 });
    await capture(page, 'rooms-seated-phone');
    await expect(page.getByRole('link', { name: 'Вернуться в комнату' })).toBeInViewport({
      ratio: 1,
    });
    await expect(page.getByRole('button', { name: /^Аккаунт ·/ })).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: 'Новая комната' }).click();
    await expect(field).toHaveValue('Перевал');
    await page.getByRole('button', { name: 'По умолчанию' }).click();
    await expect(field).toHaveValue('Комната · explorer');
    await page.getByRole('button', { name: 'Последнее' }).click();
    await expect(field).toHaveValue('Перевал');
    await field.fill('Дальняя дорога');
    page.once('dialog', (d) => {
      void d.dismiss();
    });
    await page
      .getByRole('dialog', { name: 'Новая комната' })
      .getByRole('button', { name: 'Закрыть комнату' })
      .click();
    await expect(page.getByRole('dialog', { name: 'Новая комната' })).toBeVisible();
    await expect(field).toHaveValue('Дальняя дорога');
    page.once('dialog', (d) => {
      void d.accept();
    });
    await page
      .getByRole('dialog', { name: 'Новая комната' })
      .getByRole('button', { name: 'Закрыть комнату' })
      .click();
    await expect(page.getByText('Пока нет открытых комнат')).toBeVisible();
    await expect(field).toHaveValue('Дальняя дорога');
    await page.reload();
    await expect(field).toHaveValue('Перевал');
    await expect(page.getByRole('button', { name: 'Создать комнату' })).toBeEnabled();
  } finally {
    await server.stop();
  }
});
