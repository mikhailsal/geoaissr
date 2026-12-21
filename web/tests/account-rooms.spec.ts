import { expect, test, type Page } from '@playwright/test';
import { closeLobbyDialog, openLobbyDialog } from './lobby-navigation';
import { enroll, startRooms } from './account-rooms-helpers';
import { startIsolatedFakeServer } from './helpers';
import type { ServerMessage } from '../../shared/protocol';

// Install before navigation so the first paint and the outgoing directory are both covered.
function watchProfileFrames(delay: boolean) {
  function sample() {
    if (document.querySelector('.join-page .join-form')) {
      sessionStorage.setItem('profileFrame', '1');
    }
    requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
  if (!delay) return;

  // Keep the real cookie-authenticated socket. Hold the first snapshot and all following
  // messages in order for two paints after hello_ok, regardless of network speed.
  window.WebSocket = class extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      const held: MessageEvent<string>[] = [];
      const hold = (event: MessageEvent<string>) => {
        const message = JSON.parse(event.data) as ServerMessage;
        if (!held.length && message.type !== 'state') return;
        event.stopImmediatePropagation();
        held.push(event);
        if (held.length !== 1) return;
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            this.removeEventListener('message', hold);
            sessionStorage.setItem('snapshotDelayed', '1');
            for (const frame of held) this.dispatchEvent(frame);
          });
        });
      };
      this.addEventListener('message', hold);
    }
  };
}

async function expectCleanEntry(page: Page, delay: boolean) {
  await expect(page.getByRole('region', { name: 'Сцена лобби' })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('profileFrame'))).toBeNull();
  if (delay) {
    expect(await page.evaluate(() => sessionStorage.getItem('snapshotDelayed'))).toBe('1');
    await page.evaluate(() => {
      sessionStorage.removeItem('snapshotDelayed');
    });
  }
}

for (const delay of [false, true]) {
  const timing = delay ? 'delayed' : 'normal';
  test(`create and return skip registration with ${timing} loading`, async ({ page }) => {
    const server = await startRooms();
    try {
      await page.addInitScript(watchProfileFrames, delay);
      await enroll(page, server.url, 'owner');
      await page.getByLabel('Название комнаты').fill('Атлас');
      await page.getByRole('button', { name: 'Создать комнату' }).click();
      await expectCleanEntry(page, delay);
      await openLobbyDialog(page, 'Комната');
      await page.getByRole('link', { name: 'К комнатам' }).click();
      await page.getByRole('link', { name: 'Вернуться в комнату' }).click();
      await expectCleanEntry(page, delay);
    } finally {
      await server.stop();
    }
  });
}

test('a new player sees the registration form and can create a character', async ({ page }) => {
  const server = await startIsolatedFakeServer();
  try {
    await page.addInitScript(watchProfileFrames, false);
    await page.goto(server.hostUrl);
    await page.getByLabel('Ваше имя').fill('Оля');
    const recorded = () => page.evaluate(() => sessionStorage.getItem('profileFrame'));
    await expect.poll(recorded).toBe('1');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Понятно', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Сцена лобби' })).toBeVisible();
  } finally {
    await server.stop();
  }
});

function watchGuestSeat(page: Page) {
  const ids: string[] = [];
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => {
      const msg = JSON.parse(payload.toString()) as ServerMessage;
      if (msg.type === 'hello_ok' && msg.role === 'guest' && msg.restoredPlayerId)
        ids.push(msg.restoredPlayerId);
    });
  });
  return ids;
}

// /ship: Value: protects=stable guest identity and occupancy across reconnect and explicit leave;
// fails_when=reloading replaces the player or leaving retains a lobby seat;
// why_new=the return button alone cannot identify the seat; seam=none; no_claim=active-match rejoin.
test('invited player returns to a reserved seat and sees the directory after closure', async ({
  page,
  browser,
}) => {
  const server = await startRooms();
  const guest = await browser.newPage();
  try {
    await enroll(page, server.url, 'owner');
    await page.getByRole('button', { name: 'Пригласить игрока' }).click();
    const invitation = await page.getByLabel('Одноразовая ссылка').inputValue();
    await page.keyboard.press('Escape');
    await enroll(guest, invitation, 'player');
    await expect(guest.getByRole('button', { name: 'Создать комнату' })).toHaveCount(0);
    await page.getByLabel('Название комнаты').fill('Атлас');
    await page.getByRole('button', { name: 'Создать комнату' }).click();
    const actions = await openLobbyDialog(page, 'Комната');
    const directory = page.getByRole('link', { name: 'К комнатам' });
    await expect(directory).toBeVisible();
    await closeLobbyDialog(actions);
    await expect(page.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    const address = page.url();
    const seats = watchGuestSeat(guest);
    await guest.goto(address);
    await expect.poll(() => seats.length).toBe(1);
    await openLobbyDialog(guest, 'Комната');
    await guest.getByRole('link', { name: 'К комнатам' }).click();
    await guest.getByRole('link', { name: 'Вернуться в комнату' }).click();
    await expect.poll(() => seats.length).toBe(2);
    await guest.reload();
    await expect.poll(() => seats.length).toBe(3);
    expect(new Set(seats).size).toBe(1);
    await openLobbyDialog(guest, 'Комната');
    await expect(guest.getByRole('button', { name: 'Покинуть комнату' })).toBeVisible();
    await guest.getByRole('link', { name: 'К комнатам' }).click();
    const room = guest.getByRole('article').filter({ hasText: 'Атлас' });
    await expect(room).toContainText('Игроки: 2/');
    await expect(room.getByRole('button', { name: 'Покинуть комнату' })).toBeInViewport({
      ratio: 1,
    });
    await room.getByRole('button', { name: 'Покинуть комнату' }).click();
    await expect(room).toContainText('Игроки: 1/');
    await room.getByRole('link', { name: 'Войти в комнату' }).click();
    await expect.poll(() => seats.length).toBe(4);
    await openLobbyDialog(page, 'Комната');
    page.once('dialog', (d) => {
      void d.accept();
    });
    await page.getByRole('button', { name: 'Закрыть комнату' }).click();
    await guest.bringToFront();
    await expect(guest.getByText('Пока нет открытых комнат')).toBeVisible({ timeout: 10000 });
    await expect(guest.getByText(/отозваны права хоста/)).toHaveCount(0);
    await guest.getByRole('button', { name: /^Аккаунт ·/ }).click();
    await guest.getByRole('button', { name: 'Выйти из аккаунта' }).click();
    await expect(guest.getByRole('heading', { name: 'Вход в GeoAIssr' })).toBeVisible();
    await guest.goto(address);
    await guest.getByLabel('Логин').fill('player');
    await guest.getByLabel('Пароль', { exact: true }).fill('test-only-password-2026');
    await guest.getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(guest.getByText('Пока нет открытых комнат')).toBeVisible();
    await expect(guest.getByRole('alert')).toBeVisible();
  } finally {
    await guest.close();
    await server.stop();
  }
});

// Value: protects=the site owner can leave a delegated room without closing it;
// fails_when=either action disappears or an error prevents retry; why_new=ordinary players
// cannot close a room; seam=none; no_claim=network behavior beyond a single failed leave.
async function visitDelegatedRoom(page: Page) {
  await page.getByRole('link', { name: 'Войти в комнату' }).click();
  const dialog = await openLobbyDialog(page, 'Комната');
  page.once('dialog', (prompt) => {
    void prompt.dismiss();
  });
  await dialog.getByRole('button', { name: 'Закрыть комнату' }).click();
  const leave = dialog.getByRole('button', { name: 'Покинуть комнату' });
  await page.route(
    '**/api/rooms/leave',
    (route) =>
      route.fulfill({
        status: 503,
        json: { error: 'Повторите попытку.' },
      }),
    { times: 1 },
  );
  await leave.click();
  await expect(dialog.getByRole('alert')).toHaveText('Повторите попытку.');
  await leave.click();
  const room = page.getByRole('article').filter({ hasText: 'Восток' });
  await expect(room).toContainText('Игроки: 1/');
  await expect(room.getByRole('link', { name: 'Войти в комнату' })).toBeVisible();
}

test('owner grants hosting and resets an invited account without sharing credentials', async ({
  page,
  browser,
}) => {
  const server = await startRooms();
  const guest = await browser.newPage();
  try {
    await enroll(page, server.url, 'owner');
    await page.getByRole('button', { name: 'Пригласить игрока' }).click();
    await enroll(guest, await page.getByLabel('Одноразовая ссылка').inputValue(), 'player');
    await page.getByText('Управление игроками', { exact: true }).click();
    const player = page.getByRole('article').filter({ hasText: 'player' });
    await player.getByRole('button', { name: 'Дать права хоста' }).click();
    await expect(player.getByRole('button', { name: 'Отозвать права хоста' })).toBeVisible();
    await page.keyboard.press('Escape');
    await guest.reload();
    await expect(guest.getByRole('button', { name: 'Создать комнату' })).toBeVisible();
    await guest.getByLabel('Название комнаты').fill('Восток');
    await guest.getByRole('button', { name: 'Создать комнату' }).click();
    await expect(guest.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    await page.getByLabel('Название комнаты').fill('Запад');
    await page.getByRole('button', { name: 'Создать комнату' }).click();
    await expect(page.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    await openLobbyDialog(page, 'Комната');
    page.once('dialog', (d) => {
      void d.accept();
    });
    await page.getByRole('button', { name: 'Закрыть комнату' }).click();
    await expect(page.getByRole('heading', { name: 'Восток' })).toBeVisible();
    await visitDelegatedRoom(page);
    await expect(guest.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    await openLobbyDialog(guest, 'Комната');
    guest.once('dialog', (d) => {
      void d.accept();
    });
    await guest.getByRole('button', { name: 'Закрыть комнату' }).click();
    await expect(guest.getByText('Пока нет открытых комнат')).toBeVisible();
    await page.getByRole('button', { name: /^Аккаунт ·/ }).click();
    await page.getByText('Управление игроками', { exact: true }).click();
    await player.getByRole('button', { name: 'Выдать ссылку сброса' }).click();
    const resetUrl = await page.getByLabel('Одноразовая ссылка').inputValue();
    await guest.goto(resetUrl);
    await guest.getByLabel('Новый пароль').fill('replacement-test-password');
    expect(new URL(guest.url()).hash).toBe('');
    await guest.getByRole('button', { name: 'Сохранить пароль' }).click();
    await guest.getByLabel('Логин').fill('player');
    await guest.getByLabel('Пароль', { exact: true }).fill('replacement-test-password');
    await guest.getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(guest.getByRole('button', { name: 'Создать комнату' })).toBeVisible();
  } finally {
    await guest.close();
    await server.stop();
  }
});
