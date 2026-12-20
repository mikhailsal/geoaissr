import { defaultAvatar } from '../../shared/avatar';
import { historicalWin } from '../../test/fixtures/returning-profile';
import { expect, test, type Page } from '@playwright/test';
import { startRooms } from './account-rooms-helpers';

const guest = {
  profileId: 'synthetic-legacy-guest',
  profileToken: '0123456789abcdef0123456789abcdef',
  role: 'guest',
  color: 'p-3',
  nick: 'Север',
} as const;
const login = 'claimed-guest';
const password = 'synthetic-claim-password';

async function credentialFields(page: Page, mode: 'claim' | 'login') {
  const form = page.locator('form');
  await expect(form).toHaveAttribute('method', 'post');
  const username = form.getByLabel('Логин', { exact: true });
  const secret = form.getByLabel(mode === 'claim' ? 'Новый пароль' : 'Пароль', { exact: true });
  await expect(username).toHaveAttribute('name', 'login');
  await expect(username).toHaveJSProperty('type', 'text');
  await expect(username).toHaveAttribute('autocomplete', 'username');
  await expect(secret).toHaveAttribute('name', 'password');
  await expect(secret).toHaveAttribute('type', 'password');
  await expect(secret).toHaveAttribute(
    'autocomplete',
    mode === 'claim' ? 'new-password' : 'current-password',
  );
  return { username, secret };
}

async function expectGuestSession(page: Page) {
  await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
  const response = await page.request.get(new URL('/api/account/me', page.url()).href);
  await expect(response).toBeOK();
  const session: unknown = await response.json();
  expect(session).toMatchObject({
    account: {
      profileId: guest.profileId,
      nick: guest.nick,
      login,
      canHost: false,
      isOwner: false,
    },
  });
  await expect(page.getByRole('button', { name: 'Создать комнату' })).toHaveCount(0);
  await expect(page.getByText('Управление игроками', { exact: true })).toHaveCount(0);
}

// /ship: Value: protects=a manual claim and later login preserve the original guest identity and permissions;
// fails_when=claim replaces the profile, grants host rights or uses the wrong password-field semantics;
// why_new=bootstrap and invite flows do not exercise ticketless legacy claim; seam=none;
// no_claim=real password-manager prompts or real user data; the v1 registry is synthetic.
test('a legacy guest can claim by code and sign back into the same guest profile', async ({
  page,
}) => {
  const server = await startRooms(guest);
  try {
    await page.goto(new URL('/', server.url).href);
    await expect(page.getByRole('heading', { name: 'Вход в GeoAIssr' })).toBeVisible();
    await page.getByRole('button', { name: 'У меня есть код профиля' }).click();
    const claim = await credentialFields(page, 'claim');
    const code = page.getByLabel('Код профиля', { exact: true });
    await expect(code).toHaveAttribute('name', 'code');
    await claim.username.fill(login);
    await claim.secret.fill(password);
    await code.fill(guest.profileToken);
    await page.getByRole('button', { name: 'Создать аккаунт' }).click();
    await expectGuestSession(page);

    await page.getByRole('button', { name: /^Аккаунт ·/ }).click();
    await page.getByRole('button', { name: 'Выйти из аккаунта' }).click();
    const signIn = await credentialFields(page, 'login');
    await signIn.username.fill(login);
    await signIn.secret.fill(password);
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await expectGuestSession(page);
  } finally {
    await server.stop();
  }
});

// Value: opening statistics without a room must load the real wardrobe even when the
// archived name and seat differ. An unavailable opponent must have no generated model.
test('the directory shows the saved lobby portrait and clears it for an unknown seat', async ({
  page,
}) => {
  const profile = { ...guest, avatar: { ...defaultAvatar(true), outfit: 'moto' } };
  const match = historicalWin(profile);
  const seat = match.participants[0];
  if (!seat) throw new Error('Missing historical seat');
  match.participants.push({
    ...seat,
    id: 'lost',
    name: 'Путник',
    profileId: undefined,
    color: 'p-4',
  });
  const server = await startRooms(profile, [match]);
  try {
    await page.goto(new URL('/', server.url).href);
    await page.getByRole('button', { name: 'У меня есть код профиля' }).click();
    const claim = await credentialFields(page, 'claim');
    await claim.username.fill(login);
    await claim.secret.fill(password);
    await page.getByLabel('Код профиля', { exact: true }).fill(profile.profileToken);
    await page.getByRole('button', { name: 'Создать аккаунт' }).click();
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика' });
    const portrait = dialog.getByRole('region', { name: 'Сводка' }).locator('[data-avatar-base]');
    await expect(portrait).toHaveAttribute('data-avatar-base', 'robot');
    await expect(portrait).toHaveAttribute('data-avatar-outfit', 'moto');
    await dialog.getByRole('button', { name: /Путник/ }).click();
    await expect(dialog.getByRole('heading', { name: 'Путник', exact: true })).toBeVisible();
    await expect(portrait).toHaveCount(0);
    await dialog.getByRole('button', { name: /Север/ }).click();
    await expect(portrait).toHaveAttribute('data-avatar-outfit', 'moto');
  } finally {
    await server.stop();
  }
});
