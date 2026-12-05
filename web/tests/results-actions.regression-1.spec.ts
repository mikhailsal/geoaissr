import { expect, test, type Locator, type Page } from '@playwright/test';
import type { AckResult, ClientMessage, ServerMessage } from '../../shared/protocol';
import { startIsolatedFakeServer } from './helpers';
import { reachResults } from './results-fixture';

async function holdAction(page: Page, ...actions: ClientMessage['type'][]) {
  type Response = 'forward' | 'drop' | AckResult;
  const held = new Map<string, Array<(response: Response) => void>>();
  await page.routeWebSocket('**/ws', (socket) => {
    const upstream = socket.connectToServer();
    socket.onMessage((message) => {
      const frame = typeof message === 'string' ? (JSON.parse(message) as ClientMessage) : null;
      if (frame && 'seq' in frame && actions.includes(frame.type)) {
        const queue = held.get(frame.type) ?? [];
        queue.push((response) => {
          if (response === 'forward') upstream.send(message);
          else if (response !== 'drop') {
            const ack: ServerMessage = {
              type: 'ack',
              seq: frame.seq,
              result: response,
              serverNow: Date.now(),
            };
            socket.send(JSON.stringify(ack));
          }
        });
        held.set(frame.type, queue);
      } else {
        upstream.send(message);
      }
    });
  });
  return {
    count: (type: string) => held.get(type)?.length ?? 0,
    release: (type: string, response: Response = 'forward') => {
      for (const respond of held.get(type) ?? []) respond(response);
      held.delete(type);
    },
  };
}

async function expectPending(button: Locator, name: string): Promise<void> {
  await expect.soft(button).toHaveText(name, { timeout: 900 });
  await expect.soft(button).toBeDisabled({ timeout: 900 });
}

async function finishRound(
  host: Page,
  guest: Page,
  requests: Awaited<ReturnType<typeof holdAction>>,
) {
  await guest.getByRole('button', { name: 'Готов', exact: true }).click();
  await expect(host.getByText('Готовы: 1 из 1', { exact: true })).toBeVisible();
  const button = host.locator('.ready-footer button');
  await host.getByRole('button', { name: 'К итогам', exact: true }).click();
  await expect.poll(() => requests.count('next_round')).toBe(1);
  await expectPending(button, 'Открываем итоги…');
  requests.release('next_round');
  await expect(host.getByRole('button', { name: 'В лобби', exact: true })).toBeVisible();
}

// Regression: ISSUE-002 — the final actions stay idle while awaiting the server.
// Found by /qa on 2026-12-02.
// Value: protects=pending feedback and recovery during real final transitions; fails_when=buttons look idle, can repeat, or stay disabled after rejection or a missing reply; why_new=normal local server replies hide the wait; seam=none; no_claim=latency and failures are injected on the socket.
test('final actions acknowledge clicks before the server can respond', async ({ browser }) => {
  const app = await startIsolatedFakeServer({ rounds: 1 });
  const host = await browser.newPage();
  const guest = await browser.newPage();
  try {
    await guest.clock.install();
    const hostRequests = await holdAction(host, 'next_round', 'play_again');
    const guestRequests = await holdAction(guest, 'ready_lobby');
    await reachResults(app, host, guest);
    await finishRound(host, guest, hostRequests);

    await host.getByRole('button', { name: 'В лобби', exact: true }).click();
    const confirm = host.getByRole('dialog', { name: 'Не все готовы' });
    await confirm.getByRole('button', { name: 'В лобби', exact: true }).click();
    await expect.poll(() => hostRequests.count('play_again')).toBe(1);
    await expectPending(host.locator('.ready-footer button'), 'Возвращаемся в лобби…');

    const guestReady = guest.getByRole('button', { name: 'Готов', exact: true });
    const failure = guest.getByRole('status').filter({ hasText: 'Попробуйте ещё раз.' });
    await guestReady.click();
    await expect.poll(() => guestRequests.count('ready_lobby')).toBe(1);
    await expectPending(guest.locator('.ready-footer button'), 'Отправляем…');
    guestRequests.release('ready_lobby', 'invalid');
    await expect(failure).toBeVisible();
    await expect(guestReady).toBeEnabled();

    await guestReady.click();
    await expect.poll(() => guestRequests.count('ready_lobby')).toBe(1);
    guestRequests.release('ready_lobby', 'drop');
    await guest.clock.fastForward(11_000);
    await expect(failure).toBeVisible();
    await expect(guestReady).toBeEnabled();

    await guestReady.click();
    await expect.poll(() => guestRequests.count('ready_lobby')).toBe(1);
    guestRequests.release('ready_lobby');
    await expect(guest.getByRole('button', { name: 'Вы готовы', exact: true })).toBeDisabled();
    await expect(host.getByText('Готовы: 1 из 1', { exact: true })).toBeVisible();

    hostRequests.release('play_again');
    await expect(host.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
  } finally {
    await Promise.all([host.close(), guest.close()]);
    await app.stop();
  }
});
