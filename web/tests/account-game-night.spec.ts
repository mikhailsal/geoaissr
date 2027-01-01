import { expect, request, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import manifest from '../../package.json' with { type: 'json' };
import { MAX_HUMANS, type ClientViewState, type ServerMessage } from '../../shared/protocol';
import {
  encodeStatisticsViewer,
  statisticsViewerHeader,
  type StatisticsOverview,
} from '../../shared/statistics';
import type { Directory } from '../src/accounts/api';
import { historicalWin } from '../../test/fixtures/returning-profile';
import { enroll, startRooms, submitLegacyClaim } from './account-rooms-helpers';
import { openRoundMenu, roundMapReady } from './helpers';
import { closeLobbyDialog, openLobbyDialog, readyInLobby } from './lobby-navigation';
import { showFinal } from './results-fixture';

const legacy = {
  profileId: 'game-night-returner',
  profileToken: '123456789abcdef0123456789abcdef0',
  nick: 'Север',
  color: 'p-3',
  role: 'guest',
} as const;
const password = 'synthetic-night-password';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function claim(page: Page, origin: string) {
  await page.goto(origin);
  await button(page, 'У меня есть код профиля').click();
  await page.getByLabel('Логин').fill('returner');
  await page.getByLabel('Новый пароль').fill(password);
  await page.getByLabel('Код профиля', { exact: true }).fill(legacy.profileToken);
  await submitLegacyClaim(page);
  await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
  const me = await page.request.get(`${origin}/api/account/me`);
  expect(await me.json()).toMatchObject({
    account: { profileId: legacy.profileId, canHost: false },
  });
}

async function invite(owner: Page, actor: Page, login: string) {
  const issued = owner.waitForResponse((r) => r.url().endsWith('/api/account/invite'));
  await button(owner, 'Пригласить игрока').click();
  const { token } = (await (await issued).json()) as { token: string };
  const link = owner.getByLabel('Одноразовая ссылка');
  await expect(link).toHaveValue(
    `${new URL(owner.url()).origin}/#invite=${encodeURIComponent(token)}`,
  );
  await enroll(actor, await link.inputValue(), login);
  await owner.keyboard.press('Escape');
}

async function grant(owner: Page, login: string) {
  const card = owner.getByRole('article').filter({ hasText: login });
  await card.getByRole('button', { name: 'Дать права хоста' }).click();
  await expect(card.getByRole('button', { name: 'Отозвать права хоста' })).toBeVisible();
}

async function lobby(host: Page, guest: Page, name: string) {
  await host.reload();
  await host.getByLabel('Название комнаты').fill(name);
  await button(host, 'Создать комнату').click();
  const settings = await openLobbyDialog(host, 'Настройки партии');
  const rounds = settings.getByLabel('Раунды', { exact: true });
  await rounds.fill('1');
  await rounds.press('Tab');
  await closeLobbyDialog(settings);
  await guest.goto(host.url());
  await readyInLobby(host, guest);
}

// Observe only published game snapshots; discard the old connection on navigation.
function observe(page: Page) {
  let latest: ClientViewState | undefined;
  let generation = 0;
  let panoLoads = 0;
  page.on('websocket', (socket) => {
    const mine = ++generation;
    latest = undefined;
    socket.on('framesent', ({ payload }) => {
      const msg = JSON.parse(payload.toString()) as { type: string };
      if (msg.type === 'pano_loaded') panoLoads++;
    });
    socket.on('framereceived', ({ payload }) => {
      const msg = JSON.parse(payload.toString()) as ServerMessage;
      if (mine === generation && msg.type === 'state') latest = msg.view;
    });
  });
  return { view: () => latest, generation: () => generation, panoLoads: () => panoLoads };
}

async function visitDirectory(page: Page, game: ReturnType<typeof observe>) {
  const canvas = page.locator('.fake-pano-canvas');
  await expect(canvas).toBeVisible();
  const original = await canvas.evaluateHandle((node) => node);
  const generation = game.generation();
  await expect.poll(game.panoLoads).toBe(1);
  // A stale lobby snapshot must not offer a reload while the panorama is retained.
  const endpoint = new URL('/api/rooms', page.url()).href;
  await page.route(endpoint, async (route) => {
    const response = await route.fetch();
    const data = (await response.json()) as Directory;
    for (const room of data.rooms) room.phase = 'LOBBY';
    await route.fulfill({ response, json: data });
  });
  const snapshot = page.waitForResponse(endpoint);
  // The account shortcut must also return to the same billable panorama.
  await openRoundMenu(page);
  await page.getByRole('link', { name: 'К комнатам' }).click();
  const rooms = page.getByRole('dialog', { name: 'Комнаты' });
  await snapshot;
  await rooms.getByRole('button', { name: /^Аккаунт ·/ }).click();
  await expect(rooms.getByRole('link', { name: 'К комнате', exact: true })).toBeVisible();
  await expect(rooms.getByRole('combobox', { name: 'Язык интерфейса' })).toHaveCount(0);
  await page.unroute(endpoint);
  await rooms.getByRole('link', { name: 'К комнате', exact: true }).click();
  await expect(rooms).toBeHidden();
  expect(await canvas.evaluate((node, first) => node === first, original)).toBe(true);
  expect(game.panoLoads()).toBe(1);
  for (let i = 0; i < 2; i++) {
    await openRoundMenu(page);
    await page.getByRole('link', { name: 'К комнатам' }).click();
    const directory = page.getByRole('dialog', { name: 'Комнаты' });
    await directory.getByRole('link', { name: 'Вернуться в комнату' }).click();
    await expect(directory).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Навигация комнаты' })).toBeHidden();
    expect(await canvas.evaluate((node, first) => node === first, original)).toBe(true);
    expect(game.generation()).toBe(generation);
    expect(game.panoLoads()).toBe(1);
  }
  await original.dispose();
}
function seat(view?: ClientViewState) {
  expect(view?.phase).toBe('ROUND_ACTIVE');
  expect(view?.viewerIsSpectator).toBe(false);
  expect(view?.players).toHaveLength(2);
  expect(view?.active?.endsAt).toBeGreaterThan(0);
  expect(view?.players.map((p) => p.id)).toContain(view?.viewerId);
  return {
    id: view?.viewerId,
    roster: view?.players.map((p) => p.id).sort(),
    end: view?.active?.endsAt,
    match: view?.matchId,
  };
}
async function guess(page: Page) {
  await page
    .getByTestId('fake-guess-map')
    .locator('canvas')
    .click({ position: { x: 65, y: 80 } });
  await button(page, 'Угадать').click();
}
async function finish(host: Page, guest: Page) {
  await Promise.all([guess(host), guess(guest)]);
  await expect(button(guest, 'Готов')).toBeVisible();
  await button(guest, 'Комната').click();
  await expect(guest.getByRole('button', { name: 'Покинуть комнату' })).toBeVisible();
  await guest.keyboard.press('Escape');
  await showFinal(host, guest);
  await expect(host.locator('.rounds-matrix')).toBeVisible();
  await button(host, 'Комната').click();
  const rooms = host.getByRole('link', { name: 'К комнатам' });
  await expect(rooms).toBeVisible();
  await rooms.click();
  await expect(host.getByRole('link', { name: 'Вернуться в комнату' })).toBeVisible();
}

// An external close can replace the guest's page before any local Leave handler runs.
test('a guest keeps the new room draft when the host closes the live room', async ({
  page: host,
  browser,
}) => {
  const app = await startRooms();
  const guest = await ruPage(browser);
  try {
    await enroll(host, app.url, 'organizer');
    await invite(host, guest, 'next-host');
    await host.getByRole('button', { name: /^Аккаунт ·/ }).click();
    await host.getByText('Управление игроками', { exact: true }).click();
    await grant(host, 'next-host');
    await host.keyboard.press('Escape');
    await lobby(host, guest, 'Север');
    await publicHealth(host, new URL(app.url).origin, 1, 0, 2);
    await button(host, 'Начать').click();
    await roundMapReady(guest);
    await openRoundMenu(guest);
    await guest.getByRole('link', { name: 'К комнатам' }).click();
    await button(guest, 'Новая комната').click();
    const name = guest.getByLabel('Название комнаты');
    await name.fill('Следующий маршрут');
    // Start a poll before navigation and deliver its response while the new page loads.
    await guest.bringToFront();
    const home = new URL('/', guest.url()).href;
    const navigating = guest.waitForRequest(home);
    const rooms = new URL('/api/rooms', home).href;
    // Keep interception enabled until both overlapping requests have finished.
    await guest.route(rooms, async (route) => {
      await navigating;
      await route.continue();
    });
    const polling = guest.waitForRequest(rooms);
    // Exclude late responses from the refresh that opened the directory.
    const response = guest.waitForResponse(async (r) => r.request() === (await polling));
    await guest.route(home, async (route) => {
      await response;
      await route.continue();
    });
    await guest.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await polling;
    await openRoundMenu(host);
    host.once('dialog', (dialog) => {
      void dialog.accept();
    });
    await button(host, 'Закрыть комнату').click();
    await expect(guest).toHaveURL(home);
    await expect(button(guest, 'Создать комнату')).toBeVisible();
    await expect(name).toHaveValue('Следующий маршрут');
    await publicHealth(host, new URL(app.url).origin, 0, 0, 0);
    await guest.unroute(rooms);
    await guest.unroute(home);
    await guest.reload();
    await expect(name).toHaveValue('Комната · next-host');
  } finally {
    await guest.close();
    await app.stop();
  }
});

async function publicHealth(
  page: Page,
  origin: string,
  rooms: number,
  activeMatches: number,
  playersOnline: number,
) {
  const read = async (): Promise<unknown> => {
    const response = await page.request.get(`${origin}/healthz`);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-store');
    return response.json();
  };
  await expect.poll(read).toEqual({
    ok: true,
    version: manifest.version,
    rooms,
    activeMatches,
    playersOnline,
  });
}

// Value: protects=delegated hosts can play independently after owner logout and a live reload;
// fails_when=a seat, deadline, or parallel match is lost; why_new=lobby rejoin cannot prove live continuity;
// seam=isolated fake rooms and a synthetic v1 profile; no_claim=human rehearsal, native password managers or production.
test('two invited groups finish independent matches after the returning host reconnects', async ({
  page: owner,
  browser,
}) => {
  const earlier = historicalWin(legacy);
  const app = await startRooms(legacy, [earlier]);
  const origin = new URL(app.url).origin;
  const [host, second, newcomer, peer] = await Promise.all([
    ruPage(browser),
    ruPage(browser),
    ruPage(browser),
    ruPage(browser),
  ]);
  try {
    expect((await newcomer.request.get(`${origin}/api/rooms`)).status()).toBe(401);
    await publicHealth(newcomer, origin, 0, 0, 0);
    await enroll(owner, app.url, 'owner');
    await claim(host, origin);
    await invite(owner, second, 'second');
    await invite(owner, newcomer, 'newcomer');
    await invite(owner, peer, 'peer');
    await owner.getByRole('button', { name: /^Аккаунт ·/ }).click();
    await owner.getByText('Управление игроками', { exact: true }).click();
    await grant(owner, 'returner');
    await grant(owner, 'second');
    await button(owner, 'Выйти из аккаунта').click();
    await expect(owner.getByRole('heading', { name: 'Вход в GeoAIssr' })).toBeVisible();
    const main = observe(host),
      other = observe(second);
    await Promise.all([lobby(host, newcomer, 'Север'), lobby(second, peer, 'Запад')]);
    await publicHealth(owner, origin, 2, 0, 4);
    await Promise.all([button(host, 'Начать').click(), button(second, 'Начать').click()]);
    await Promise.all([roundMapReady(host), roundMapReady(second)]);
    const before = seat(main.view()),
      parallel = seat(other.view());
    expect(before.match).not.toBe(parallel.match);
    await visitDirectory(host, main);
    const generation = main.generation();
    await host.reload();
    await roundMapReady(host);
    expect(main.generation()).toBeGreaterThan(generation);
    expect(seat(main.view())).toEqual(before);
    await publicHealth(owner, origin, 2, 2, 4);
    await finish(host, newcomer);
    expect(seat(other.view())).toEqual(parallel);
    // Each host returns to the directory after the final, leaving the guest connected.
    await publicHealth(owner, origin, 2, 1, 3);
    await finish(second, peer);
    await publicHealth(owner, origin, 2, 0, 2);
    const stats = await host.request.get(`${origin}/api/statistics?player=self&offset=0`, {
      headers: { [statisticsViewerHeader]: encodeStatisticsViewer(legacy.profileId) },
    });
    await expect(stats).toBeOK();
    const history = (await stats.json()) as StatisticsOverview;
    expect(history.selectedPlayer).toMatchObject({ id: 'self', name: legacy.nick, games: 2 });
    expect(history.matches).toHaveLength(2);
    expect(history.matches[1]).toMatchObject({
      endedAt: earlier.endedAt,
      rank: 1,
      score: 321,
      participants: [{ id: 'historical-seat' }],
    });
    const result = history.matches[0];
    expect(result?.playedRounds).toBe(1);
    expect(
      result?.participants
        .filter((p) => !p.isAi)
        .map((p) => p.id)
        .sort(),
    ).toEqual(before.roster);
    expect(result?.participants.find((p) => p.id === before.id)?.name).toBe(legacy.nick);
  } finally {
    await Promise.all([host, second, newcomer, peer].map((p) => p.close()));
    await app.stop();
  }
});

// Value: protects=the last room seat and the directory's full-room message;
// fails_when=one more invitee can reserve a seat; why_new=lobby occupancy tests use only two seats;
// seam=separate authenticated API cookie jars; no_claim=eight simultaneous rendering browsers.
test('a full room refuses one more authenticated invitee', async ({ page: owner, browser }) => {
  const app = await startRooms();
  const origin = new URL(app.url).origin;
  const extra = await ruPage(browser);
  try {
    await enroll(owner, app.url, 'owner');
    await invite(owner, extra, 'extra');
    const headers = { origin };
    const created = await owner.request.post(`${origin}/api/rooms/create`, {
      headers,
      data: { name: 'Полный зал' },
    });
    await expect(created).toBeOK();
    const { roomId } = (await created.json()) as { roomId: string };
    for (let i = 1; i < MAX_HUMANS; i++) {
      const actor = await request.newContext({ baseURL: origin, extraHTTPHeaders: headers });
      try {
        const invitation = await owner.request.post(`${origin}/api/account/invite`, {
          headers,
          data: {},
        });
        await expect(invitation).toBeOK();
        const { token } = (await invitation.json()) as { token: string };
        const login = `seat-${i}`;
        await expect(
          await actor.post('/api/account/enroll', {
            data: { invite: token, login, nick: login, password, diagnosticsAccepted: true },
          }),
        ).toBeOK();
        await expect(await actor.post('/api/rooms/join', { data: { roomId } })).toBeOK();
      } finally {
        await actor.dispose();
      }
    }
    await extra.reload();
    const room = extra.getByRole('article').filter({ hasText: 'Полный зал' });
    await expect(room).toContainText(`Игроки: ${MAX_HUMANS}/${MAX_HUMANS}`);
    await publicHealth(extra, origin, 1, 0, 0);
    await expect(room).toContainText('Нет свободных мест');
    await expect(room.getByRole('link', { name: 'Войти в комнату' })).toHaveCount(0);
    await extra.getByRole('button', { name: 'Есть места' }).click();
    await expect(extra.getByText('Нет комнат со свободными местами')).toBeVisible();
    await extra.getByRole('button', { name: 'Показать все' }).click();
    await expect(room).toBeVisible();
    const denied = await extra.request.post(`${origin}/api/rooms/join`, {
      headers,
      data: { roomId },
    });
    expect(denied.status()).toBe(409);
    expect(await denied.json()).toEqual({ error: 'The room is full.' });
  } finally {
    await extra.close();
    await app.stop();
  }
});
