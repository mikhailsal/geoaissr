import { expect, test, type Page, type Route } from '@playwright/test';
import { enroll, startRooms } from './account-rooms-helpers';

const activity = '**/api/account/activity';
const rooms = (page: Page) => page.getByRole('heading', { name: 'Комнаты', exact: true });
const login = (page: Page) => page.getByRole('heading', { name: 'Вход в GeoAIssr' });
const settings = (page: Page) => page.getByRole('button', { name: /^Аккаунт ·/ });
const logoutAll = (page: Page) => page.getByRole('button', { name: 'Выйти на всех устройствах' });

async function signIn(page: Page, url: string) {
  await page.goto(new URL('/', url).href);
  await page.getByLabel('Логин').fill('owner');
  await page.getByLabel('Пароль').fill('test-only-password-2026');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(rooms(page)).toBeVisible();
}

async function cookie(page: Page) {
  const cookies = await page.context().cookies(page.url());
  const session = cookies.find((c) => c.name === 'geoaissr_account');
  if (!session) throw new Error('Missing session cookie');
  return session;
}

// Chromium uses its own wall clock for cookies, independent of page.clock.
// Shorten just the browser deadline to make even sub-second renewals observable.
async function shorten(page: Page) {
  const expires = Math.floor(Date.now() / 1000) + 120;
  await page.context().addCookies([{ ...(await cookie(page)), expires }]);
  expect((await cookie(page)).expires).toBe(expires);
  return expires;
}
async function renewed(page: Page) {
  const seconds = (await cookie(page)).expires - Date.now() / 1000;
  expect(seconds).toBeGreaterThan(89 * 86400);
  expect(seconds).toBeLessThanOrEqual(90 * 86400 + 1);
}
async function expectActivity(page: Page, action: () => Promise<unknown>) {
  await shorten(page);
  const accepted = page.waitForResponse(activity);
  await action();
  const response = await accepted;
  expect(response.status()).toBe(200);
  expect(response.request().method()).toBe('POST');
  expect(response.request().postData()).toBe('{}');
  await response.finished();
  await renewed(page);
}

test('a returning browser skips sign-in after restart, including on a closed room link', async ({
  page,
}) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'owner');
    await renewed(page);
    expect((await cookie(page)).httpOnly).toBe(true);
    await page.getByLabel('Название комнаты').fill('Север');
    await page.getByRole('button', { name: 'Создать комнату' }).click();
    await expect(page.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    const link = page.url();
    const home = new URL('/', link).href;
    await page.goto('about:blank');
    await server.restart();
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.querySelector('input[autocomplete="current-password"]')) {
          sessionStorage.setItem('sawLogin', 'yes');
        }
      }).observe(document, { childList: true, subtree: true });
    });
    const visit = page.waitForResponse(activity);
    await page.goto(home);
    expect((await visit).status()).toBe(200);
    await expect(rooms(page)).toBeVisible();
    await expectActivity(page, () => page.goto(link));
    await expect(rooms(page)).toBeVisible();
    await expect(page.getByText(/Комната по этой ссылке больше недоступна/)).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('sawLogin'))).toBeNull();
  } finally {
    await server.stop();
  }
});

async function visibility(page: Page, hidden: boolean) {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

test('visible returns and input renew the session, unlike hidden loads, polls and held keys', async ({
  browser,
}) => {
  const server = await startRooms();
  const page = await browser.newPage({ hasTouch: true });
  try {
    await page.clock.install();
    await enroll(page, server.url, 'owner');
    const short = await shorten(page);
    await page.addInitScript(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    });
    let activities = 0;
    page.on('request', (request) => {
      if (request.url().endsWith('/api/account/activity')) activities++;
    });
    await page.reload();
    await expect(rooms(page)).toBeVisible();
    await page.clock.fastForward(9000);
    expect((await cookie(page)).expires).toBe(short);
    expect(activities).toBe(0);
    await expectActivity(page, () => visibility(page, false));
    await expectActivity(page, () => rooms(page).click());
    await expectActivity(page, () => rooms(page).tap());
    await expectActivity(page, () => page.keyboard.down('Shift'));
    const beforePoll = await shorten(page);
    await page.keyboard.down('Shift');
    await page.keyboard.up('Shift');
    const poll = page.waitForResponse('**/api/account/me');
    await page.clock.fastForward(4100);
    expect((await poll).status()).toBe(200);
    await visibility(page, true);
    await page.clock.fastForward(8100);
    expect(activities).toBe(4);
    expect((await cookie(page)).expires).toBe(beforePoll);
  } finally {
    await page.close();
    await server.stop();
  }
});

test('single logout leaves another browser signed in, failed logout-all does not claim success', async ({
  page,
  browser,
}) => {
  const server = await startRooms();
  const second = await browser.newPage();
  const guest = await browser.newPage();
  try {
    await enroll(page, server.url, 'owner');
    await page.getByRole('button', { name: 'Пригласить игрока' }).click();
    await enroll(guest, await page.getByLabel('Одноразовая ссылка').inputValue(), 'guest');
    await page.keyboard.press('Escape');
    await signIn(second, server.url);
    await renewed(second);
    await settings(page).click();
    await page.getByRole('button', { name: 'Выйти из аккаунта' }).click();
    await expect(login(page)).toBeVisible();
    await second.reload();
    await expect(rooms(second)).toBeVisible();
    await signIn(page, server.url);
    await settings(page).click();
    await page.route(
      '**/api/account/logout-all',
      (route) => route.fulfill({ status: 503, json: { error: 'Попробуйте позже.' } }),
      { times: 1 },
    );
    await logoutAll(page).click();
    await expect(page.getByRole('alert')).toHaveText('Попробуйте позже.');
    await logoutAll(page).click();
    await expect(login(page)).toBeVisible();
    await second.reload();
    await expect(login(second)).toBeVisible();
    await guest.reload();
    await expect(rooms(guest)).toBeVisible();
    await settings(guest).click();
    await expect(logoutAll(guest)).toBeEnabled();
  } finally {
    await guest.close();
    await second.close();
    await server.stop();
  }
});

test('a held renewal cannot overwrite a new login after logout', async ({ page, request }) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'owner');
    let held: Route | undefined;
    await page.route(
      activity,
      (route) => {
        held = route;
      },
      { times: 1 },
    );
    await settings(page).click();
    await expect.poll(() => Boolean(held)).toBe(true);
    if (!held) throw new Error('No renewal held');
    const pending = held.request();
    const response = await request.fetch(pending, {
      headers: {
        ...pending.headers(),
        origin: new URL(pending.url()).origin,
        cookie: `geoaissr_account=${(await cookie(page)).value}`,
      },
    });
    await expect(response).toBeOK();
    expect(response.headers()['set-cookie']).toBeTruthy();
    await logoutAll(page).click();
    await expect(login(page)).toBeVisible();
    await signIn(page, server.url);
    await held.fulfill({ response });
    await expect.poll(() => pending.failure()).not.toBeNull();
    await page.reload();
    await expect(rooms(page)).toBeVisible();
  } finally {
    await server.stop();
  }
});

test('a burst retains the final input and stops on an expired session', async ({ page }) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'owner');
    let held: Route | undefined;
    await page.route(
      activity,
      (route) => {
        held = route;
      },
      { times: 1 },
    );
    await page.keyboard.press('Shift');
    await expect.poll(() => Boolean(held)).toBe(true);
    if (!held) throw new Error('No renewal held');
    await rooms(page).click();
    await page.keyboard.press('Shift');
    await page.route(activity, (route) => route.fulfill({ status: 401, json: {} }), { times: 1 });
    await held.fulfill({ json: { ok: true } });
    await expect(login(page)).toBeVisible();
  } finally {
    await server.stop();
  }
});

test('a stale settings dialog cannot log out a different profile in another tab', async ({
  page,
}) => {
  const server = await startRooms();
  const other = await page.context().newPage();
  try {
    await enroll(page, server.url, 'owner');
    await page.getByRole('button', { name: 'Пригласить игрока' }).click();
    const invite = await page.getByLabel('Одноразовая ссылка').inputValue();
    // Keep the owner's settings mounted across a shared-cookie change, even on slow runners.
    await page.route('**/api/rooms', (route) => route.fulfill({ status: 503, json: {} }));
    await enroll(other, invite, 'guest');
    await logoutAll(page).click();
    await expect(page.getByText('Аккаунт изменился. Обновите страницу.')).toBeVisible();
    await other.reload();
    await expect(rooms(other)).toBeVisible();
  } finally {
    await other.close();
    await server.stop();
  }
});
