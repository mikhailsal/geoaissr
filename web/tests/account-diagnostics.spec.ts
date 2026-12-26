import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { StoredProfile } from '../../shared/storage-schemas';
import { enroll, startRooms } from './account-rooms-helpers';
import { capture } from './results-screens';

const password = 'synthetic-account-password';
const label = 'Согласен на отправку диагностики на сервер игры';
const consent = (page: Page) => page.getByTestId('diagnostics-consent');
const info = (page: Page) => page.getByRole('button', { name: 'О диагностике' });
const enter = (page: Page) => page.getByRole('button', { name: 'Войти', exact: true });
const create = (page: Page) => page.getByRole('button', { name: 'Создать аккаунт' });
const directory = (page: Page) => page.getByRole('heading', { name: 'Комнаты', exact: true });
const settings = (page: Page) => page.getByRole('button', { name: /^Аккаунт ·/ });

// Model an upgrade in the fixture's private data directory, before its server starts.
// Two existing credentials, pending unless explicitly acknowledged. No browser storage involved.
function seedAccounts(dataDir: string, accepted?: string) {
  const hash = execFileSync(
    'bun',
    [
      '-e',
      `console.log(Bun.password.hashSync(${JSON.stringify(password)},
    { algorithm: 'argon2id', memoryCost: 19456, timeCost: 2 }))`,
    ],
    { cwd: dataDir, env: { PATH: process.env.PATH }, encoding: 'utf8' },
  ).trim();
  const profiles = ['alice', 'boris'].map((login, i): StoredProfile => ({
    profileId: `synthetic-${login}`,
    profileToken: String(i + 1).repeat(32),
    nick: login,
    color: i === 0 ? 'p-2' : 'p-3',
    role: 'guest',
    diagnosticsAccepted: login === accepted ? true : undefined,
  }));
  const accounts = profiles.map(({ profileId, nick }) => ({
    profileId,
    login: nick,
    hash,
    canHost: false,
    isOwner: false,
  }));
  const registry = { accounts, invites: [], resets: [] };
  writeFileSync(
    join(dataDir, 'profiles.json'),
    JSON.stringify({ version: 2, profiles, registry }),
    { mode: 0o600 },
  );
}

function acceptedProfiles(dataDir: string) {
  const { profiles } = JSON.parse(readFileSync(join(dataDir, 'profiles.json'), 'utf8')) as {
    profiles: StoredProfile[];
  };
  return profiles.filter((p) => p.diagnosticsAccepted).map((p) => p.nick);
}

async function ownerAction(owner: Page, endpoint: string, data: Record<string, string> = {}) {
  const { origin } = new URL(owner.url());
  const response = await owner.request.post(`${origin}/api/${endpoint}`, {
    headers: { origin },
    data,
  });
  await expect(response).toBeOK();
  return response;
}

async function expectUnchecked(page: Page) {
  await expect(consent(page)).toBeVisible();
  await expect(consent(page)).toHaveAccessibleName(label);
  await expect(consent(page)).toHaveJSProperty('required', true);
  await expect(consent(page)).not.toBeChecked();
}

async function expectNoPrompt(page: Page) {
  await expect(consent(page)).toHaveCount(0);
  await expect(info(page)).toHaveCount(0);
  await expect(page.getByText(label)).toHaveCount(0);
}

async function fillRegistration(page: Page, login: string) {
  await page.getByLabel('Логин').fill(login);
  await page.getByLabel('Новый пароль').fill(password);
  await page.getByLabel('Имя в игре').fill(login);
}

async function signIn(page: Page, login: string, secret = password) {
  await page.getByLabel('Логин').fill(login);
  await page.getByLabel('Пароль', { exact: true }).fill(secret);
  await expectNoPrompt(page);
  await enter(page).click();
}

async function pending(page: Page, login: string) {
  await expectUnchecked(page);
  await expect(page.locator('main')).toContainText(login);
  await expect(page.locator('input[type=password]:visible')).toHaveCount(0);
  await expect(directory(page)).toHaveCount(0);
}

async function confirm(page: Page) {
  await consent(page).check();
  await enter(page).click();
}

function watchRequests(page: Page) {
  const calls: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/')) calls.push(path);
  });
  return (path: string) => calls.filter((call) => call.startsWith(`/api/${path}`));
}

async function disclosure(page: Page) {
  const tip = page.getByRole('tooltip');
  await info(page).hover();
  await expect(tip).toContainText('Данные связаны с вашим игровым именем.');
  await expect(tip).toContainText('Создание комнаты не даёт доступа к этим данным.');
  await page.mouse.move(0, 0);
  await expect(tip).toBeHidden();
  await consent(page).focus();
  await page.keyboard.press('Tab');
  await expect(info(page)).toBeFocused();
  await expect(tip).toBeVisible();
  await capture(page, '163-account-enrollment-disclosure');
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(tip).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  const summary = page.locator('summary').filter({ hasText: 'Подробнее' });
  await expect(summary).toBeFocused();
  await page.keyboard.press('Enter');
  const details = page.locator('details[open]').filter({ has: summary });
  await expect(details).toContainText('обязательна для игры');
  await expect(details).toContainText('ID игрока');
  await expect(details).toContainText('Внешние сервисы аналитики их не получают');
  await expect(details).toContainText('Google');
  await expect(details).toContainText('после успешного восстановления истории игр', {
    ignoreCase: true,
  });
  await expect(details).toContainText('14 дней');
  await expect(details).toContainText('дольше');
  await expect(details).not.toContainText(/хост/i);
  const text = await details.locator('p, li').allTextContents();
  await summary.press('Enter');
  await expectUnchecked(page);
  return text;
}

// Value: an owner must explicitly accept, even when submitting by keyboard. The disclosure
// is reachable without accepting and remains available, read-only, after registration.
test('first owner: keyboard disclosure, required acknowledgement and read-only settings', async ({
  page,
}) => {
  const app = await startRooms();
  try {
    const calls = watchRequests(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(app.url);
    await expect(page.getByRole('heading', { name: 'Первый владелец' })).toBeVisible();
    await fillRegistration(page, 'owner');
    await expectUnchecked(page);
    await page.getByLabel('Новый пароль').press('Enter');
    await expectUnchecked(page);
    await page.keyboard.press('Escape');
    const text = await disclosure(page);
    expect(calls('account/enroll')).toEqual([]);
    expect(calls('rooms')).toEqual([]);
    await consent(page).press('Space');
    await create(page).click();
    await expect(directory(page)).toBeVisible();
    expect(calls('account/enroll')).toHaveLength(1);
    await expectNoPrompt(page);
    await expect(page.getByText(/диагностик/i)).toHaveCount(0);
    await settings(page).click();
    const dialog = page.getByRole('dialog', { name: 'Аккаунт' });
    const summary = page.locator('summary').filter({ hasText: 'Диагностика' });
    await dialog.locator(summary).click();
    const details = dialog.locator('details[open]').filter({ has: summary });
    await expect(details.locator('p, li')).toHaveText(text);
    await expect(dialog.getByRole('checkbox', { name: /диагностик/i })).toHaveCount(0);
    await expect(dialog.getByRole('switch', { name: /диагностик/i })).toHaveCount(0);
    await expect(details.locator('input,button,[role=switch]')).toHaveCount(0);
    await expectNoPrompt(page);
    await dialog.getByRole('button', { name: 'Изменить профиль' }).click();
    await expect(dialog.getByLabel('Имя', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/диагностик/i)).toHaveCount(0);
  } finally {
    await app.stop();
  }
});

// Value: tapping for more information cannot spend a single-use invitation.
test('an invited player can tap the explanation and still needs to accept', async ({
  page: owner,
  browser,
}) => {
  const app = await startRooms();
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    await enroll(owner, app.url, 'owner');
    const invitation = await ownerAction(owner, 'account/invite');
    const { token } = (await invitation.json()) as { token: string };
    const calls = watchRequests(page);
    await page.goto(`${new URL(app.url).origin}/#invite=${token}`);
    await fillRegistration(page, 'guest');
    await expectUnchecked(page);
    await info(page).tap();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await page.getByLabel('Имя в игре').press('Enter');
    await expectUnchecked(page);
    expect(calls('account/enroll')).toEqual([]);
    await consent(page).tap();
    await create(page).tap();
    await expect(directory(page)).toBeVisible();
    await expectNoPrompt(page);
    expect(calls('account/enroll')).toHaveLength(1);
  } finally {
    await page.close();
    await app.stop();
  }
});

function watchRoom(page: Page) {
  const sockets: string[] = [];
  const reports: string[] = [];
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== '/ws') return;
    sockets.push(socket.url());
    socket.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const frame = JSON.parse(payload) as { type: string; report: { kind: string } };
      if (frame.type === 'telemetry') reports.push(frame.report.kind);
    });
  });
  return { sockets, reports };
}

function loggedReports(dataDir: string) {
  const dir = join(dataDir, 'logs');
  const entries: { name: string; kind: string }[] = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.jsonl')) continue;
    const lines = readFileSync(join(dir, file), 'utf8').split('\n');
    for (const line of lines.slice(0, -1)) {
      const record = JSON.parse(line) as {
        event: string;
        data: { name: string; report: { kind: string } };
      };
      if (record.event === 'client_telemetry')
        entries.push({ name: record.data.name, kind: record.data.report.kind });
    }
  }
  return entries;
}

// Value: a room link must survive credential verification and a failed save without
// opening a socket or starting diagnostics. Only the first save response is simulated.
test('verified login preserves a room link, retries acceptance and starts reporting once inside', async ({
  page: owner,
  browser,
}) => {
  const app = await startRooms(undefined, [], seedAccounts);
  const page = await browser.newPage();
  try {
    await enroll(owner, app.url, 'owner');
    const created = await ownerAction(owner, 'rooms/create', { name: 'Атлас' });
    const { roomId } = (await created.json()) as { roomId: string };
    const link = `${new URL(app.url).origin}/?room=${encodeURIComponent(roomId)}`;
    const calls = watchRequests(page);
    const { sockets, reports } = watchRoom(page);
    await page.addInitScript(() => {
      localStorage.setItem('geoaissr.telemetry', 'off');
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(link);
    await signIn(page, 'alice', 'wrong-password');
    await expect(page.getByRole('alert')).toBeVisible();
    await expectNoPrompt(page);
    await signIn(page, 'alice');
    await pending(page, 'alice');
    await capture(page, '163-account-pending');
    await consent(page).press('Enter');
    await expectUnchecked(page);
    expect(calls('account/diagnostics')).toEqual([]);
    await page.route(
      '**/api/account/diagnostics',
      (route) =>
        route.fulfill({ status: 503, json: { error: 'Не удалось сохранить подтверждение.' } }),
      { times: 1 },
    );
    await confirm(page);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(consent(page)).toBeEnabled();
    await expect(page).toHaveURL(link);
    await expect(directory(page)).toHaveCount(0);
    expect(calls('rooms')).toEqual([]);
    expect(sockets).toEqual([]);
    expect(reports).toEqual([]);
    expect(loggedReports(app.dataDir)).toEqual([]);
    expect(acceptedProfiles(app.dataDir)).not.toContain('alice');
    await confirm(page);
    await expect(page.getByRole('region', { name: 'Сцена лобби' })).toBeVisible();
    await expectNoPrompt(page);
    await expect(page).toHaveURL(link);
    await expect.poll(() => reports).toContain('setup');
    await expect
      .poll(() => loggedReports(app.dataDir))
      .toContainEqual({ name: 'alice', kind: 'setup' });
    expect(calls('account/login')).toHaveLength(2);
    expect(calls('account/diagnostics')).toHaveLength(2);
    expect(calls('rooms/join')).toHaveLength(1);
    expect(reports.filter((kind) => kind === 'setup')).toHaveLength(1);
  } finally {
    await page.close();
    await app.stop();
  }
});

// Value: resetting a password must not attest to a notice the player has not seen.
// An unacknowledged cookie still gates entry on restore, and the player can decline.
test('password reset leaves a pending profile pending on sign-in and reload', async ({
  page: owner,
  browser,
}) => {
  const app = await startRooms(undefined, [], seedAccounts);
  const page = await browser.newPage();
  try {
    await enroll(owner, app.url, 'owner');
    const reset = await ownerAction(owner, 'account/issue-reset', { profileId: 'synthetic-alice' });
    const { token } = (await reset.json()) as { token: string };
    const calls = watchRequests(page);
    await page.addInitScript(() => {
      localStorage.setItem('geoaissr.telemetry', 'on');
    });
    await page.goto(`${new URL(app.url).origin}/#reset=${token}`);
    await expect(page.getByRole('heading', { name: 'Сброс пароля' })).toBeVisible();
    await expectNoPrompt(page);
    await expect(page.getByText(/диагностик/i)).toHaveCount(0);
    const updated = 'new-synthetic-password';
    await page.getByLabel('Новый пароль').fill(updated);
    await page.getByRole('button', { name: 'Сохранить пароль' }).click();
    await signIn(page, 'alice', updated);
    await pending(page, 'alice');
    await page.reload();
    await pending(page, 'alice');
    await page.getByRole('button', { name: 'Выйти', exact: true }).click();
    await expect(page.getByLabel('Логин')).toBeVisible();
    expect(calls('rooms')).toEqual([]);
    expect(calls('account/diagnostics')).toEqual([]);
    expect(acceptedProfiles(app.dataDir)).not.toContain('alice');
  } finally {
    await page.close();
    await app.stop();
  }
});

// Value: the old form in one tab cannot confirm for the person who later signed in
// elsewhere in the same cookie jar. The refreshed form needs a new, deliberate choice.
test('a stale tab cannot acknowledge for either profile after a shared-browser switch', async ({
  page,
  context,
}) => {
  const app = await startRooms(undefined, [], seedAccounts);
  const other = await context.newPage();
  try {
    const root = new URL('/', app.url).href;
    await Promise.all([page.goto(root), other.goto(root)]);
    await expect(other.getByLabel('Логин')).toBeVisible();
    await signIn(page, 'alice');
    await pending(page, 'alice');
    await consent(page).check();
    await signIn(other, 'boris');
    await pending(other, 'boris');
    const stale = page.waitForResponse('**/api/account/diagnostics');
    await enter(page).click();
    expect((await stale).status()).toBe(409);
    await pending(page, 'boris');
    expect(acceptedProfiles(app.dataDir)).toEqual([]);
    await confirm(page);
    await expect(directory(page)).toBeVisible();
    await expect(settings(page)).toHaveAccessibleName(/boris/);
    expect(acceptedProfiles(app.dataDir)).toEqual(['boris']);
    await settings(page).click();
    await page.getByRole('button', { name: 'Выйти из аккаунта' }).click();
    await signIn(page, 'alice');
    await pending(page, 'alice');
  } finally {
    await other.close();
    await app.stop();
  }
});

// Value: neither a stale confirmation nor cancelling a pending login should spend
// that player's room invitation on a different, already acknowledged account.
for (const action of ['switch', 'logout', 'switch then logout', 'switch then reload'] as const) {
  test(`pending room link is discarded after ${action}, even on reload`, async ({
    page,
    context,
    browser,
  }) => {
    const app = await startRooms(undefined, [], (dataDir) => {
      seedAccounts(dataDir, 'boris');
    });
    const owner = await browser.newPage();
    const other = await context.newPage();
    try {
      await enroll(owner, app.url, 'owner');
      const created = await ownerAction(owner, 'rooms/create', { name: 'Атлас' });
      const { roomId } = (await created.json()) as { roomId: string };
      const root = new URL('/', app.url).href;
      const calls = watchRequests(page);
      const { sockets } = watchRoom(page);
      await other.goto(root);
      await expect(other.getByLabel('Логин')).toBeVisible();
      const link = `${root}?room=${encodeURIComponent(roomId)}`;
      await page.goto(link);
      await signIn(page, 'alice');
      await pending(page, 'alice');
      await consent(page).check();
      const before = acceptedProfiles(app.dataDir);
      expect(before).toContain('boris');
      expect(before).not.toContain('alice');
      if (action !== 'logout') {
        await signIn(other, 'boris');
        await expect(directory(other)).toBeVisible();
        if (action === 'switch') {
          const stale = page.waitForResponse('**/api/account/diagnostics');
          await enter(page).click();
          expect((await stale).status()).toBe(409);
        } else if (action === 'switch then reload') {
          await expect(page).toHaveURL(link);
          await page.reload();
          await expect(settings(page)).toHaveAccessibleName(/boris/);
          expect(calls('account/diagnostics')).toEqual([]);
          expect(calls('account/logout')).toEqual([]);
        } else {
          await page.getByRole('button', { name: 'Выйти', exact: true }).click();
          await expect(settings(page)).toHaveAccessibleName(/boris/);
          expect(calls('account/diagnostics')).toEqual([]);
        }
      } else {
        await page.getByRole('button', { name: 'Выйти', exact: true }).click();
        await expect(page.getByLabel('Логин')).toBeVisible();
        await expect(page).toHaveURL(root);
        await signIn(page, 'boris');
        expect(calls('account/diagnostics')).toEqual([]);
      }
      await expect(directory(page)).toBeVisible();
      await expect(settings(page)).toHaveAccessibleName(/boris/);
      await expect(page).toHaveURL(root);
      await page.reload();
      await expect(directory(page)).toBeVisible();
      expect(calls('rooms/join')).toEqual([]);
      expect(sockets).toEqual([]);
      expect(acceptedProfiles(app.dataDir)).toEqual(before);
      if (action === 'switch then reload') {
        // A fresh visit to the same invitation is Boris's own choice.
        await page.goto(link);
        await expect(page.getByRole('region', { name: 'Сцена лобби' })).toBeVisible();
        expect(calls('rooms/join')).toHaveLength(1);
      }
    } finally {
      await other.close();
      await owner.close();
      await app.stop();
    }
  });
}

test('a pending room link survives reload and acceptance by the same profile elsewhere', async ({
  page,
  browser,
}) => {
  const app = await startRooms(undefined, [], seedAccounts);
  const owner = await browser.newPage();
  const device = await browser.newPage();
  try {
    await enroll(owner, app.url, 'owner');
    const created = await ownerAction(owner, 'rooms/create', { name: 'Атлас' });
    const { roomId } = (await created.json()) as { roomId: string };
    const root = new URL('/', app.url).href;
    const link = `${root}?room=${encodeURIComponent(roomId)}`;
    const calls = watchRequests(page);
    await page.goto(link);
    await signIn(page, 'alice');
    await pending(page, 'alice');
    await page.reload();
    await pending(page, 'alice');
    await expect(page).toHaveURL(link);
    expect(calls('rooms')).toEqual([]);
    await device.goto(root);
    await signIn(device, 'alice');
    await pending(device, 'alice');
    await confirm(device);
    await expect(directory(device)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('region', { name: 'Сцена лобби' })).toBeVisible();
    await expect(page).toHaveURL(link);
    expect(calls('account/diagnostics')).toEqual([]);
    expect(calls('rooms/join')).toHaveLength(1);
  } finally {
    await device.close();
    await owner.close();
    await app.stop();
  }
});

// Exercise the real failed rename even when the browser never receives its response.
for (const delivery of ['received', 'lost'] as const) {
  test(`a pending logout stays retryable through a session storage failure (response ${delivery})`, async ({
    page,
  }) => {
    const app = await startRooms(undefined, [], seedAccounts);
    try {
      const root = new URL('/', app.url).href;
      const link = `${root}?room=original`;
      const calls = watchRequests(page);
      await page.goto(link);
      await signIn(page, 'alice');
      await pending(page, 'alice');
      const exit = page.getByRole('button', { name: 'Выйти', exact: true });
      const file = join(app.dataDir, 'account-sessions.json');
      renameSync(file, file + '.saved');
      mkdirSync(file);
      try {
        if (delivery === 'lost') {
          let status = 0;
          // Not `times: 1`: it turns interception off as the next request leaves, and Playwright
          // can then miss that request and its response.
          await page.route('**/api/account/logout', async (route) => {
            if (status) {
              await route.continue();
              return;
            }
            const response = await route.fetch();
            status = response.status();
            await route.abort('failed');
          });
          const recovery = page.waitForResponse(
            (response) => response.url().endsWith('/api/account/me') && response.status() === 503,
          );
          await exit.click();
          await recovery;
          expect(status).toBe(503);
        } else {
          const rejected = page.waitForResponse('**/api/account/logout');
          await exit.click();
          expect((await rejected).status()).toBe(503);
        }
        const alert = page.getByRole('alert');
        await expect(alert).toContainText('Не удалось сохранить изменения');
        await pending(page, 'alice');
        const unreadable = page.waitForResponse('**/api/account/me');
        await exit.click();
        expect((await unreadable).status()).toBe(503);
        await expect(exit).toBeEnabled();
        await expect(alert).toContainText('Не удалось сохранить изменения');
        await pending(page, 'alice');
        await expect(page).toHaveURL(link);
      } finally {
        rmdirSync(file);
        renameSync(file + '.saved', file);
      }
      const revoked = page.waitForResponse('**/api/account/logout');
      await exit.click();
      expect((await revoked).status()).toBe(200);
      await expect(page.getByLabel('Логин')).toBeVisible();
      await expect(page).toHaveURL(root);
      await page.reload();
      await expect(page.getByLabel('Логин')).toBeVisible();
      expect(calls('account/logout')).toHaveLength(2);
      expect(calls('account/diagnostics')).toEqual([]);
      expect(calls('rooms')).toEqual([]);
      expect(acceptedProfiles(app.dataDir)).toEqual([]);
    } finally {
      await app.stop();
    }
  });
}

// A previous 503 must not mask a genuine revocation in another tab.
test('pending logout recognizes a signed-out session after a rejected attempt', async ({
  page,
  context,
}) => {
  const app = await startRooms(undefined, [], seedAccounts);
  const other = await context.newPage();
  try {
    const root = new URL('/', app.url).href;
    await page.goto(`${root}?room=original`);
    await signIn(page, 'alice');
    await pending(page, 'alice');
    const exit = page.getByRole('button', { name: 'Выйти', exact: true });
    await page.route(
      '**/api/account/logout',
      (route) => route.fulfill({ status: 503, json: { error: 'Не удалось завершить сеанс.' } }),
      { times: 1 },
    );
    await exit.click();
    await expect(page.getByRole('alert')).toHaveText('Не удалось завершить сеанс.');
    await other.goto(root);
    await pending(other, 'alice');
    await other.getByRole('button', { name: 'Выйти', exact: true }).click();
    await expect(other.getByLabel('Логин')).toBeVisible();
    const revoked = page.waitForResponse('**/api/account/me');
    await exit.click();
    expect((await revoked).status()).toBe(401);
    await expect(page.getByLabel('Логин')).toBeVisible();
    await expect(page).toHaveURL(root);
    expect(acceptedProfiles(app.dataDir)).toEqual([]);
  } finally {
    await other.close();
    await app.stop();
  }
});

// Acceptance is profile-wide; cancelling a pending sign-in must still revoke
// exactly the session that originally displayed the form.
test('pending logout after acceptance on another device revokes only the original session', async ({
  page,
  browser,
}) => {
  const app = await startRooms(undefined, [], seedAccounts);
  const device = await browser.newPage();
  try {
    const root = new URL('/', app.url).href;
    const calls = watchRequests(page);
    await page.goto(`${root}?room=original`);
    await signIn(page, 'alice');
    await pending(page, 'alice');
    await device.goto(root);
    await signIn(device, 'alice');
    await pending(device, 'alice');
    await confirm(device);
    await expect(directory(device)).toBeVisible();
    const exit = page.getByRole('button', { name: 'Выйти', exact: true });
    await page.route(
      '**/api/account/logout',
      (route) => route.fulfill({ status: 503, json: { error: 'Не удалось завершить сеанс.' } }),
      { times: 1 },
    );
    await exit.click();
    await expect(page.getByRole('alert')).toHaveText('Не удалось завершить сеанс.');
    await pending(page, 'alice');
    await exit.click();
    await expect(page.getByLabel('Логин')).toBeVisible();
    await expect(page).toHaveURL(root);
    await page.reload();
    await expect(page.getByLabel('Логин')).toBeVisible();
    expect(calls('account/logout')).toHaveLength(2);
    expect(calls('account/diagnostics')).toEqual([]);
    expect(calls('rooms/join')).toEqual([]);
    await device.reload();
    await expect(settings(device)).toHaveAccessibleName(/alice/);
    expect(acceptedProfiles(app.dataDir)).toEqual(['alice']);
  } finally {
    await device.close();
    await app.stop();
  }
});

// A profile ID alone cannot distinguish this from acceptance on another device.
test('stale logout preserves a newer accepted login to the same profile', async ({
  page,
  context,
}) => {
  const app = await startRooms(undefined, [], seedAccounts);
  const other = await context.newPage();
  try {
    const root = new URL('/', app.url).href;
    const calls = watchRequests(page);
    await other.goto(root);
    await expect(other.getByLabel('Логин')).toBeVisible();
    await page.goto(`${root}?room=original`);
    await signIn(page, 'alice');
    await pending(page, 'alice');
    await signIn(other, 'alice');
    await pending(other, 'alice');
    await confirm(other);
    await expect(directory(other)).toBeVisible();
    const stale = page.waitForResponse('**/api/account/logout');
    await page.getByRole('button', { name: 'Выйти', exact: true }).click();
    expect((await stale).status()).toBe(409);
    await expect(directory(page)).toBeVisible();
    await expect(settings(page)).toHaveAccessibleName(/alice/);
    await expect(page).toHaveURL(root);
    await page.reload();
    await expect(settings(page)).toHaveAccessibleName(/alice/);
    expect(calls('account/diagnostics')).toEqual([]);
    expect(calls('rooms/join')).toEqual([]);
  } finally {
    await other.close();
    await app.stop();
  }
});

// Value: acknowledging on a restored session persists for this profile, not a device.
test('accepted profiles skip the checkbox on reload, later login and another device', async ({
  page,
  browser,
}) => {
  const app = await startRooms(undefined, [], seedAccounts);
  const device = await browser.newPage();
  try {
    const root = new URL('/', app.url).href;
    await page.goto(root);
    await signIn(page, 'alice');
    await pending(page, 'alice');
    await page.reload();
    await pending(page, 'alice');
    await confirm(page);
    await expect(directory(page)).toBeVisible();
    expect(acceptedProfiles(app.dataDir)).toEqual(['alice']);
    await page.reload();
    await expect(directory(page)).toBeVisible();
    await expectNoPrompt(page);
    await settings(page).click();
    await page.getByRole('button', { name: 'Выйти из аккаунта' }).click();
    await expect(page.getByLabel('Логин')).toBeVisible();
    await app.restart();
    await device.goto(root);
    await device.evaluate(() => {
      localStorage.setItem('geoaissr.telemetry', 'off');
    });
    for (const client of [page, device]) {
      const calls = watchRequests(client);
      await signIn(client, 'alice');
      await expect(directory(client)).toBeVisible();
      await expectNoPrompt(client);
      expect(calls('account/diagnostics')).toEqual([]);
    }
  } finally {
    await device.close();
    await app.stop();
  }
});

// Value: an invalid code must not reveal acceptance. A verified profile carries its
// existing acknowledgement from standalone play into its new account.
test('claiming an acknowledged profile by code does not ask again', async ({ page }) => {
  const legacy: StoredProfile = {
    profileId: 'legacy-guest',
    profileToken: 'abcd'.repeat(8),
    nick: 'Лена',
    role: 'guest',
    color: 'p-4',
    diagnosticsAccepted: true,
  };
  const app = await startRooms(legacy);
  try {
    await page.goto(new URL('/', app.url).href);
    await page.getByRole('button', { name: 'У меня есть код профиля' }).click();
    await page.getByLabel('Логин').fill('lena');
    await page.getByLabel('Новый пароль').fill(password);
    const code = page.getByLabel('Код профиля');
    await code.fill('1234'.repeat(8));
    await create(page).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expectNoPrompt(page);
    await code.fill(legacy.profileToken);
    await create(page).click();
    await expect(directory(page)).toBeVisible();
    await expect(settings(page)).toHaveAccessibleName(/Лена/);
    await expectNoPrompt(page);
  } finally {
    await app.stop();
  }
});
