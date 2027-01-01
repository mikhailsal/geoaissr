import { expect, type Page, type Route } from '@playwright/test';
import { test } from './russian-ui';
import { enroll, startRooms } from './account-rooms-helpers';
import { capture } from './results-screens';

// Hold only the first parsed body. Releasing it before the next paint drains the
// API, navigation and Svelte microtasks before we inspect the invitation again.
function holdBody(path: string) {
  const scope: Window = window;
  const fetch = scope.fetch.bind(scope);
  let held = false;
  scope.fetch = async (...args) => {
    const response = await fetch(...args);
    if (!held && response.url.endsWith(path)) {
      held = true;
      const read = response.json.bind(response);
      response.json = async () => {
        const body: unknown = await read();
        await new Promise<void>((resolve) => {
          window.addEventListener(
            'release-body',
            () => {
              resolve();
            },
            { once: true },
          );
          document.documentElement.dataset.held = 'yes';
        });
        return body;
      };
    }
    return response;
  };
}

async function releaseBody(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('release-body'));
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });
}

async function openInvite(page: Page, url: string, path: string, status: number) {
  await enroll(page, url, 'owner');
  await page.getByRole('button', { name: 'Пригласить игрока' }).click();
  const invite = new URL(await page.getByLabel('Одноразовая ссылка').inputValue());
  if (status !== 200 || path === 'rooms/join') {
    const json = status === 200 ? { ok: true } : { error: 'Old request failed' };
    await page.route(`**/api/${path}`, (route) => route.fulfill({ status, json }));
  }
  await page.addInitScript(holdBody, `/api/${path}`);
  const target = new URL('/?room=previous', url).href;
  await page.goto(target);
  await expect(page.locator('html')).toHaveAttribute('data-held', 'yes');
  await page.evaluate((hash) => {
    location.hash = hash;
  }, invite.hash);
  await page.getByLabel('Логин').fill('player');
  await expect(page).toHaveURL(target);
  return target;
}

for (const path of ['account/me', 'rooms/join']) {
  for (const status of [200, 503]) {
    test(`same-tab invite survives a late ${path} ${status}`, async ({ page }) => {
      const server = await startRooms();
      try {
        const target = await openInvite(page, server.url, path, status);
        const requests: string[] = [];
        page.on('request', (request) => {
          if (request.url().includes('/api/rooms')) requests.push(request.url());
        });
        await releaseBody(page);
        await expect(page.getByRole('heading', { name: 'Создать аккаунт' })).toBeVisible();
        await expect(page.getByLabel('Логин')).toHaveValue('player');
        await expect(page.getByRole('alert')).toHaveCount(0);
        await expect(page).toHaveURL(target);
        expect(requests).toEqual([]);
      } finally {
        await server.stop();
      }
    });
  }
}

test('a stale join cannot sign out the invited player or clear their loading state', async ({
  page,
}) => {
  const server = await startRooms();
  try {
    const target = await openInvite(page, server.url, 'rooms/join', 401);
    let joining: Route | undefined;
    await page.route('**/api/rooms/join', (route) => {
      joining = route;
    });
    await page.getByLabel('Новый пароль').fill('test-only-password-2026');
    await page.getByTestId('diagnostics-consent').check();
    await page.getByRole('button', { name: 'Создать аккаунт' }).click();
    await expect.poll(() => Boolean(joining)).toBe(true);
    if (!joining) throw new Error('No new join held');
    await releaseBody(page);
    await expect(page.getByRole('status')).toHaveText('Загрузка…');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page).toHaveURL(target);
    await joining.fulfill({ status: 409, json: { error: 'Room closed' } });
    await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
  } finally {
    await server.stop();
  }
});

const missingMessage = 'Комната по этой ссылке больше недоступна.';
const chooseRoom = missingMessage + ' Выберите другую комнату из списка.';
const otherRoom = {
  id: 'other',
  name: 'Вокруг света',
  ownerId: 'host',
  host: 'Анна',
  players: 1,
  capacity: 2,
  phase: 'LOBBY',
};

async function freezeBeforeNavigation(page: Page) {
  await page.goto('about:blank');
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(60_000);
}

function missingNotice(page: Page) {
  return page.getByRole('alert').filter({ hasText: missingMessage });
}

async function expectOnlyNotice(page: Page, text: string) {
  const notice = missingNotice(page);
  await expect(notice).toHaveText(text);
  await expect(notice).toBeVisible();
  await expect(notice).toHaveAttribute('aria-live', 'polite');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Закрыть уведомление' })).toBeVisible();
}

test('fresh login with a missing link offers another room and dismissal survives polling and reload', async ({
  page,
}) => {
  const server = await startRooms();
  try {
    await page.setViewportSize({ width: 1440, height: 960 });
    await enroll(page, server.url, 'owner');
    await freezeBeforeNavigation(page);
    await page.context().clearCookies();
    let room = otherRoom;
    await page.route('**/api/rooms', (route) =>
      route.fulfill({ json: { rooms: [room], activeRoomId: null } }),
    );
    const joins: number[] = [];
    page.on('response', (response) => {
      if (response.url().endsWith('/api/rooms/join')) joins.push(response.status());
    });
    const root = new URL('/', server.url).href;
    const target = root + '?room=missing';
    await page.goto(target);
    await page.getByLabel('Логин').fill('owner');
    await page.getByLabel('Пароль', { exact: true }).fill('test-only-password-2026');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    const notice = missingNotice(page);
    const close = page.getByRole('button', { name: 'Закрыть уведомление' });
    await expectOnlyNotice(page, chooseRoom);
    await expect(close).toBeVisible();
    await expect(page).toHaveURL(root);
    await expect(page.getByRole('link', { name: `Войти в комнату «${room.name}»` })).toBeVisible();
    await capture(page, 'missing-room-notice-desktop');
    await close.press('Enter');
    await expect(notice).toHaveCount(0);
    await expect(close).toHaveCount(0);
    room = { ...otherRoom, name: 'Новая поездка' };
    await page.clock.runFor(4000);
    await expect(page.getByRole('heading', { name: room.name })).toBeVisible();
    await expect(notice).toHaveCount(0);
    await expect(page).toHaveURL(root);
    await page.reload();
    await expect(page.getByRole('heading', { name: room.name })).toBeVisible();
    await expect(notice).toHaveCount(0);
    expect(joins).toEqual([404]);
    for (const action of ['Space', 'click']) {
      await page.goto(target);
      await expectOnlyNotice(page, chooseRoom);
      if (action === 'click') await close.click();
      else await close.press(action);
      await expect(notice).toHaveCount(0);
      await expect(page).toHaveURL(root);
    }
    expect(joins).toEqual([404, 404, 404]);
  } finally {
    await server.stop();
  }
});

test('restored session updates missing-link guidance without moving the ten-second deadline', async ({
  page,
}) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'owner');
    await freezeBeforeNavigation(page);
    let players = otherRoom.capacity;
    await page.route('**/api/rooms', (route) =>
      route.fulfill({ json: { rooms: [{ ...otherRoom, players }], activeRoomId: null } }),
    );
    await page.goto(new URL('/?room=missing', server.url).href);
    const notice = missingNotice(page);
    await expectOnlyNotice(page, missingMessage);
    await expect(page).toHaveURL(new URL('/', server.url).href);
    await expect(page.getByText('Нет свободных мест')).toBeVisible();
    players = 1;
    await page.clock.runFor(4000);
    await expectOnlyNotice(page, chooseRoom);
    players = otherRoom.capacity;
    await page.clock.runFor(4000);
    await expectOnlyNotice(page, missingMessage);
    await page.clock.runFor(1999);
    await expect(notice).toBeVisible();
    await page.clock.runFor(1);
    await expect(notice).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Закрыть уведомление' })).toHaveCount(0);
    players = 1;
    await page.clock.runFor(2000);
    await expect(page.getByRole('link', { name: /Войти в комнату/ })).toBeVisible();
    await expect(notice).toHaveCount(0);
  } finally {
    await server.stop();
  }
});

test('missing link preserves the reserved seat and expiry does not clear a later leave error', async ({
  page,
}) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'owner');
    await freezeBeforeNavigation(page);
    const seated = { ...otherRoom, id: 'reserved', name: 'Моя поездка' };
    await page.route('**/api/rooms', (route) =>
      route.fulfill({ json: { rooms: [seated, otherRoom], activeRoomId: seated.id } }),
    );
    await page.route('**/api/rooms/leave', (route) =>
      route.fulfill({ status: 404, json: { error: 'Комната закрыта или не существует.' } }),
    );
    await page.goto(new URL('/?room=missing', server.url).href);
    await expectOnlyNotice(page, missingMessage);
    await expect(page.getByRole('link', { name: 'Вернуться в комнату' })).toHaveAttribute(
      'href',
      '/?room=reserved',
    );
    await page.getByRole('button', { name: 'Покинуть комнату' }).click();
    const error = 'Комната закрыта или не существует.';
    const alert = page.getByRole('alert').filter({ hasText: error });
    await expect(alert).toHaveText(error);
    await expect(missingNotice(page)).toHaveText(missingMessage);
    await expect(page.getByRole('alert')).toHaveCount(2);
    await page.clock.runFor(10_000);
    await expect(missingNotice(page)).toHaveCount(0);
    await expect(alert).toBeVisible();
  } finally {
    await server.stop();
  }
});

test('a room link conflict remains a persistent alert', async ({ page }) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'owner');
    await freezeBeforeNavigation(page);
    const error = 'Вы уже в другой комнате.';
    await page.route('**/api/rooms/join', (route) =>
      route.fulfill({ status: 409, json: { error } }),
    );
    await page.goto(new URL('/?room=conflict', server.url).href);
    await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveText(error);
    await expect(missingNotice(page)).toHaveCount(0);
    await page.clock.runFor(10_000);
    await expect(page.getByRole('alert')).toHaveText(error);
  } finally {
    await server.stop();
  }
});
