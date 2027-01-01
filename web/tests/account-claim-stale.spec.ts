import { expect } from '@playwright/test';
import { test } from './russian-ui';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { enroll, startRooms } from './account-rooms-helpers';

// A code verified before the shared browser signed in must not replace the new
// account, consume the profile code, or carry the first tab's room to the owner.
test('a stale anonymous claim refreshes the replacement account without claiming', async ({
  page,
  context,
}) => {
  const guest = {
    profileId: 'old-guest',
    profileToken: 'abcd'.repeat(8),
    nick: 'Лена',
    role: 'guest',
    color: 'p-4',
  } as const;
  const app = await startRooms(guest);
  try {
    const { origin } = new URL(app.url);
    const joins: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/rooms/join')) joins.push(request.url());
    });
    await page.goto(`${origin}/?room=old-room`);
    await page.getByRole('button', { name: 'У меня есть код профиля' }).click();
    await page.getByLabel('Логин').fill('lena');
    await page.getByLabel('Новый пароль').fill('guest-password');
    await page.getByLabel('Код профиля').fill(guest.profileToken);
    const create = page.getByRole('button', { name: 'Создать аккаунт' });
    await create.click();
    const consent = page.getByTestId('diagnostics-consent');
    await expect(consent).toBeVisible();
    await expect(consent).not.toBeChecked();

    const second = await context.newPage();
    await enroll(second, app.url, 'owner');
    const file = join(app.dataDir, 'profiles.json');
    const before = readFileSync(file, 'utf8');
    await consent.check();
    const result = page.waitForResponse(`${origin}/api/account/enroll`);
    await create.click();
    expect((await result).status()).toBe(409);
    await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Аккаунт ·/ })).toHaveAccessibleName(/owner/);
    expect(page.url()).toBe(`${origin}/`);
    expect(joins).toEqual([]);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(await (await second.request.get(`${origin}/api/account/me`)).json()).toMatchObject({
      account: { login: 'owner', isOwner: true },
    });
  } finally {
    await app.stop();
  }
});
