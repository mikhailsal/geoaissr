import { expect, type Page, type Route } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { closeLobbyDialog, openLobbyDialog } from './lobby-navigation';
import { enroll, expectNoRoomBar, startRooms, watchRoomBar } from './account-rooms-helpers';
import { startIsolatedFakeServer } from './helpers';
import type { ServerMessage } from '../../shared/protocol';

// Install before navigation so the first paint and the outgoing directory are both covered.
function watchProfileFrames() {
  window.addEventListener('offline', () => {
    sessionStorage.setItem('snapshotInterrupted', '1');
  });
  function sample() {
    if (document.querySelector('.join-page .join-form')) {
      sessionStorage.setItem('profileFrame', '1');
    }
    requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
}

type SnapshotControl = (action: 'release' | 'interrupt') => Promise<void>;

// Keep the browser's authenticated connection. Each navigation or reconnect has its own
// queue, so interrupting a socket never replays its frames on a replacement connection.
async function holdRoomSnapshots(page: Page): Promise<SnapshotControl> {
  let release: (() => void) | undefined;
  await page.routeWebSocket(
    (url) => url.pathname === '/ws' && url.searchParams.has('room'),
    (socket) => {
      const upstream = socket.connectToServer();
      const held: (string | Buffer)[] = [];
      let released = false;
      upstream.onMessage((message) => {
        if (released) {
          socket.send(message);
          return;
        }
        if (!held.length) {
          const frame = JSON.parse(message.toString()) as ServerMessage;
          if (frame.type !== 'state') {
            socket.send(message);
            return;
          }
          release = () => {
            released = true;
            for (const queued of held) socket.send(queued);
            held.length = 0;
          };
        }
        held.push(message);
      });
    },
  );
  return async (action) => {
    await expect.poll(() => Boolean(release)).toBe(true);
    if (!release) throw new Error('No room snapshot held');
    const send = release;
    release = undefined;
    const loading = page.getByRole('status').filter({ hasText: 'Подключаемся к комнате…' });
    await expect(loading).toBeVisible();
    for (let paint = 0; paint < 2; paint++) {
      await page.evaluate(() => new Promise<number>((resolve) => requestAnimationFrame(resolve)));
      await expect(loading).toBeVisible();
    }
    await expect(page.getByRole('navigation', { name: 'Навигация комнаты' })).toBeHidden();
    if (action === 'interrupt') {
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      return;
    }
    await page.evaluate(() => {
      sessionStorage.setItem('snapshotDelayed', '1');
    });
    send();
  };
}

async function expectCleanEntry(page: Page, delay?: SnapshotControl) {
  if (delay) await delay('release');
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
      await page.addInitScript(watchProfileFrames);
      await page.addInitScript(watchRoomBar);
      const snapshot = delay ? await holdRoomSnapshots(page) : undefined;
      await enroll(page, server.url, 'owner');
      await page.getByLabel('Название комнаты').fill('Атлас');
      await page.getByRole('button', { name: 'Создать комнату' }).click();
      await expectCleanEntry(page, snapshot);
      await expectNoRoomBar(page);
      const menu = await openLobbyDialog(page, 'Комната');
      await expect(menu.getByRole('button', { name: 'Закрыть комнату' })).toBeVisible();
      await page.getByRole('link', { name: 'К комнатам' }).click();
      await page.getByRole('link', { name: 'Вернуться в комнату' }).click();
      await expectCleanEntry(page, snapshot);
      await expectNoRoomBar(page);
    } finally {
      await server.stop();
    }
  });
}

test('back opens the directory before the first room snapshot', async ({ page }) => {
  const server = await startRooms();
  try {
    await page.clock.install();
    await holdRoomSnapshots(page);
    await enroll(page, server.url, 'owner');
    await page.getByLabel('Название комнаты').fill('Атлас');
    await page.getByRole('button', { name: 'Создать комнату' }).click();
    await expect(page.getByText('Подключаемся к комнате…')).toBeVisible();
    await page.clock.fastForward(3000);
    await page.locator('.room-pending').getByRole('link', { name: 'К комнатам' }).click();
    await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
  } finally {
    await server.stop();
  }
});

async function expectSafeRoomBack(page: Page) {
  const pending = page.locator('.room-pending');
  await pending.getByRole('link', { name: 'К комнатам' }).click({ trial: true });
  await expect(page.getByRole('button', { name: /^(Закрыть|Покинуть) комнату$/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Войти по коду' })).toBeHidden();
  await expectNoRoomBar(page);
}

async function expectStalledRoom(page: Page) {
  const retry = page.getByRole('button', { name: 'Повторить', exact: true });
  await expect(page.getByText('Подключаемся к комнате…')).toBeVisible();
  await expect(page.getByRole('link', { name: 'К комнатам' })).toBeHidden();
  await expect(retry).toBeHidden();
  await expectNoRoomBar(page);

  await page.clock.fastForward(3000);
  await expectSafeRoomBack(page);
  await expect(page.getByText('Подключаемся к комнате…')).toBeVisible();
  await expect(retry).toBeHidden();

  await page.clock.fastForward(27_000);
  await expect(page.getByRole('alert')).toHaveText(/Комната не отвечает/);
  await expectSafeRoomBack(page);
  await expect(retry).toBeVisible();
}

// Hold the HTTP join, then stop forwarding frames at hello or the initial snapshot.
// Retry must close the still-open socket before the replacement takes over.
for (const block of ['hello_ok', 'state'] as const) {
  test(`direct room entry can escape or retry a stalled ${block}`, async ({ page }) => {
    const server = await startRooms();
    try {
      await page.clock.install({ time: 0 });
      await page.addInitScript(watchProfileFrames);
      await page.addInitScript(watchRoomBar);
      await enroll(page, server.url, 'owner');
      await page.getByLabel('Название комнаты').fill('Атлас');
      await page.getByRole('button', { name: 'Создать комнату' }).click();
      await expectCleanEntry(page);

      let join: Route | undefined;
      await page.route('**/api/rooms/join', (route) => {
        join = route;
      });
      let sockets = 0;
      let helloForwarded = false;
      let held = false;
      let firstClosed = false;
      await page.routeWebSocket(
        (url) => url.pathname === '/ws' && url.searchParams.has('room'),
        (socket) => {
          sockets++;
          const upstream = socket.connectToServer();
          if (sockets > 1) return;
          socket.onClose(async () => {
            firstClosed = true;
            await upstream.close();
          });
          upstream.onMessage((message) => {
            if (held) return;
            const frame = JSON.parse(message.toString()) as ServerMessage;
            if (frame.type === block) held = true;
            else {
              socket.send(message);
              if (frame.type === 'hello_ok') helloForwarded = true;
            }
          });
        },
      );
      await page.reload();
      await expect.poll(() => Boolean(join)).toBe(true);
      if (!join) throw new Error('No room join held');
      await expect(page.getByRole('status').filter({ hasText: 'Загрузка…' })).toBeVisible();
      await page.clock.pauseAt(60_000);
      await join.continue();
      await page.unroute('**/api/rooms/join');
      await expect.poll(() => held).toBe(true);
      expect(helloForwarded).toBe(block === 'state');
      await expect.poll(() => sockets).toBe(1);
      await expectStalledRoom(page);
      expect(firstClosed).toBe(false);
      await page.clock.resume();
      await page.getByRole('button', { name: 'Повторить', exact: true }).click();
      await expect.poll(() => firstClosed).toBe(true);
      await expectCleanEntry(page);
      await expectNoRoomBar(page);
      const menu = await openLobbyDialog(page, 'Комната');
      await expect(menu.getByRole('link', { name: 'К комнатам' })).toBeVisible();
    } finally {
      await server.stop();
    }
  });
}

test('room authentication rejection keeps retry and the directory link', async ({ page }) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'owner');
    await page.routeWebSocket(
      (url) => url.pathname === '/ws' && url.searchParams.has('room'),
      (socket) => {
        const rejection: ServerMessage = {
          type: 'hello_error',
          code: 'room_full',
          serverNow: Date.now(),
          message: 'Комната полна: 8 из 8',
        };
        socket.connectToServer().onMessage((message) => {
          const frame = JSON.parse(message.toString()) as ServerMessage;
          if (frame.type === 'hello_ok') socket.send(JSON.stringify(rejection));
        });
      },
    );
    await page.getByLabel('Название комнаты').fill('Атлас');
    await page.getByRole('button', { name: 'Создать комнату' }).click();
    await expect(page.getByRole('alert')).toHaveText('Комната полна: 8 из 8');
    await page.getByRole('button', { name: 'Попробовать снова' }).click({ trial: true });
    await page.getByRole('link', { name: 'К комнатам' }).click();
    await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
  } finally {
    await server.stop();
  }
});

// Unlike a lost snapshot, losing hello leaves the player unauthenticated on timeout.
test('pre-hello timeouts keep room recovery instead of profile login', async ({ page }) => {
  const server = await startRooms();
  try {
    await page.clock.install();
    await page.addInitScript(watchProfileFrames);
    await page.addInitScript(watchRoomBar);
    await enroll(page, server.url, 'owner');
    let heldHellos = 0;
    await page.routeWebSocket(
      (url) => url.pathname === '/ws' && url.searchParams.has('room'),
      (socket) => {
        const upstream = socket.connectToServer();
        if (heldHellos === 2) return;
        upstream.onMessage((message) => {
          const frame = JSON.parse(message.toString()) as ServerMessage;
          if (frame.type === 'hello_ok') heldHellos++;
        });
      },
    );
    await page.getByLabel('Название комнаты').fill('Атлас');
    await page.getByRole('button', { name: 'Создать комнату' }).click();

    const retry = page.getByRole('button', { name: 'Повторить', exact: true });
    for (let attempt = 1; attempt <= 2; attempt++) {
      await expect.poll(() => heldHellos).toBe(attempt);
      await expect(page.getByText('Подключаемся к комнате…')).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await page.clock.fastForward(31_000);
      await expect(page.getByRole('alert')).toContainText('Не удаётся подключиться');
      await expectSafeRoomBack(page);
      await expect(retry).toBeVisible();
      await retry.click();
      await expect(retry).toBeHidden();
      await expect(page.getByText('Подключаемся к комнате…')).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
    }
    await expectCleanEntry(page);
    await expectNoRoomBar(page);
  } finally {
    await server.stop();
  }
});

// Value: protects=retry stays available after two timeouts before the first room snapshot;
// fails_when=retry sends a joined player to the link checker and hides the next retry;
// why_new=delayed snapshots always arrive without a disconnect; seam=none;
// no_claim=offline events and elapsed time are simulated, not real network outages.
test('room entry recovers after two timeouts before the first snapshot', async ({ page }) => {
  const server = await startRooms();
  try {
    await page.clock.install();
    await page.addInitScript(watchProfileFrames);
    const snapshot = await holdRoomSnapshots(page);
    await enroll(page, server.url, 'owner');
    await page.getByLabel('Название комнаты').fill('Атлас');
    await page.getByRole('button', { name: 'Создать комнату' }).click();
    await snapshot('interrupt');
    const interrupted = () => page.evaluate(() => sessionStorage.getItem('snapshotInterrupted'));
    await expect.poll(interrupted).toBe('1');

    const retry = page.getByRole('button', { name: 'Повторить', exact: true });
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.clock.fastForward(31_000);
      await expect(retry).toBeVisible();
      const rooms = page.getByRole('link', { name: 'К комнатам' });
      await rooms.click({ trial: true });
      await retry.click();
      await expect(rooms).toBeHidden();
      await expect(retry).toBeHidden();
    }
    await expect(page.getByText('Подключаемся к комнате…')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expectCleanEntry(page, snapshot);
  } finally {
    await server.stop();
  }
});

test('a new player sees the registration form and can create a character', async ({ page }) => {
  const server = await startIsolatedFakeServer();
  try {
    await page.addInitScript(watchProfileFrames);
    await page.goto(server.hostUrl);
    await page.getByLabel('Ваше имя').fill('Оля');
    const recorded = () => page.evaluate(() => sessionStorage.getItem('profileFrame'));
    await expect.poll(recorded).toBe('1');
    const consent = page.getByTestId('diagnostics-consent');
    await expect(consent).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeDisabled();
    await consent.check();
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
  const guest = await ruPage(browser);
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
  const guest = await ruPage(browser);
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
