import { expect, type Page } from '@playwright/test';
import type { ClientViewState, RoundResultEntryView, ServerMessage } from '../../shared/protocol';

export async function openResults(page: Page, hostUrl: string): Promise<void> {
  await page.goto(hostUrl);
  await page.getByLabel('Ваше имя').fill('Оля');
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Начать' }).click();
  const map = page.getByTestId('fake-guess-map').locator('canvas');
  await expect(map).toBeVisible({ timeout: 12_000 });
  await map.click({ position: { x: 100, y: 100 } });
  await page.getByRole('button', { name: 'Угадать' }).click();
  await expect(page.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 15_000 });
}

// Stress the reader with a long snapshot, not the current tool's shorter summary limit.
const story = `На обочине стоят белые столбики с красной полосой, а за домами начинается лес. Вдоль дороги идут провода, справа видны холмы. Сначала я рассматривал север Таиланда и соседний Лаос.
На следующем кадре заметил жёлтый номер и грузовик на правой стороне дороги. У магазина два указателя. Чётко прочитать их не удалось, но форма букв и направление движения говорят в пользу Лаоса. `;

function journals(view: ClientViewState, costUsd: number): void {
  const results = view.results;
  const bot = results?.entries.find((e) => e.isAi);
  const human = results?.entries.find((e) => !e.isAi);
  const slot = view.bots[0];
  if (!results || !bot?.journal || !human || !slot) throw new Error('Missing fake journal');
  const journal = bot.journal;
  const seats = [
    { name: 'Мира', color: 'p-2' },
    { name: 'Клод', color: 'p-3' },
    { name: 'Ника', color: 'p-4' },
  ] as const;
  const entries = seats.map(({ name, color }, i): RoundResultEntryView => {
    const missing = i === 2;
    const score = missing ? 0 : 401 - i * 100;
    return {
      ...bot,
      id: `journal-${i}`,
      name,
      color,
      rank: i + 2,
      roundScore: score,
      totalScore: score,
      lat: missing ? null : 18 + i,
      lng: missing ? null : 102 + i,
      distanceKm: missing ? null : 41 + i,
      turnsUsed: 3,
      elapsedMs: 15000,
      costUsd,
      journal: { ...journal, summary: `${name}: ${story.repeat(12)}` },
    };
  });
  results.countryNameRu = 'Лаос';
  results.entries = [{ ...human, rank: 1, roundScore: 5000, totalScore: 5000 }, ...entries];
  view.bots = entries.map(({ id, name, color }) => ({ ...slot, id, name, color }));
  // A configured bot that did not play must not get a tab.
  view.bots.push({ ...slot, id: 'absent', color: 'p-5', name: 'Лев', enabled: false });
}

/** Keep the fake server's real frames and publish a fresh snapshot for live cost changes. */
export async function openJournalRound(page: Page, url: string) {
  let cost = 0.014;
  let publish: (() => void) | undefined;
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        const state = JSON.parse(message.toString()) as ServerMessage;
        if (state.type !== 'state' || !state.view.results) {
          socket.send(message);
          return;
        }
        publish = () => {
          const next = structuredClone(state);
          journals(next.view, cost);
          socket.send(JSON.stringify(next));
        };
        publish();
      });
    },
  );
  await openResults(page, url);
  return (updatedCost: number) => {
    if (!publish) throw new Error('Missing round socket');
    cost = updatedCost;
    publish();
  };
}
