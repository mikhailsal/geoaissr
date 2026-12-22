import { expect, test, type Page, type Route } from '@playwright/test';
import { enroll, startRooms } from './account-rooms-helpers';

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
