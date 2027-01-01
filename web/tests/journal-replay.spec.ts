import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './russian-ui';
import type { ParticipantColorId } from '../../shared/colors';
import type { ClientMessage, ServerMessage } from '../../shared/protocol';
import type { StatisticsMatchDetail } from '../../shared/statistics';
import { roomBots } from './full-room';
import { startIsolatedFakeServer } from './helpers';
import { clickArchivedPin } from './statistics-map';

const first = 'Север';
const second = 'Поиск 1';
const legacy = 'Я узнал это место по разметке на повороте.';

async function playMatch(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill('Оля');
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
  await page.getByRole('button', { name: 'Начать', exact: true }).click();
  for (const name of ['Дальше', 'К итогам']) {
    const map = page.getByTestId('fake-guess-map').locator('canvas');
    await expect(map).toBeVisible({ timeout: 12_000 });
    await map.click({ position: { x: 100, y: 100 } });
    await page.getByRole('button', { name: 'Угадать', exact: true }).click();
    await page.getByRole('button', { name, exact: true }).click();
  }
  await expect(page.getByRole('button', { name: 'В лобби', exact: true })).toBeVisible();
}

function reader(page: Page) {
  return page.getByRole('dialog', { name: 'Рассуждения ИИ' });
}

function answer(page: Page, name: string) {
  return page.locator('.replay .answer').filter({ hasText: name });
}

function position(cell: Locator) {
  return cell.evaluate((node) => {
    const offsets = [];
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      offsets.push([parent.scrollLeft, parent.scrollTop]);
    }
    return { offsets, top: node.getBoundingClientRect().top };
  });
}

async function openMatrix(page: Page) {
  const human = answer(page, 'Оля');
  await human.click();
  await expect(human).toHaveAttribute('aria-pressed', 'true');
  const selected = page.locator('.replay .rounds button').first();
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  const matrix = page.locator('.rounds-matrix');
  const cell = matrix.locator('tbody tr').filter({ hasText: first }).locator('.cell-btn').nth(1);
  const country = await matrix.locator('.round-link').nth(1).getAttribute('title');
  if (!country) throw new Error('Missing country for round two');
  await cell.scrollIntoViewIfNeeded();
  const before = await position(cell);
  await cell.click();
  const dialog = reader(page);
  await expect(dialog).toContainText(/Раунд\s*2/iu);
  await expect(dialog).toContainText(country);
  await expect(dialog.getByRole('tab', { name: first, selected: true })).toBeVisible();
  await expect(dialog.getByRole('tab')).toHaveCount(2);
  const unchanged = async () => {
    await expect(selected).toHaveAttribute('aria-pressed', 'true');
    await expect(human).toHaveAttribute('aria-pressed', 'true');
    expect(await position(cell)).toEqual(before);
  };
  await unchanged();
  return async () => {
    await unchanged();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(cell).toBeFocused();
    await unchanged();
  };
}

// Install after navigation so we observe Playwright's routed socket. Wait for
// delivery even for a stale reply that must not change anything in the UI.
async function observeCardDelivery(page: Page) {
  await page.evaluate(() => {
    const send = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'send');
    if (!Reflect.has(WebSocket.prototype, 'send')) throw new Error('Expected a routed socket');
    WebSocket.prototype.send = function (this: WebSocket, data) {
      let count = 0;
      this.addEventListener('message', (event: MessageEvent<unknown>) => {
        if (typeof event.data !== 'string') return;
        if ((JSON.parse(event.data) as ServerMessage).type === 'final_bot_card') {
          document.documentElement.dataset.receivedCards = String(++count);
        }
      });
      // Playwright's routed WebSocket inherits send. Remove our shadow in that case.
      if (send) Object.defineProperty(WebSocket.prototype, 'send', send);
      else Reflect.deleteProperty(WebSocket.prototype, 'send');
      this.send(data);
    };
  });
}

async function interceptCards(page: Page) {
  const held: { name: string; send: (fail: boolean) => void }[] = [];
  let received = 0;
  let pinColor: ParticipantColorId | undefined;
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (socket) => {
      const server = socket.connectToServer();
      const rounds = new Map<number, number>();
      socket.onMessage((message) => {
        const request = JSON.parse(message.toString()) as ClientMessage;
        if (request.type === 'get_final_bot_card') rounds.set(request.seq, request.roundNumber);
        server.send(message);
      });
      server.onMessage((message) => {
        const frame = JSON.parse(message.toString()) as ServerMessage;
        if (frame.type === 'state' && frame.view.final) {
          // Fake bots can stack exactly. Separate their markers to exercise canvas hit testing.
          for (const entry of frame.view.final.rounds[0]?.entries ?? []) {
            if (entry.name === second) pinColor = entry.color;
            entry.lat = entry.name === second ? -48 : 42;
            entry.lng = entry.name === first ? 90 : -70;
          }
          socket.send(JSON.stringify(frame));
        } else if (frame.type === 'final_bot_card' && frame.entry) {
          if (frame.entry.journal) {
            frame.entry.journal.summary = `История · ${frame.entry.name} · ${rounds.get(frame.seq) ?? 0}`;
          }
          held.push({
            name: frame.entry.name,
            send: (fail) => {
              socket.send(JSON.stringify(fail ? { ...frame, entry: null } : frame));
            },
          });
        } else socket.send(message);
      });
    },
  );
  return {
    pin: async () => {
      if (!pinColor) throw new Error('Missing final pin');
      await clickArchivedPin(page.getByTestId('offline-results-map').locator('canvas'), pinColor);
    },
    deliver: async (name: string, fail = false) => {
      await expect.poll(() => held.some((card) => card.name === name)).toBe(true);
      const card = held.splice(
        held.findIndex((item) => item.name === name),
        1,
      )[0];
      if (!card) throw new Error('Missing final bot details');
      card.send(fail);
      await expect(page.locator('html')).toHaveAttribute('data-received-cards', String(++received));
    },
  };
}

// protects=matrix isolation, late responses and origin focus; fails_when=a stale card
// replaces a different bot or reopens after Escape; no_claim=live harness timing.
test('final matrix, replay answer and pin keep separate journal origins', async ({ page }) => {
  const app = await startIsolatedFakeServer({
    rounds: 2,
    shortRoundIntro: true,
    bots: roomBots().slice(0, 2),
  });
  try {
    const cards = await interceptCards(page);
    await playMatch(page, app.hostUrl);
    await observeCardDelivery(page);
    const closeMatrix = await openMatrix(page);
    const dialog = reader(page);
    await expect(dialog).toContainText('Загружаем мысли бота');
    await dialog.getByRole('tab', { name: second }).click();
    await cards.deliver(second, true);
    await expect(dialog).toContainText('Не удалось загрузить мысли бота');
    await dialog.getByRole('button', { name: 'Повторить' }).click();
    await cards.deliver(second);
    const active = dialog.getByRole('article', { name: `Мысли ${second}` });
    await expect(active.getByText(`История · ${second} · 2`)).toBeVisible();
    await cards.deliver(first);
    await expect(dialog.getByRole('tab', { name: second, selected: true })).toBeVisible();
    await expect(active.getByText(`История · ${second} · 2`)).toBeVisible();
    await closeMatrix();

    const opener = answer(page, first);
    await opener.click();
    await expect(dialog).toContainText(/Раунд\s*1/iu);
    await expect(dialog.getByRole('tab', { name: first, selected: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await cards.deliver(first);
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();

    await cards.pin();
    await expect(answer(page, second)).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByRole('tab', { name: second, selected: true })).toBeVisible();
    await cards.deliver(second);
    await expect(active.getByText(`История · ${second} · 1`)).toBeVisible();
    await dialog.getByRole('tab', { name: first }).click();
    await cards.deliver(first);
    await expect(dialog.getByText(`История · ${first} · 1`)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(answer(page, second)).toBeFocused();
  } finally {
    await app.stop();
  }
});

// Keep the real two-round archive and fake frame endpoint. Only the UI sees paid
// descriptors for round two, and an older pair of answers for round one.
function mixArchiveFormats(match: StatisticsMatchDetail): void {
  for (const round of match.rounds) {
    for (const entry of round.answers) {
      const player = match.participants.find((participant) => participant.id === entry.id);
      if (!player?.isAi) continue;
      if (round.roundNumber === 1) {
        delete entry.bot;
        if (player.name === first) {
          entry.explanation = legacy;
          entry.lat = 18;
          entry.lng = 102;
        } else {
          delete entry.explanation;
          entry.lat = entry.lng = entry.distanceKm = null;
          entry.roundScore = 0;
        }
      } else {
        for (const step of entry.bot?.journal?.steps ?? []) {
          for (const frame of step.frames) {
            if (frame.replay) delete frame.replay.fakeSceneIndex;
          }
        }
      }
    }
  }
}

async function openArchive(page: Page) {
  const frames: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/frames/')) frames.push(request.url());
  });
  await page.route('**/api/statistics/matches/*', async (route) => {
    const response = await route.fetch();
    const match = (await response.json()) as StatisticsMatchDetail;
    mixArchiveFormats(match);
    await route.fulfill({ response, json: match });
  });
  await page.getByRole('button', { name: 'В лобби', exact: true }).click();
  await page.getByRole('button', { name: 'Статистика', exact: true }).click();
  const stats = page.getByRole('dialog', { name: 'Статистика', exact: true });
  await stats.getByRole('button', { name: 'Прошлые игры' }).click();
  await stats.getByRole('button', { name: /Стандартная.*с перемещением/ }).click();
  return { frames, stats };
}

async function inspectArchiveFrames(page: Page, frames: string[]) {
  const dialog = reader(page);
  const steps = dialog.getByRole('button', { name: /^Ход за ходом/ });
  await steps.click();
  const warning = dialog.getByText('Открытие снимка расходует один запрос Street View.');
  await expect(warning).toBeVisible();
  await dialog.getByRole('tab', { name: second }).click();
  await expect(steps).toHaveAttribute('aria-expanded', 'false');
  await dialog.getByRole('tab', { name: first }).click();
  await expect(steps).toHaveAttribute('aria-expanded', 'true');
  await expect(warning).toBeVisible();
  const frame = dialog.getByRole('button', { name: /^Кадр шага 0:/ }).first();
  await expect(frame).toContainText('Открыть снимок');
  expect(frames).toEqual([]);
  await frame.click();
  const preview = page.getByRole('dialog', { name: 'Снимок бота' });
  await expect(preview.getByRole('img')).toHaveJSProperty('naturalWidth', 400);
  expect(frames).toHaveLength(1);
  expect(frames[0]).toContain('/frames/2/');
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await expect(frame).toBeFocused();
  await dialog.getByRole('tab', { name: second }).click();
  await expect(dialog.getByRole('tab', { name: second, selected: true })).toBeVisible();
}

// protects=archived frame opt-in and legacy text; fails_when=warming a paid frame,
// changing replay rounds or closing statistics on Escape; no_claim=Street View billing.
test('past games matrix restores steps without fetching and replay keeps text-only answers', async ({
  page,
}) => {
  const app = await startIsolatedFakeServer({
    rounds: 2,
    shortRoundIntro: true,
    bots: roomBots().slice(0, 2),
  });
  try {
    await playMatch(page, app.hostUrl);
    const { frames, stats } = await openArchive(page);
    const closeMatrix = await openMatrix(page);
    await inspectArchiveFrames(page, frames);
    await closeMatrix();
    await expect(stats).toBeVisible();

    const opener = answer(page, first);
    await opener.click();
    const dialog = reader(page);
    await expect(dialog).toContainText(/Раунд\s*1/iu);
    await expect(dialog.getByText(legacy)).toBeVisible();
    await expect(dialog.getByText('18.00000, 102.00000', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^Ход за ходом/ })).toHaveCount(0);
    await dialog.getByRole('tab', { name: second }).click();
    await expect(dialog.getByText('Объяснение не сохранилось.')).toBeVisible();
    await expect(dialog.getByText(legacy)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(stats).toBeVisible();
    expect(frames).toHaveLength(1);
  } finally {
    await app.stop();
  }
});
