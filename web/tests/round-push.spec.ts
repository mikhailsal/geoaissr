import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Page, type WebSocketRoute } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import type { ClientMessage, ServerMessage } from '../../shared/protocol';
import { matchRecordSchema } from '../../shared/storage-schemas';
import { showFinal } from './results-fixture';
import { observeAudio, trace } from './audio-observer';
import { closeRoundMenu, openRoundMenu, roundMapReady, startIsolatedFakeServer } from './helpers';
import {
  readyAfterRound,
  readyInLobby,
  closeLobbyDialog,
  openLobbyDialog,
} from './lobby-navigation';

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

function watchHostClock(page: Page) {
  const clock = { id: '', start: 0, confirmation: 0 };
  page.on('websocket', (ws) => {
    ws.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString()) as ServerMessage;
      if (message.type !== 'state' || !message.view.active) return;
      const { active, viewerId } = message.view;
      clock.id = viewerId;
      // Recover the two server timestamps independently from the original and pushed deadlines.
      if (!clock.start) clock.start = active.endsAt - 120_000;
      if (active.myConfirmed) clock.confirmation = active.endsAt - 11_000;
    });
  });
  return clock;
}

// Value: protects=visible fake openings and pre-answer clock status in the live archive;
// fails_when=a push cuts its own answer, timeout fabricates a time or loading counts as play;
// no_claim=fake interactive geometry only, not Google imagery.
async function expectPushArchive(dataDir: string, clock: ReturnType<typeof watchHostClock>) {
  const file = path.join(dataDir, 'matches.jsonl');
  await expect
    .poll(() => {
      try {
        return readFileSync(file, 'utf8').endsWith('\n');
      } catch {
        return false;
      }
    })
    .toBe(true);
  const record = matchRecordSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  const opening = record.rounds[0]?.privateOpening;
  expect(opening).toMatchObject({
    heading: 90,
    pitch: 0,
    horizontalFov: 90,
    camera: { mode: 'moving' },
    roundDurationSec: 120,
  });
  expect(opening?.attempts).toHaveLength(2);
  expect(clock.start).toBeGreaterThan(0);
  expect(clock.confirmation).toBeGreaterThanOrEqual(clock.start);
  const host = opening?.attempts.find((a) => a.id === clock.id);
  const guest = opening?.attempts.find((a) => a.id !== clock.id);
  expect(host).toMatchObject({
    outcome: 'confirmed',
    elapsedMs: clock.confirmation - clock.start,
    clockShortened: false,
  });
  expect(host?.exposedAtMs).toBeGreaterThanOrEqual(clock.start);
  expect(guest).toMatchObject({ outcome: 'no_pin', clockShortened: true, atTimeout: true });
  expect(guest).not.toHaveProperty('elapsedMs');
}

test('a confirmed human push uses the configured cap on both clocks, cues the other player, and expires on the server', async ({
  page: host,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 1, roundDurationSec: 120 });
  const guest = await ruPage(browser);
  try {
    const clock = watchHostClock(host);
    await observeAudio(guest);
    await Promise.all([join(host, server.hostUrl, 'Оля'), join(guest, server.guestUrl, 'Дима')]);
    const hostSettings = await openLobbyDialog(host, 'Настройки партии');
    const guestSettings = await openLobbyDialog(guest, 'Настройки партии');
    await hostSettings.getByText('Дополнительные правила', { exact: true }).click();
    await guestSettings.getByText('Дополнительные правила', { exact: true }).click();
    const push = { name: 'Пуш: сократить время после ответа' };
    const bots = { name: 'Разрешить ИИ пушить' };
    await expect(hostSettings.getByRole('checkbox', push)).not.toBeChecked();
    await hostSettings.getByRole('checkbox', push).check();
    await expect(guestSettings.getByRole('checkbox', push)).toBeChecked();
    await expect(guestSettings.getByRole('checkbox', push)).toBeDisabled();
    const pushSeconds = { name: 'Оставить после пуша (с)' };
    await expect(hostSettings.getByRole('spinbutton', pushSeconds)).toHaveValue('15');
    await hostSettings.getByRole('spinbutton', pushSeconds).fill('11');
    await hostSettings.getByRole('spinbutton', pushSeconds).press('Tab');
    await expect(guestSettings.getByRole('spinbutton', pushSeconds)).toHaveValue('11');
    await expect(guestSettings.getByRole('spinbutton', pushSeconds)).toBeDisabled();
    await expect(hostSettings.getByRole('checkbox', bots)).toBeChecked();
    await hostSettings.getByRole('checkbox', bots).uncheck();
    await expect(guestSettings.getByRole('checkbox', bots)).not.toBeChecked();
    await Promise.all([closeLobbyDialog(hostSettings), closeLobbyDialog(guestSettings)]);

    await readyInLobby(host, guest);
    await host.getByRole('button', { name: 'Начать', exact: true }).click();
    const map = host.getByTestId('fake-guess-map').locator('canvas');
    await expect(map).toBeVisible({ timeout: 12_000 });
    await map.click({ position: { x: 140, y: 110 } });
    const guestClock = guest.locator('.timer-pill .digits');
    await expect(guestClock).toHaveText(/^[12]:/);
    await host.getByRole('button', { name: 'Угадать', exact: true }).click();
    for (const player of [host, guest]) {
      await expect(player.locator('.timer-pill .digits')).toHaveText(/^0:(?:1[01]|0[1-9])$/);
    }
    await expect
      .poll(
        async () =>
          (await trace(guest)).starts.filter((s) => s.url.includes('effect-timer-countdown'))
            .length,
      )
      .toBe(1);
    await expect(guest.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 20_000 });
    await expect(host.getByText(/Правильный ответ:/)).toBeVisible();
    await showFinal(host, guest);
    await expectPushArchive(server.dataDir, clock);
  } finally {
    await guest.close();
    await server.stop();
  }
});

/** Turns the push rule on in the lobby: a confirmed answer leaves the others `seconds`. */
async function enablePush(host: Page, seconds: number): Promise<void> {
  const settings = await openLobbyDialog(host, 'Настройки партии');
  await settings.getByText('Дополнительные правила', { exact: true }).click();
  await settings.getByRole('checkbox', { name: 'Пуш: сократить время после ответа' }).check();
  const pushSeconds = settings.getByRole('spinbutton', { name: 'Оставить после пуша (с)' });
  await pushSeconds.fill(String(seconds));
  await pushSeconds.press('Tab');
  await closeLobbyDialog(settings);
}

async function delayRoundClose(page: Page) {
  let closing: (() => void) | undefined;
  let server: WebSocketRoute | undefined;
  let results: Extract<ServerMessage, { type: 'state' }>['view']['results'];
  const latePins: Extract<ClientMessage, { type: 'set_pin' }>[] = [];
  const pendingMessages: string[] = [];
  let pinsSent = false;
  await page.routeWebSocket('**/*', (socket) => {
    const upstream = socket.connectToServer();
    server = upstream;
    upstream.onMessage((message) => {
      if (typeof message === 'string') {
        const data = JSON.parse(message) as ServerMessage;
        if (data.type === 'round_closing') {
          closing = () => {
            socket.send(message);
          };
          return;
        }
        if (data.type === 'state' && data.view.results) results = data.view.results;
      }
      socket.send(message);
    });
    socket.onMessage((message) => {
      if (typeof message === 'string' && closing) {
        const data = JSON.parse(message) as ClientMessage;
        if (data.type === 'set_pin') latePins.push(data);
        if (data.type === 'round_pins_sent') pinsSent = true;
        if (data.type === 'set_pin' || data.type === 'round_pins_sent') {
          pendingMessages.push(message);
          return;
        }
      }
      upstream.send(message);
    });
  });
  return {
    latePins,
    closeStarted: () => closing !== undefined,
    showClosing: () => closing?.(),
    pinsSent: () => pinsSent,
    deliverPins: () => {
      for (const message of pendingMessages) server?.send(message);
    },
    getResults: () => results,
  };
}

// Value: protects=the last click at zero counts even while the close request and pins cross
// the network; fails_when=zero locks the map or results beat the last pin to the server;
// why_new=push tests score at expiry without moving the pin after zero; seam=WebSocket delivery.
test('the final pin stays editable until the round screen changes and is scored', async ({
  page: host,
  browser,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 1 });
  const guest = await ruPage(browser);
  try {
    const wire = await delayRoundClose(guest);
    await Promise.all([join(host, app.hostUrl, 'Оля'), join(guest, app.guestUrl, 'Дима')]);
    await enablePush(host, 3);

    await readyInLobby(host, guest);
    await host.getByRole('button', { name: 'Начать', exact: true }).click();
    const hostMap = host.getByTestId('fake-guess-map').locator('canvas');
    const guestMap = guest.getByTestId('fake-guess-map').locator('canvas');
    await expect(guestMap).toBeVisible({ timeout: 12_000 });
    await guestMap.click({ position: { x: 100, y: 90 } });
    await hostMap.click({ position: { x: 140, y: 110 } });
    await host.getByRole('button', { name: 'Угадать', exact: true }).click();

    await expect(guest.locator('.timer-pill .digits')).toHaveText('0:00');
    await expect(guest.getByTestId('fake-guess-map').locator('.center-crosshair')).toBeVisible();
    await expect.poll(wire.closeStarted, { intervals: [20, 50, 100] }).toBe(true);
    const box = await guestMap.boundingBox();
    if (!box) throw new Error('The guess map disappeared before the screen changed');
    await guest.mouse.click(box.x + 110, box.y + 100);
    await guest.mouse.click(box.x + 170, box.y + 120);
    await expect.poll(() => wire.latePins.length).toBe(2);
    const latest = wire.latePins.at(-1);

    wire.showClosing();
    await expect(guest.getByText('Подводим итоги раунда…')).toBeVisible();
    await expect(guestMap).toHaveCount(0);
    await expect(host.getByText(/Правильный ответ:/)).toHaveCount(0);
    await expect.poll(wire.pinsSent).toBe(true);
    wire.deliverPins();

    await expect(guest.getByText(/Правильный ответ:/)).toBeVisible();
    const scored = wire.getResults()?.entries.find((entry) => entry.name === 'Дима');
    if (!latest || !scored) throw new Error('The last pin or the guest result is missing');
    expect(scored.lat).toBeCloseTo(latest.lat);
    expect(scored.lng).toBeCloseTo(latest.lng);
  } finally {
    await guest.close();
    await app.stop();
  }
});

/** Lets the close of a round reach the page, then holds what the server sends until released. */
async function holdResultsAfterClose(page: Page) {
  const held: string[] = [];
  let closed = false;
  let released = false;
  let deliver: ((message: string) => void) | undefined;
  await page.routeWebSocket('**/*', (socket) => {
    const upstream = socket.connectToServer();
    deliver = (message) => {
      socket.send(message);
    };
    upstream.onMessage((message) => {
      if (typeof message === 'string' && closed && !released) {
        held.push(message);
        return;
      }
      if (typeof message === 'string' && !closed) {
        closed = (JSON.parse(message) as ServerMessage).type === 'round_closing';
      }
      socket.send(message);
    });
    socket.onMessage((message) => {
      upstream.send(message);
    });
  });
  return {
    release: () => {
      released = true;
      for (const message of held.splice(0)) deliver?.(message);
    },
  };
}

// Value: protects=a played round stays in the history when the host opens the menu while its
// results are collected; fails_when=the round menu offers the early end during that wait;
// why_new=the round screen keeps its menu while results are collected; seam=WebSocket delivery.
test('the host cannot end the match while the results of a round are collected', async ({
  page: host,
  browser,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 1 });
  const guest = await ruPage(browser);
  try {
    const wire = await holdResultsAfterClose(host);
    await Promise.all([join(host, app.hostUrl, 'Оля'), join(guest, app.guestUrl, 'Дима')]);
    await enablePush(host, 3);
    await readyInLobby(host, guest);
    await host.getByRole('button', { name: 'Начать', exact: true }).click();
    const hostMap = host.getByTestId('fake-guess-map').locator('canvas');
    const guestMap = guest.getByTestId('fake-guess-map').locator('canvas');
    await expect(hostMap).toBeVisible({ timeout: 12_000 });
    await hostMap.click({ position: { x: 100, y: 90 } });
    const endMatch = host.getByRole('menuitem', { name: 'Завершить партию' });
    await openRoundMenu(host);
    await expect(endMatch).toBeVisible();
    await closeRoundMenu(host);

    // The guest answers, the push runs out and the server asks the host for its last pin.
    await guestMap.click({ position: { x: 140, y: 110 } });
    await guest.getByRole('button', { name: 'Угадать', exact: true }).click();
    await expect(host.getByText('Подводим итоги раунда…')).toBeVisible({ timeout: 10_000 });
    await openRoundMenu(host);
    await expect(host.locator('.menu-trigger')).toHaveAttribute('aria-expanded', 'true');
    await expect(endMatch).toHaveCount(0);
    await closeRoundMenu(host);

    wire.release();
    await expect(host.getByText(/Правильный ответ:/)).toBeVisible();
  } finally {
    await guest.close();
    await app.stop();
  }
});

/** Aim at the fake Moscow target or miss in round one. Observe round two without rewriting it. */
async function trackSecondRound(page: Page, miss = false) {
  const target = miss ? { lat: -55, lng: -145 } : { lat: 55.7558, lng: 37.6173 };
  let deadline: number | undefined;
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((message) => {
        const command = JSON.parse(message.toString()) as ClientMessage;
        if (
          (command.type === 'set_pin' || command.type === 'submit_guess') &&
          command.roundNumber === 1
        ) {
          server.send(JSON.stringify({ ...command, ...target }));
        } else server.send(message);
      });
      server.onMessage((message) => {
        const data = JSON.parse(message.toString()) as ServerMessage;
        if (data.type === 'state' && data.view.roundNumber === 2 && data.view.active) {
          deadline = data.view.active.endsAt;
        }
        socket.send(message);
      });
    },
  );
  return () => deadline;
}

async function confirmGuess(page: Page): Promise<void> {
  await roundMapReady(page);
  await page
    .getByTestId('fake-guess-map')
    .locator('canvas')
    .click({ position: { x: 80, y: 80 } });
  await page.getByRole('button', { name: 'Угадать', exact: true }).click();
}

async function knockOutThirdPlayer(host: Page, guest: Page, third: Page): Promise<void> {
  const settings = await openLobbyDialog(host, 'Настройки партии');
  await settings.getByTestId('win-condition').selectOption('damage');
  const health = settings.getByTestId('starting-health');
  await health.fill('5000');
  await health.press('Tab');
  await closeLobbyDialog(settings);
  await enablePush(host, 15);
  await readyInLobby(host, guest, third);
  await host.getByRole('button', { name: 'Начать', exact: true }).click();
  await Promise.all([host, guest, third].map(roundMapReady));
  await Promise.all([host, guest, third].map(confirmGuess));
  await expect(
    host.getByRole('row').filter({ hasText: 'Лена' }).getByTestId('damage-result'),
  ).toContainText('Нокаут · Р1');
  await readyAfterRound(host, guest, third);
  await host.getByRole('button', { name: 'Дальше', exact: true }).click();
  await Promise.all([host, guest, third].map(roundMapReady));
}

// Wait for each survivor to render the answer before checking the clock on that same page.
test('both survivor clocks keep their deadline after an eliminated player answers, then shorten for a survivor', async ({
  page: host,
  browser,
}) => {
  const app = await startIsolatedFakeServer({
    rounds: 2,
    roundDurationSec: 120,
    shortRoundIntro: true,
  });
  const guest = await ruPage(browser);
  const third = await ruPage(browser);
  try {
    const survivors = [host, guest];
    const [hostDeadline, guestDeadline] = await Promise.all([
      trackSecondRound(host),
      trackSecondRound(guest),
    ]);
    await trackSecondRound(third, true);
    await join(host, app.hostUrl, 'Оля');
    await join(guest, app.guestUrl, 'Дима');
    await join(third, app.guestUrl, 'Лена');
    await knockOutThirdPlayer(host, guest, third);
    const original = hostDeadline();
    if (original === undefined) throw new Error('Missing second-round deadline');
    expect(guestDeadline()).toBe(original);
    for (const page of survivors)
      await expect(page.locator('.timer-pill .digits')).toHaveText(/^[12]:/);

    await confirmGuess(third);
    for (const page of survivors) {
      await expect(page.locator('.rail li').filter({ hasText: 'Лена' })).toContainText('ответил');
      await expect(page.locator('.timer-pill .digits')).toHaveText(/^[12]:/);
    }
    expect([hostDeadline(), guestDeadline()]).toEqual([original, original]);

    await confirmGuess(host);
    for (const page of survivors) {
      await expect(page.locator('.timer-pill .digits')).toHaveText(/^0:(?:1[0-5]|0[1-9])$/);
    }
    expect(hostDeadline()).toBeLessThan(original);
    expect(guestDeadline()).toBe(hostDeadline());
  } finally {
    await Promise.all([guest.close(), third.close()]);
    await app.stop();
  }
});
