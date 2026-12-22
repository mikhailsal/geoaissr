import { expect, test } from '@playwright/test';
import { enroll, startRooms } from './account-rooms-helpers';

test('same-tab invitations survive a late login success', async ({ page }) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'owner');
    await page.getByRole('button', { name: 'Пригласить игрока' }).click();
    const invite = new URL(await page.getByLabel('Одноразовая ссылка').inputValue());
    await page.context().clearCookies();
    await page.goto(new URL('/', server.url).href);
    await page.getByLabel('Логин').fill('owner');
    await page.getByLabel('Пароль').fill('test-only-password-2026');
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
    await expect(create).toBeEnabled();
    await expect(page.getByLabel('Логин')).toHaveValue('player');
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally {
    await server.stop();
  }
});
