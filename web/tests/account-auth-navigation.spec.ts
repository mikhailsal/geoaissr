import { expect, type Page, type Route } from '@playwright/test';
import { test } from './russian-ui';
import { enroll, startRooms } from './account-rooms-helpers';

async function prepareLogin(page: Page, url: string) {
  await enroll(page, url, 'owner');
  await page.getByRole('button', { name: 'Пригласить игрока' }).click();
  const invite = new URL(await page.getByLabel('Одноразовая ссылка').inputValue());
  // Unload the owner session so the same tab boots a fresh document without cookies.
  await page.goto('about:blank');
  await page.context().clearCookies();
  await page.goto(new URL('/', url).href);
  await page.getByLabel('Логин').fill('owner');
  await page.getByLabel('Пароль').fill('test-only-password-2026');
  return invite;
}

test('same-tab invitations survive a late login success', async ({ page }) => {
  const server = await startRooms();
  try {
    const invite = await prepareLogin(page, server.url);
    await page.evaluate(() => {
      const scope: Window = window;
      const fetch = scope.fetch.bind(scope);
      scope.fetch = async (...args) => {
        const response = await fetch(...args);
        if (response.ok && response.url.endsWith('/api/account/login')) {
          const body: unknown = await response.json();
          response.json = async () => {
            await new Promise<void>((resolve) => {
              window.addEventListener(
                'release-login',
                () => {
                  resolve();
                },
                { once: true },
              );
              location.hash = 'invite=pending';
            });
            return body;
          };
        }
        return response;
      };
    });
    await page.getByRole('button', { name: 'Войти' }).click();
    const create = page.getByRole('button', { name: 'Создать аккаунт' });
    await page.getByTestId('diagnostics-consent').check();
    await expect(create).toBeEnabled();
    await page.getByLabel('Логин').fill('previous');
    await page.evaluate((hash) => {
      location.hash = hash;
    }, invite.hash);
    await expect(page.getByLabel('Логин')).toHaveValue('');
    await page.getByLabel('Логин').fill('player');
    await page.evaluate(() => {
      window.dispatchEvent(new Event('release-login'));
      return new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    });
    await page.getByTestId('diagnostics-consent').check();
    await expect(create).toBeEnabled();
    await expect(page.getByLabel('Логин')).toHaveValue('player');
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally {
    await server.stop();
  }
});

test('a delayed login cookie cannot replace the invited session', async ({ page, request }) => {
  const server = await startRooms();
  try {
    const invite = await prepareLogin(page, server.url);
    let login: Route | undefined;
    await page.route('**/api/account/login', (route) => {
      login = route;
    });
    await page.getByRole('button', { name: 'Войти' }).click();
    await expect.poll(() => Boolean(login)).toBe(true);
    if (!login) throw new Error('No login held');
    const pending = login.request();
    // Unlike route.fetch(), the request fixture keeps Set-Cookie out of the browser's jar.
    const response = await request.fetch(pending, {
      headers: { ...pending.headers(), origin: new URL(pending.url()).origin },
    });
    await expect(response).toBeOK();
    expect(response.headers()['set-cookie']).toBeTruthy();

    await page.evaluate((hash) => {
      location.hash = hash;
    }, invite.hash);
    await page.getByLabel('Новый пароль').fill('test-only-password-2026');
    await page.getByLabel('Логин').fill('player');
    await page.getByTestId('diagnostics-consent').check();
    await page.getByRole('button', { name: 'Создать аккаунт' }).click();
    await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();

    await login.fulfill({ response });
    await expect.poll(() => pending.failure()).not.toBeNull();
    const me = await page.request.get(new URL('/api/account/me', page.url()).href);
    await expect(me).toBeOK();
    const session: unknown = await me.json();
    expect(session).toMatchObject({ account: { login: 'player', isOwner: false } });
  } finally {
    await server.stop();
  }
});
