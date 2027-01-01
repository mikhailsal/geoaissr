import { expect, test, type Page } from '@playwright/test';
import {
  accountErrorsFor,
  diagnosticTextFor,
  entryTextFor,
  languageTextFor,
  shellTextFor,
} from '../src/i18n/shell';
import { enroll, startRooms } from './account-rooms-helpers';
import { assertNoHorizontalOverflow, roundMapReady, startIsolatedFakeServer } from './helpers';
import { capture } from './results-screens';

// The browser locale must not pick the UI language, even on a first visit from Russia.
test.use({ locale: 'ru-RU' });

type Language = 'en' | 'ru';

function picker(page: Page, language: Language) {
  const name = language === 'en' ? 'Interface language' : 'Язык интерфейса';
  return page.getByRole('combobox', { name, exact: true });
}

async function expectEntry(page: Page, language: Language) {
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  const control = picker(page, language);
  await expect(control).toBeVisible();
  await expect(control).toBeEnabled();
  await expect(control).toHaveValue(language);
  await expect(control.locator('option:checked')).toHaveText(
    language === 'en' ? 'English' : 'Русский',
  );
}

async function switchLanguage(page: Page, next: Language) {
  const control = picker(page, next === 'en' ? 'ru' : 'en');
  await Promise.all([page.waitForEvent('domcontentloaded'), control.selectOption(next)]);
  await expectEntry(page, next);
  expect(await page.evaluate(() => localStorage.getItem('geoaissr.uiLanguage'))).toBe(next);
}

test('account sign-in offers both languages before authentication', async ({ page }) => {
  const server = await startRooms();
  try {
    await page.goto(new URL('/', server.url).href);
    await expectEntry(page, 'en');
    const password = page.getByLabel('Password', { exact: true });
    await expect(password).toBeVisible();
    await capture(page, 'language-account-en');
    await switchLanguage(page, 'ru');
    await expect(page.getByLabel('Пароль', { exact: true })).toBeVisible();
    await capture(page, 'language-account-ru');
    await switchLanguage(page, 'en');
    await expect(password).toBeVisible();
  } finally {
    await server.stop();
  }
});

async function switchTicket(page: Page, link: string, next: Language) {
  const url = new URL(link);
  const hash = new URLSearchParams(url.hash.slice(1));
  const secret = hash.get('bootstrap') ?? hash.get('invite') ?? hash.get('reset');
  if (!secret) throw new Error('Missing fake ticket');
  url.hash = '';
  await expect(page).toHaveURL(url.href);
  await switchInPlace(page, next);
  expect(page.url()).toBe(url.href);
  const state = await page.evaluate(
    (value) => ({
      language: localStorage.getItem('geoaissr.uiLanguage'),
      exposed: JSON.stringify([
        localStorage,
        sessionStorage,
        history.state,
        document.cookie,
        window.name,
      ]).includes(value),
    }),
    secret,
  );
  expect(state).toEqual({ language: next, exposed: false });
}

async function switchInPlace(page: Page, next: Language) {
  // Even a transient replaceState restoring the fragment would expose the ticket.
  let navigated = false;
  const track = () => {
    navigated = true;
  };
  page.on('framenavigated', track);
  await picker(page, next === 'en' ? 'ru' : 'en').selectOption(next);
  await expectEntry(page, next);
  page.off('framenavigated', track);
  expect(navigated).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('geoaissr.uiLanguage'))).toBe(next);
}

async function enrollWithSwitch(page: Page, link: string, login: string) {
  await page.goto(link);
  await expectEntry(page, 'en');
  const owner = login === 'owner';
  await expect(
    page.getByRole('heading', { name: owner ? 'First owner' : 'Create account' }),
  ).toBeVisible();
  await page.getByLabel('Username').fill(login);
  await page.getByLabel('New password').fill('synthetic-ticket-password');
  const consent = page.getByTestId('diagnostics-consent');
  await consent.check();
  if (owner) {
    await page.route('**/api/account/enroll', (route) => route.abort(), { times: 1 });
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('alert')).toHaveText(accountErrorsFor('en').noConnection);
  }
  await switchTicket(page, link, 'ru');
  const labels = entryTextFor('ru');
  await expect(
    page.getByRole('heading', { name: owner ? labels.firstOwner : labels.createAccount }),
  ).toBeVisible();
  await expect(page.getByLabel(labels.username)).toHaveValue(login);
  await expect(consent).toHaveAccessibleName(diagnosticTextFor('ru').consent);
  await expect(consent).toBeChecked();
  if (owner) await expect(page.getByRole('alert')).toHaveText(accountErrorsFor('ru').noConnection);
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    page.getByRole('button', { name: labels.createAccount }).click(),
  ]);
  await expect(
    page.getByRole('heading', { name: shellTextFor('ru').rooms, exact: true }),
  ).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
}

async function issueLink(owner: Page, profileId?: string) {
  const { origin } = new URL(owner.url());
  const route = profileId ? 'issue-reset' : 'invite';
  const response = await owner.request.post(`${origin}/api/account/${route}`, {
    headers: { origin },
    data: profileId ? { profileId } : {},
  });
  await expect(response).toBeOK();
  const { token } = (await response.json()) as { token: string };
  return `${origin}/#${profileId ? 'reset' : 'invite'}=${encodeURIComponent(token)}`;
}

async function leaveTicket(page: Page, button: string, language: Language) {
  let navigations = 0;
  const track = () => {
    navigations++;
  };
  page.on('framenavigated', track);
  await page.getByRole('button', { name: button, exact: true }).click();
  await expect(page.getByRole('heading', { name: entryTextFor(language).signIn })).toBeVisible();
  await expectEntry(page, language);
  page.off('framenavigated', track);
  expect(navigations).toBe(0);
}

test('bootstrap, invite and reset stay usable without exposing their tickets on language change', async ({
  page: owner,
  browser,
}) => {
  const server = await startRooms();
  const guest = await browser.newPage();
  try {
    await enrollWithSwitch(owner, server.url, 'owner');
    await enrollWithSwitch(guest, await issueLink(owner), 'guest');
    const me = await guest.request.get(new URL('/api/account/me', server.url).href);
    await expect(me).toBeOK();
    const { account } = (await me.json()) as { account: { profileId: string } };
    const link = await issueLink(owner, account.profileId);
    await guest.goto('about:blank');
    await guest.goto(link);
    await expectEntry(guest, 'ru');
    await expect(
      guest.getByRole('heading', { name: entryTextFor('ru').resetPassword }),
    ).toBeVisible();
    await switchTicket(guest, link, 'en');
    await expect(guest.getByRole('heading', { name: 'Reset password' })).toBeVisible();
    await expect(guest.getByLabel('Username')).toHaveCount(0);
    const password = 'synthetic-new-ticket-password';
    await guest.getByLabel('New password').fill(password);
    await leaveTicket(guest, 'Save password', 'en');
    await expect(guest.getByRole('status')).toHaveText(entryTextFor('en').passwordChanged);
    await guest.getByLabel('Username').fill('guest');
    await guest.getByLabel('Password', { exact: true }).fill(password);
    await guest.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(guest.getByRole('heading', { name: 'Rooms', exact: true })).toBeVisible();
    expect(new URL(guest.url()).hash).toBe('');
  } finally {
    await guest.close();
    await server.stop();
  }
});

const legacyGuest = {
  profileId: 'old-guest',
  profileToken: 'abcd'.repeat(8),
  nick: 'Lena',
  role: 'guest',
  color: 'p-4',
} as const;

async function beginClaim(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole('button', { name: entryTextFor('en').haveCode }).click();
  await page.getByLabel('Username').fill('lena');
  await page.getByLabel('New password').fill('guest-password');
  await page.getByLabel('Profile code').fill(legacyGuest.profileToken);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByTestId('diagnostics-consent')).toBeVisible();
}

test('switching language never hands an anonymous room link to another tab’s account', async ({
  page,
  context,
}) => {
  const server = await startRooms(legacyGuest);
  const login = await context.newPage();
  const owner = await context.newPage();
  try {
    const { origin } = new URL(server.url);
    const room = `${origin}/?room=old-room`;
    await beginClaim(page, room);
    await login.goto(room);
    await login.getByLabel('Username').fill('lena');
    await enrollWithSwitch(owner, server.url, 'owner');
    const restores: string[] = [];
    for (const tab of [page, login]) {
      tab.on('request', (request) => {
        const path = new URL(request.url()).pathname;
        if (path === '/api/account/me' || path === '/api/rooms/join') restores.push(path);
      });
      await switchInPlace(tab, 'ru');
      await expect(tab).toHaveURL(room);
      await expect(tab.getByLabel(entryTextFor('ru').username)).toHaveValue('lena');
    }
    expect(restores).toEqual([]);
    await expect(page.getByLabel(shellTextFor('ru').profileCode)).toHaveValue(
      legacyGuest.profileToken,
    );
    const consent = page.getByTestId('diagnostics-consent');
    await expect(consent).not.toBeChecked();
    await consent.check();
    const response = page.waitForResponse(`${origin}/api/account/enroll`);
    await page.getByRole('button', { name: entryTextFor('ru').createAccount }).click();
    expect((await response).status()).toBe(409);
    await expect(page.getByRole('button', { name: /^Аккаунт ·/ })).toHaveAccessibleName(/owner/);
    await expect(page).toHaveURL(`${origin}/`);
    expect(restores).not.toContain('/api/rooms/join');
  } finally {
    await login.close();
    await owner.close();
    await server.stop();
  }
});

test('a ticketless claim keeps switching in place through cancellation without a room', async ({
  page,
}) => {
  const server = await startRooms(legacyGuest);
  try {
    await beginClaim(page, new URL('/', server.url).href);
    await switchInPlace(page, 'ru');
    await expect(page.getByTestId('diagnostics-consent')).toBeVisible();
    await leaveTicket(page, entryTextFor('ru').toSignIn, 'ru');
    await switchInPlace(page, 'en');
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  } finally {
    await server.stop();
  }
});

test('a language-switched enrollment cannot transfer its room to a competing cookie', async ({
  page,
  context,
  browser,
}) => {
  const server = await startRooms();
  const owner = await browser.newPage();
  const other = await context.newPage();
  try {
    await enrollWithSwitch(owner, server.url, 'owner');
    const { origin } = new URL(server.url);
    const created = await owner.request.post(`${origin}/api/rooms/create`, {
      headers: { origin },
      data: { name: 'Atlas' },
    });
    await expect(created).toBeOK();
    const { roomId } = (await created.json()) as { roomId: string };
    const link = new URL(await issueLink(owner));
    link.searchParams.set('room', roomId);
    await page.goto(link.href);
    await expectEntry(page, 'en');
    await page.getByLabel('Username').fill('guest');
    await page.getByLabel('New password').fill('synthetic-ticket-password');
    await page.getByTestId('diagnostics-consent').check();
    await switchTicket(page, link.href, 'ru');

    const joins: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/rooms/join') joins.push(request.url());
    });
    // Replace the shared cookie after enrollment but before the new document reads /me.
    await page.route(
      (url) => url.searchParams.get('room') === roomId,
      async (route) => {
        const me = await page.request.get(`${origin}/api/account/me`);
        await expect(me).toBeOK();
        expect(await me.json()).toMatchObject({ account: { login: 'guest' } });
        await enroll(other, await issueLink(owner), 'replacement');
        await route.continue();
      },
      { times: 1 },
    );
    await page.getByRole('button', { name: entryTextFor('ru').createAccount }).click();
    await expect(page.getByRole('button', { name: /^Аккаунт ·/ })).toHaveAccessibleName(
      /replacement/,
    );
    await expect(page).toHaveURL(`${origin}/`);
    expect(joins).toEqual([]);
    const rooms = await page.request.get(`${origin}/api/rooms`);
    await expect(rooms).toBeOK();
    expect(await rooms.json()).toMatchObject({
      activeRoomId: null,
      rooms: [{ id: roomId, players: 1 }],
    });
  } finally {
    await other.close();
    await owner.close();
    await server.stop();
  }
});

test('leaving a switched reset form shows sign-in in place without the fragment', async ({
  page,
}) => {
  const server = await startRooms();
  try {
    const link = new URL('/#reset=synthetic-discard', server.url).href;
    await page.goto(link);
    await expect(page.getByRole('heading', { name: 'Reset password' })).toBeVisible();
    await switchTicket(page, link, 'ru');
    await leaveTicket(page, entryTextFor('ru').toSignIn, 'ru');
    await expect(page.getByLabel(entryTextFor('ru').password, { exact: true })).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
  } finally {
    await server.stop();
  }
});

test('cancelling an invite and resetting another profile never re-enter the signed-in account', async ({
  page: owner,
  browser,
}) => {
  const server = await startRooms();
  const guest = await browser.newPage();
  try {
    await enrollWithSwitch(owner, server.url, 'owner');
    await enrollWithSwitch(guest, await issueLink(owner), 'guest');
    const me = new URL('/api/account/me', server.url).href;
    const response = await guest.request.get(me);
    await expect(response).toBeOK();
    const { account } = (await response.json()) as { account: { profileId: string } };
    const invite = new URL(await issueLink(owner));
    const reset = new URL(await issueLink(owner, account.profileId));
    await owner.goto('about:blank');
    const restores: string[] = [];
    owner.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (path === '/api/account/me' || path === '/api/rooms/join') restores.push(path);
    });
    // Only explicitly opening the reset link again should present the reset form.
    for (const [link, save] of [
      [invite, false],
      [reset, false],
      [reset, true],
    ] as const) {
      link.searchParams.set('room', 'ticket-room');
      await owner.goto(link.href);
      await expectEntry(owner, 'ru');
      await switchTicket(owner, link.href, 'en');
      if (save) await owner.getByLabel('New password').fill('replacement-password');
      await leaveTicket(owner, save ? 'Save password' : 'Back to sign-in', 'en');
      await switchTicket(owner, link.href, 'ru');
      await expect(owner.getByRole('heading', { name: entryTextFor('ru').signIn })).toBeVisible();
      if (save) {
        await expect(owner.getByRole('status')).toHaveText(entryTextFor('ru').passwordChanged);
      }
      expect(restores).toEqual([]);
      // A separate API read proves the unrelated owner cookie wasn't cleared either.
      const preserved = await owner.request.get(me);
      await expect(preserved).toBeOK();
      expect(await preserved.json()).toMatchObject({ account: { login: 'owner', isOwner: true } });
    }
  } finally {
    await guest.close();
    await server.stop();
  }
});

test('denied language storage keeps the selected language and the filled ticket usable', async ({
  page,
}) => {
  const server = await startRooms();
  try {
    await page.goto(server.url);
    await expectEntry(page, 'en');
    await page.getByLabel('Username').fill('owner');
    const password = 'synthetic-ticket-password';
    await page.getByLabel('New password').fill(password);
    await page.getByTestId('diagnostics-consent').check();
    await page.evaluate(() => {
      const local = localStorage.setItem.bind(localStorage);
      const session = sessionStorage.setItem.bind(sessionStorage);
      Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
        if (this === localStorage && key === 'geoaissr.uiLanguage') {
          throw new DOMException('Denied language write', 'SecurityError');
        }
        (this === localStorage ? local : session)(key, value);
      };
    });
    await picker(page, 'en').selectOption('ru');
    await expectEntry(page, 'en');
    await expect(page.getByRole('alert')).toHaveText(languageTextFor('en').failed);
    expect(await page.evaluate(() => localStorage.getItem('geoaissr.uiLanguage'))).toBeNull();
    expect(new URL(page.url()).hash).toBe('');
    await expect(page.getByRole('heading', { name: 'First owner' })).toBeVisible();
    await expect(page.getByLabel('Username')).toHaveValue('owner');
    await expect(page.getByLabel('New password')).toHaveValue(password);
    await expect(page.getByTestId('diagnostics-consent')).toBeChecked();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Rooms', exact: true })).toBeVisible();
  } finally {
    await server.stop();
  }
});

async function join(page: Page, nick: string, language: Language) {
  const english = language === 'en';
  await page.getByLabel(english ? 'Your name' : 'Ваше имя').fill(nick);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: english ? 'Join' : 'Войти', exact: true }).click();
  await page.getByRole('button', { name: english ? 'Got it' : 'Понятно', exact: true }).click();
}

async function openSettings(page: Page, language: Language) {
  const english = language === 'en';
  const name = english ? 'Match settings' : 'Настройки партии';
  await page.getByRole('button', { name, exact: true }).click();
  const dialog = page.getByRole('dialog', { name, exact: true });
  await dialog
    .getByText(english ? 'Additional rules' : 'Дополнительные правила', { exact: true })
    .click();
  return {
    replies: dialog.getByRole('combobox', {
      name: english ? 'AI reply language' : 'Язык ответов ИИ',
      exact: true,
    }),
    close: dialog.getByRole('button', { name: english ? 'Close' : 'Закрыть', exact: true }),
  };
}

async function chooseReplies(host: Page, guest: Page) {
  const editor = await openSettings(host, 'en');
  const reader = await openSettings(guest, 'ru');
  await expect(editor.replies).toBeEnabled();
  await expect(editor.replies).toHaveValue('en');
  await expect(reader.replies).toBeDisabled();
  await expect(reader.replies).toHaveValue('en');
  await editor.replies.selectOption({ label: 'Español' });
  await expect(reader.replies).toHaveValue('es');
  await expect(reader.replies).toBeDisabled();
  await reader.close.click();
  await editor.close.click();
}

async function guess(page: Page, name: string) {
  await roundMapReady(page);
  const canvas = page.getByTestId('fake-guess-map').locator('canvas');
  await canvas.hover();
  await canvas.click({ position: { x: 140, y: 110 } });
  await page.getByRole('button', { name, exact: true }).click();
}

async function expectResults(page: Page, language: Language) {
  const english = language === 'en';
  const header = page.locator('.round-header');
  await expect(header.locator('.personal')).toContainText(
    english ? 'Your score' : 'Ваш результат',
    {
      timeout: 12_000,
    },
  );
  await expect(header.locator('.location')).toContainText(english ? 'Russia' : 'Россия');
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  await assertNoHorizontalOverflow(page);
  await capture(page, `language-results-${language}`);
}

test('English host and Russian guest play the same round with Spanish AI replies selected', async ({
  browser,
  page: host,
}) => {
  const server = await startIsolatedFakeServer({ seedBot: true, rounds: 1, shortRoundIntro: true });
  const guest = await browser.newPage({ locale: 'en-US' });
  try {
    await host.goto(server.hostUrl);
    await expectEntry(host, 'en');
    await join(host, 'Alice', 'en');
    await guest.goto(server.guestUrl);
    await expectEntry(guest, 'en');
    await expect(guest.getByLabel('Your name')).toBeVisible();
    await switchLanguage(guest, 'ru');
    await expect(guest.getByLabel('Ваше имя')).toBeVisible();
    await guest.reload();
    await expectEntry(guest, 'ru');
    await join(guest, 'Дима', 'ru');
    await chooseReplies(host, guest);
    await guest.getByRole('button', { name: 'Я готов', exact: true }).click();
    await expect(host.getByText('Ready: 1 of 1', { exact: true })).toBeVisible();
    await host.getByRole('button', { name: 'Start', exact: true }).click();
    await Promise.all([guess(host, 'Guess'), guess(guest, 'Угадать')]);
    await expectResults(host, 'en');
    await expectResults(guest, 'ru');
  } finally {
    await guest.close();
    await server.stop();
  }
});

test('English stays the default across direct sign-in and reload without translating a nickname', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer({ seedBot: true });
  try {
    await page.goto(server.hostUrl);
    await expectEntry(page, 'en');
    await join(page, 'Луна', 'en');
    const character = page.getByRole('button', { name: 'My character: Луна', exact: true });
    await expect(character).toBeVisible();
    await page.reload();
    await expect(character).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const settings = await openSettings(page, 'en');
    await expect(settings.replies).toHaveValue('en');
    await expect(settings.replies).toBeEnabled();
    await assertNoHorizontalOverflow(page);
    await capture(page, 'language-settings-en');
  } finally {
    await server.stop();
  }
});
