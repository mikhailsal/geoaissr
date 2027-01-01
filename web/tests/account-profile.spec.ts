import { capture } from './results-screens';
import { expect } from '@playwright/test';
import { test } from './russian-ui';
import { enroll, startRooms } from './account-rooms-helpers';
import { closeLobbyDialog } from './lobby-navigation';

// Value: the account button must reflect the stored color, not a placeholder or an archived seat.
// An edit without a matching room ID cannot overwrite a seated player's live state.
test('the account menu keeps a brown profile through reload and statistics', async ({ page }) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'atlas');
    const account = page.getByRole('button', { name: /^Аккаунт ·/ });
    await account.click();
    const menu = page.getByRole('dialog', { name: 'Аккаунт', exact: true });
    await menu.getByRole('button', { name: 'Изменить профиль' }).click();
    await menu.getByLabel('Имя', { exact: true }).fill('Урал');
    await menu.getByRole('radio', { name: 'коричневый' }).click();
    await menu.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(account).toHaveAccessibleName('Аккаунт · Урал @atlas');
    await page.reload();
    await expect(account.getByRole('img')).toHaveCSS('background-color', 'rgb(141, 85, 36)');
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const stats = page.getByRole('dialog', { name: 'Статистика', exact: true });
    const profile = stats.getByRole('button', { name: 'Профиль', exact: true });
    await expect(profile.getByRole('img')).toHaveCSS('background-color', 'rgb(141, 85, 36)');
    await profile.click();
    await capture(page, 'profile-menu');
    await expect(menu.getByRole('button', { name: 'Изменить профиль' })).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Выйти из аккаунта' })).toBeVisible();
    await closeLobbyDialog(menu);
    await stats.locator('header').getByRole('button', { name: 'К комнатам', exact: true }).click();
    await page.getByLabel('Название комнаты').fill('Атлас');
    await page.getByRole('button', { name: 'Создать комнату' }).click();
    await expect(page.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    const response = await page.request.post(new URL('/api/rooms/profile', page.url()).href, {
      headers: { origin: new URL(page.url()).origin },
      data: { nick: 'Другой', color: 'p-4' },
    });
    expect(response.status()).toBe(409);

    const directory = await page.context().newPage();
    await directory.goto(new URL('/', server.url).href);
    await directory.getByRole('button', { name: /^Аккаунт ·/ }).click();
    const seated = directory.getByRole('dialog', { name: 'Аккаунт', exact: true });
    await expect(seated.getByRole('link', { name: 'К комнате' })).toBeVisible();
    await capture(directory, 'profile-seated');
    await seated.getByRole('button', { name: 'Изменить профиль' }).click();
    await seated.getByLabel('Имя', { exact: true }).fill('Алтай');
    await seated.getByRole('radio', { name: 'изумрудный' }).click();
    await seated.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(directory.getByRole('button', { name: 'Аккаунт · Алтай @atlas' })).toBeVisible();
    const player = page.getByRole('article', { name: 'Алтай', exact: true });
    await expect(player).toBeVisible();
    await expect(player).toHaveAttribute('style', /--participant-color:\s*var\(--p-7\)/);
    await directory.reload();
    await expect(
      directory.getByRole('button', { name: 'Аккаунт · Алтай @atlas' }).getByRole('img'),
    ).toHaveCSS('background-color', 'rgb(12, 166, 120)');
    await directory.getByRole('button', { name: 'Аккаунт · Алтай @atlas' }).click();
    const language = seated.getByRole('combobox', { name: 'Язык интерфейса', exact: true });
    await expect(language).toHaveValue('ru');
    await Promise.all([directory.waitForEvent('domcontentloaded'), language.selectOption('en')]);
    await expect(directory.locator('html')).toHaveAttribute('lang', 'en');
    await directory.getByRole('button', { name: 'Account · Алтай @atlas', exact: true }).click();
    await expect(
      directory.getByRole('combobox', { name: 'Interface language', exact: true }),
    ).toHaveValue('en');
    await directory.close();
  } finally {
    await server.stop();
  }
});
