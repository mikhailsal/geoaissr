import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { enroll, startRooms } from './account-rooms-helpers';
import { openRoundMenu, roundMapReady } from './helpers';
import { readyInLobby } from './lobby-navigation';

async function expectViewport(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        overflowY: document.documentElement.scrollHeight - window.innerHeight,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      })),
    )
    .toEqual({ overflowX: 0, overflowY: 0, scrollX: 0, scrollY: 0 });
}

async function checkActions(page: Page, owner: boolean, phase: 'lobby' | 'round') {
  const lobby = phase === 'lobby';
  const name = lobby ? 'Комната' : owner ? 'Меню хоста' : 'Меню';
  const trigger = page.getByRole('button', { name, exact: true });
  const nav = page.getByRole('navigation', { name: 'Навигация комнаты' });
  const stage = lobby
    ? page.getByRole('region', { name: 'Сцена лобби' })
    : page.locator('.round-stage');
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 320, height: 568 },
    { width: 568, height: 320 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(trigger).toBeInViewport({ ratio: 1 });
    await expect(stage).toBeInViewport({ ratio: 1 });
    await expectViewport(page);
    await trigger.click();
    const leave = 'Покинуть комнату';
    const close = 'Закрыть комнату';
    await expect(nav.getByRole('button', { name: owner ? leave : close })).toHaveCount(0);
    for (const action of [
      nav.getByRole('link', { name: 'К комнатам' }),
      nav.getByRole('button', { name: owner ? close : leave }),
    ]) {
      await action.click({ trial: true });
      await expect(action).toBeInViewport({ ratio: 1 });
    }
    await expectViewport(page);
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
    await expect(trigger).toBeFocused();
    if (lobby) {
      await expect(page.getByRole('button', { name: 'Настройки партии' })).toBeInViewport({
        ratio: 1,
      });
    } else {
      await expect(page.locator('.fake-pano-canvas')).toBeInViewport({ ratio: 1 });
      const map =
        viewport.width < 900
          ? page.getByRole('button', { name: 'Карта', exact: true })
          : page.getByRole('region', { name: 'Карта догадки' });
      await expect(map).toBeInViewport({ ratio: 1 });
    }
    await expectViewport(page);
  }
}

async function checkDirectoryRecovery(guest: Page) {
  const rooms = '**/api/rooms';
  const refresh = () => guest.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await guest.route(rooms, (route) => route.abort());
  await refresh();
  await openRoundMenu(guest);
  const alert = guest.getByRole('alert');
  await expect(alert).toContainText('Нет связи с сервером');
  await guest.keyboard.press('Escape');
  await expect(alert).toHaveCount(0);
  await guest.unroute(rooms);
  await openRoundMenu(guest);
  await refresh();
  await expect(alert).toHaveCount(0);
  await guest.keyboard.press('Escape');
}

async function exitFromRound(owner: Page, guest: Page) {
  await openRoundMenu(owner);
  owner.once('dialog', (prompt) => {
    void prompt.dismiss();
  });
  await owner.getByRole('button', { name: 'Закрыть комнату' }).click();
  await expect(owner.getByRole('link', { name: 'К комнатам' })).toBeVisible();
  await owner.close();
  const notice = guest.getByText('Хост отключился. Ждём его возвращения');
  await expect(notice).toBeVisible();
  for (const width of [768, 320]) {
    await guest.setViewportSize({ width, height: 568 });
    await expect
      .poll(() =>
        guest.evaluate(() => {
          const hud = document.querySelector('.hud-top')?.getBoundingClientRect();
          const banner = document.querySelector('.status-banner')?.getBoundingClientRect();
          return hud && banner && banner.top >= hud.bottom;
        }),
      )
      .toBe(true);
  }
  await guest.getByRole('button', { name: 'Карта', exact: true }).click();
  await expect(guest.getByRole('button', { name: 'Скрыть карту' })).toBeVisible();
  await expect(notice).toBeInViewport({ ratio: 1 });
  await expect(guest.locator('.global-banner')).toHaveCSS('z-index', '80');
  await guest.getByRole('button', { name: 'Скрыть карту' }).click();
  await openRoundMenu(guest);
  await guest.route('**/api/rooms/leave', (route) => route.abort(), { times: 1 });
  const leave = guest.getByRole('button', { name: 'Покинуть комнату' });
  await leave.click();
  const nav = guest.getByRole('navigation', { name: 'Навигация комнаты' });
  await expect(nav.getByRole('alert')).toContainText('Нет связи с сервером');
  await expect(nav.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expectViewport(guest);
  await guest.keyboard.press('Escape');
  await expect(nav).toBeHidden();
  await expect(guest.getByRole('alert')).toContainText('Нет связи с сервером');
  await guest.getByRole('button', { name: 'Понятно' }).click();
  await openRoundMenu(guest);
  await leave.click();
  await expect(guest.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Вернуться в комнату' })).toHaveCount(0);
}

async function createLobby(page: Page, guest: Page, url: string) {
  await enroll(page, url, 'owner');
  await page.getByRole('button', { name: 'Пригласить игрока' }).click();
  await enroll(guest, await page.getByLabel('Одноразовая ссылка').inputValue(), 'player');
  await page.keyboard.press('Escape');
  await page.getByLabel('Название комнаты').fill('Атлас');
  await page.getByRole('button', { name: 'Создать комнату' }).click();
  const start = page.getByRole('button', { name: 'Начать', exact: true });
  await expect(start).toBeVisible();
  return start;
}

// Value: protects=room controls and full-height play for both roles; fails_when=the room bar
// displaces the game or hides an action; why_new=single-game fixtures have no account navigation;
// seam=isolated fake rooms; no_claim=live Street View.
test('room navigation fits the lobby and live round for the owner and player', async ({
  page,
  browser,
}) => {
  const server = await startRooms();
  const guest = await ruPage(browser);
  try {
    const start = await createLobby(page, guest, server.url);
    await guest.goto(page.url());
    await Promise.all([checkActions(page, true, 'lobby'), checkActions(guest, false, 'lobby')]);
    await readyInLobby(page, guest);
    await start.click();
    const preparing = page.locator('.round-stage:has(.loading-veil)');
    await preparing.getByRole('button', { name: 'Меню хоста' }).click();
    await expect(preparing.getByRole('link', { name: 'К комнатам' })).toBeVisible();
    await page.keyboard.press('Escape');
    await Promise.all([roundMapReady(page), roundMapReady(guest)]);
    await Promise.all([checkActions(page, true, 'round'), checkActions(guest, false, 'round')]);
    await checkDirectoryRecovery(guest);
    await exitFromRound(page, guest);
  } finally {
    await guest.close();
    await server.stop();
  }
});

async function expectLobbyBanner(guest: Page, text: string) {
  const banner = guest.locator('.status-banner');
  await expect(banner).toContainText(text);
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 375, height: 812 },
    { width: 812, height: 375 },
  ]) {
    await guest.setViewportSize(viewport);
    await expectViewport(guest);
    await expect(banner).toBeInViewport({ ratio: 1 });
    await expect(guest.locator('.ready-prompt')).toBeInViewport({ ratio: 1 });
    await expect(guest.locator('.ready-footer button')).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() =>
        banner.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const header = document.querySelector('.scene header')?.getBoundingClientRect();
          const action = document.querySelector('.ready-prompt')?.getBoundingClientRect();
          const deck = document.querySelector('.deck')?.getBoundingClientRect();
          return (
            header &&
            action &&
            deck &&
            header.bottom <= box.top &&
            box.bottom <= Math.min(action.top, deck.top)
          );
        }),
      )
      .toBe(true);
  }
}

test('account lobby warnings fit between the room header and guest controls', async ({
  page,
  browser,
}) => {
  const server = await startRooms();
  const guest = await ruPage(browser);
  try {
    await createLobby(page, guest, server.url);
    await guest.goto(page.url());
    await expect(guest.locator('.ready-prompt')).toBeEnabled();
    await page.close();
    await expectLobbyBanner(guest, 'Хост отключился');
    await guest.locator('.ready-prompt').click();
    await expect(guest.locator('.ready-footer button')).toContainText('Отменить');
    await guest.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expectLobbyBanner(guest, 'Переподключаемся');
    await expect(guest.locator('.ready-prompt')).toBeDisabled();
    await expect(guest.locator('.ready-footer button')).toBeDisabled();
  } finally {
    await guest.close();
    await server.stop();
  }
});
