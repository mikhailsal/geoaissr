import { capture } from './results-screens';
import { expect, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { enroll, expectNoRoomBar, startRooms, watchRoomBar } from './account-rooms-helpers';
import { closeLobbyDialog, openLobbyDialog } from './lobby-navigation';

const desktop = { width: 1508, height: 905 };
const phone = { width: 360, height: 740 };
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function startSolo(page: Page, url: string, roundCount = 1) {
  await page.setViewportSize(desktop);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enroll(page, url, 'atlas');
  await capture(page, 'rooms');
  await page.getByLabel('Название комнаты').fill('Атлас');
  await button(page, 'Создать комнату').click();
  const settings = await openLobbyDialog(page, 'Настройки партии');
  const rounds = settings.getByLabel('Раунды', { exact: true });
  await rounds.fill(String(roundCount));
  await rounds.press('Tab');
  await closeLobbyDialog(settings);
  await button(page, 'Начать').click();
  await submitGuess(page);
}

async function submitGuess(page: Page) {
  await page
    .getByTestId('fake-guess-map')
    .locator('canvas')
    .click({ position: { x: 65, y: 80 } });
  await button(page, 'Угадать').click();
}

async function menuLayout(page: Page) {
  const layout = () =>
    Promise.all([button(page, 'Профиль').boundingBox(), page.locator('.map-frame').boundingBox()]);
  const before = await layout();
  await button(page, 'Меню хоста').click();
  await expect(page.getByRole('menuitem', { name: 'Завершить партию' })).toBeVisible();
  await capture(page, 'menu');
  expect(await layout()).toEqual(before);
  await page.keyboard.press('Escape');
}

async function checkActions(page: Page, name: string, screen: string) {
  const next = button(page, name);
  await expect(next).toBeVisible();
  for (const size of [desktop, phone]) {
    await page.setViewportSize(size);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await expect(button(page, 'Комната')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('link', { name: 'К комнатам' })).toBeHidden();
    if (screen === 'final' && size === desktop)
      await expect(page.locator('.hero canvas[data-avatar-renderer]')).toBeVisible();
    if (screen === 'round') {
      const table = await page.locator('.table-pane').boundingBox();
      const map = await page.locator('.map-frame').boundingBox();
      if (!table || !map) throw new Error('Missing results columns');
      if (size === desktop) {
        expect(table.x).toBeGreaterThan(map.x + map.width);
        expect(table.y).toBeCloseTo(map.y);
        expect(table.height).toBeCloseTo(map.height);
        expect(map.width).toBeGreaterThan(table.width);
      } else {
        expect(table.y).toBeGreaterThan(map.y + map.height);
      }
    }
    await capture(page, screen + '-' + String(size.width));
    await expect(next).toBeInViewport({ ratio: 1 });
    if (screen === 'round' && size === desktop) await menuLayout(page);
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await expect(next).toBeInViewport({ ratio: 1 });
    if (screen === 'final') await capture(page, screen + '-bottom-' + String(size.width));
  }
  await page.setViewportSize(desktop);
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await button(page, 'Профиль').click();
  const account = page.getByRole('dialog', { name: 'Аккаунт', exact: true });
  await expect(account.getByRole('button', { name: 'Выйти из аккаунта' })).toBeVisible();
  const language = account.getByRole('combobox', { name: 'Язык интерфейса', exact: true });
  if (screen === 'final') {
    await expect(language).toBeEnabled();
    await expect(language).toHaveValue('ru');
    await account.getByRole('button', { name: 'Изменить профиль' }).click();
    const editor = page.getByRole('dialog', { name: 'Профиль', exact: true });
    await expect(editor.getByLabel('Имя', { exact: true })).toBeEditable();
    await closeLobbyDialog(editor);
  } else {
    await expect(account.getByText(/Имя и цвет можно изменить/)).toBeVisible();
    await expect(language).toHaveCount(0);
    await closeLobbyDialog(account);
  }
  const menu = await openLobbyDialog(page, 'Комната');
  await expect(menu.getByRole('link', { name: 'К комнатам' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Закрыть комнату' })).toBeVisible();
  await closeLobbyDialog(menu);
}

// Value: protects=room navigation and primary actions at both scroll limits;
// fails_when=an extra toolbar displaces the footer or it scrolls away;
// why_new=single-game results have no room controls; seam=fake room; no_claim=live maps.
test('room results keep the next action visible through the replay', async ({ page }) => {
  const server = await startRooms();
  try {
    await page.addInitScript(watchRoomBar);
    await startSolo(page, server.url, 2);
    await button(page, 'Дальше').click();
    await submitGuess(page);
    await expectNoRoomBar(page);
    await checkActions(page, 'К итогам', 'round');
    const address = new URL(page.url());
    const rejected = await page.request.post(new URL('/api/rooms/profile', address).href, {
      headers: { origin: address.origin },
      data: { roomId: address.searchParams.get('room'), nick: 'Во время игры', color: 'p-1' },
    });
    expect(rejected.status()).toBe(409);
    await button(page, 'К итогам').click();
    await checkActions(page, 'В лобби', 'final');
    await button(page, 'Статистика').click();
    const dialog = page.getByRole('dialog', { name: 'Статистика' });
    await expect(dialog.getByRole('region', { name: 'Сводка' })).toBeVisible();
    await expect(dialog.locator('canvas[data-avatar-renderer]')).toBeVisible();
    await capture(page, 'statistics');
    await button(page, 'Прошлые игры').click();
    await capture(page, 'history');
    await dialog.getByRole('region', { name: 'Прошлые игры' }).getByRole('button').first().click();
    await expect(dialog.getByRole('region', { name: 'Итоги матча' })).toBeVisible();
    await expect(dialog.locator('canvas[data-avatar-renderer]')).toBeVisible();
    await capture(page, 'archive');
    await dialog.getByRole('button', { name: 'К разбору' }).click();
    await expect(dialog.getByText('geoaissr', { exact: true })).toBeInViewport({ ratio: 1 });
    await capture(page, 'archive-replay');
    await button(page, 'К итогам').click();
    await button(page, 'В лобби').click();
    await expect(button(page, 'Начать')).toBeVisible();
    await expectNoRoomBar(page);
  } finally {
    await server.stop();
  }
});

// A real rooms login takes a different path to FINAL than a two-player guest game.
test('a solo winner sees confetti after a one-round room game', async ({ page }) => {
  const server = await startRooms();
  try {
    await startSolo(page, server.url);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await button(page, 'К итогам').click();
    await expect(page.locator('.hero .figure')).toBeInViewport();
    await expect(page.locator('body > canvas')).toBeVisible();
    await capture(page, 'solo-confetti');
  } finally {
    await server.stop();
  }
});
