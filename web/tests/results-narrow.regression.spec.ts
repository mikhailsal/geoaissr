import { expect, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { startIsolatedFakeServer } from './helpers';
import { longName, openRoundRoster } from './round-roster';

// Found by the /ship design review on 2026-11-20: at phone widths «почему?» sat past the table's
// right edge, so players could miss the bot journal.
// Value: protects=the journal trigger is on screen at 320 px and the results table does not scroll sideways; fails_when=the trigger returns to the last column on narrow tables or the table overflows; why_new=no test opened the card from the trigger at phone width; seam=none; no_claim=other phone heights or browsers than Chromium.
test('the «почему?» trigger stays on screen on a 320 px results table', async ({ page }) => {
  const server = await startIsolatedFakeServer({ seedBot: true, rounds: 1 });
  try {
    await page.goto(server.hostUrl);
    await page.getByLabel('Ваше имя').fill('Оля');
    await page.getByTestId('diagnostics-consent').check();
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await page.getByRole('button', { name: 'Начать' }).click();
    const map = page.getByTestId('fake-guess-map').locator('canvas');
    await expect(map).toBeVisible({ timeout: 12_000 });
    await map.click({ position: { x: 100, y: 100 } });
    await page.getByRole('button', { name: 'Угадать' }).click();
    await expect(page.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 320, height: 800 });
    const why = page.getByRole('button', { name: 'почему?' });
    await expect(why).toHaveCount(1);
    const box = await why.boundingBox();
    expect((box?.x ?? 999) + (box?.width ?? 0)).toBeLessThanOrEqual(320);
    const table = await page
      .locator('.table-scroll')
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(table).toBeLessThanOrEqual(0);
    await why.click();
    await expect(page.locator('.bot-card')).toBeVisible();
  } finally {
    await server.stop();
  }
});

async function openFromPin(page: Page): Promise<void> {
  // Three equally spaced pins: the middle guess is at the fitted fake map's centre.
  const map = page.getByTestId('offline-results-map').locator('canvas');
  await map.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await map.click();
  const reader = page.getByRole('dialog', { name: 'Рассуждения ИИ' });
  await expect(reader.getByRole('article', { name: `Мысли ${longName}` })).toBeVisible();
  await expect(reader).toContainText('Португалия');
  await expect(reader).toContainText('Раунд 2');
  await expect(page.locator('.select-player').filter({ hasText: longName })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const widths = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('.table-scroll')].map(
      (el) => el.scrollWidth - el.clientWidth,
    ),
  );
  expect(widths).toEqual([0, 0]);
  await expect(reader.getByRole('tab')).toHaveText([longName, 'Мира', 'Ника']);
  const noPin = reader.getByRole('tab', { name: 'Ника' });
  await noPin.click();
  await expect(noPin).toHaveAttribute('aria-selected', 'true');
  await expect(reader.getByRole('article', { name: 'Мысли Ника' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(reader).toHaveCount(0);
  const origin = page.getByRole('row').filter({ hasText: longName });
  await expect(origin.getByRole('button', { name: 'почему?' })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
}

test('320 px HP results: reach the keyboard and map actions with long names and absent guesses', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 2 });
  try {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openRoundRoster(page, server.hostUrl, 4, 'edge');
    const table = page.getByRole('table');
    const row = (name: string) => table.getByRole('row').filter({ hasText: name });
    const trigger = row(longName).getByRole('button', { name: 'почему?' });
    await expect(row('Мира')).toContainText('Нокаут · Р2');
    await expect(row('Мира').getByText('0 HP', { exact: true })).toBeVisible();
    await expect(row('Ника')).toContainText('нет догадки');
    await expect(row('Антон')).toContainText('Выход · Р1');
    const name = table.getByRole('button', { name: longName });
    await name.click();
    await expect(name).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');
    await expect(trigger).toBeFocused();
    await trigger.scrollIntoViewIfNeeded();
    await expect(trigger).toBeInViewport({ ratio: 1 });
    const target = await trigger.boundingBox();
    if (!target) throw new Error('Missing explanation button');
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.x).toBeGreaterThanOrEqual(0);
    expect(target.x + target.width).toBeLessThanOrEqual(320);
    const hint = trigger.getByRole('tooltip');
    await expect(hint).toHaveText('почему?');
    await expect(hint).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    const card = page.getByRole('article', { name: `Мысли ${longName}` });
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'свернуть' }).click();
    await expect(card).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await table.getByRole('button', { name: 'Оля' }).click();
    await expect(name).toHaveAttribute('aria-pressed', 'false');
    await trigger.hover();
    await expect(hint).toBeVisible();
    await trigger.click();
    await expect(card).toBeVisible();
    await expect(page.locator('.select-player').filter({ hasText: longName })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await row('Мира').getByText('246 км').click();
    await expect(name).toHaveAttribute('aria-pressed', 'false');
    await openFromPin(page);
  } finally {
    await server.stop();
  }
});
