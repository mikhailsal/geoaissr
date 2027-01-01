import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import type { ClientMessage, ServerMessage } from '../../shared/protocol';
import { startIsolatedFakeServer } from './helpers';
import { reachResults, showFinal } from './results-fixture';

function observeFinalTraffic(page: Page) {
  const requests: ClientMessage[] = [];
  const finalStates: Array<Extract<ServerMessage, { type: 'state' }>> = [];
  page.on('websocket', (socket) => {
    socket.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const frame = JSON.parse(payload) as ClientMessage;
      if (frame.type === 'get_final_bot_card') requests.push(frame);
    });
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const frame = JSON.parse(payload) as ServerMessage;
      if (frame.type === 'state' && frame.view.phase === 'FINAL') finalStates.push(frame);
    });
  });
  return { requests, finalStates };
}

async function holdLobbyAvatarFrames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let held = false;
    window.addEventListener('hold-avatar-frames', () => (held = true));
    window.Worker = class extends Worker {
      override postMessage(message: unknown): void {
        if (!held) super.postMessage(message);
      }
    };
  });
}

// Protects the real host/guest transitions with a bot journal and delayed avatar frames.
test('final navigation sends bot details on demand and opens lobby controls before avatars paint', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 1, seedBot: true });
  const host = await ruPage(browser);
  const guest = await ruPage(browser);
  try {
    const traffic = [observeFinalTraffic(host), observeFinalTraffic(guest)];
    await Promise.all([holdLobbyAvatarFrames(host), holdLobbyAvatarFrames(guest)]);
    await reachResults(app, host, guest);
    await showFinal(host, guest);
    const back = (page: Page) => page.getByRole('button', { name: 'В лобби', exact: true });
    await expect(back(host)).toBeEnabled();
    await expect(back(guest)).toBeEnabled();

    for (const { requests, finalStates } of traffic) {
      expect(requests).toHaveLength(0);
      expect(finalStates.length).toBeGreaterThan(0);
      for (const frame of finalStates) {
        const bot = frame.view.final?.rounds[0]?.entries.find((entry) => entry.isAi);
        expect(bot).toBeDefined();
        expect(bot).not.toHaveProperty('journal');
        expect(frame.view.final?.standings.find((row) => row.isAi)?.perRound[0]).not.toHaveProperty(
          'botCard',
        );
      }
    }

    const cell = host.getByTitle('Открыть мысли бота в этом раунде');
    await cell.click();
    const hostReader = host.getByRole('dialog', { name: 'Рассуждения ИИ' });
    const hostCard = hostReader.getByRole('article', { name: 'Мысли Клод' });
    await expect(hostCard.getByText(/I saw road markings/)).toBeVisible();
    await hostCard.getByRole('button', { name: 'свернуть' }).click();
    await expect(hostReader).toHaveCount(0);
    await expect(cell).toBeFocused();
    await host.evaluate(() => window.dispatchEvent(new Event('hold-avatar-frames')));
    await back(host).click();
    await expect(host.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();

    // A viewer who stays can still request journal details after someone else opens the lobby.
    const replay = guest.getByRole('region', { name: 'Разбор партии' });
    const answer = replay.getByRole('button', { name: /^Клод/ });
    await answer.click();
    const guestReader = guest.getByRole('dialog', { name: 'Рассуждения ИИ' });
    const guestCard = guestReader.getByRole('article', { name: 'Мысли Клод' });
    await expect(guestCard.getByText(/I saw road markings/)).toBeVisible();
    await guestCard.getByRole('button', { name: 'свернуть' }).click();
    await expect(guestReader).toHaveCount(0);
    await expect(answer).toBeFocused();
    await guest.evaluate(() => window.dispatchEvent(new Event('hold-avatar-frames')));
    for (const { requests } of traffic) expect(requests).toHaveLength(1);

    await back(guest).click();
    for (const page of [host, guest]) {
      await page.getByRole('button', { name: 'Настройки партии', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Настройки партии' })).toBeVisible();
      await expect(page.locator('.scene canvas[data-avatar-renderer]')).toHaveCount(0);
    }
  } finally {
    await Promise.all([host.close(), guest.close()]);
    await app.stop();
  }
});
