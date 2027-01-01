import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import type { ServerMessage } from '../../shared/protocol';
import { startIsolatedFakeServer } from './helpers';
import { reachResults, submitAt } from './results-fixture';
import { roomBots } from './full-room';
import { capture } from './results-screens';

async function scrollRound(page: Page): Promise<void> {
  await page.setViewportSize({ width: 375, height: 812 });
  // The modal must not supply any of the page height needed for the audit offset.
  const why = page.getByRole('button', { name: 'почему?' }).first();
  await why.click();
  await page.getByRole('button', { name: 'Ход за ходом (3 шага)' }).click();
  await page.getByRole('heading', { name: 'Первый взгляд' }).waitFor();
  await page.keyboard.press('Escape');
  await expect(why).toBeFocused();
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo(0, 530);
  });
}

async function openGuestPreview(page: Page): Promise<void> {
  const why = page.getByRole('button', { name: 'почему?' }).first();
  await why.evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) throw new Error('Missing journal button');
    button.focus({ preventScroll: true });
  });
  await page.keyboard.press('Enter');
  const reader = page.getByRole('dialog', { name: 'Рассуждения ИИ' });
  await reader.getByRole('button', { name: 'Ход за ходом (3 шага)' }).click();
  await reader.getByRole('button', { name: /^Кадр шага 1:/ }).click();
  await expect(page.locator('.zoomed-preview img')).toBeVisible();
}

function scrollY(page: Page) {
  return page.evaluate(() => window.scrollY);
}

function hostReturned({ payload }: { payload: string | Buffer }): boolean {
  if (typeof payload !== 'string') return false;
  const frame = JSON.parse(payload) as ServerMessage;
  return (
    frame.type === 'state' &&
    frame.view.phase === 'FINAL' &&
    frame.view.players.some((player) => player.isHost && !player.viewingFinal)
  );
}

test('scrolled round results open at the winner for both the host and the waiting guest', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 1, bots: roomBots().slice(0, 10) });
  const host = await ruPage(browser, { reducedMotion: 'reduce' });
  const guest = await ruPage(browser, { reducedMotion: 'reduce' });
  try {
    const opened = guest.waitForEvent('websocket', (ws) => new URL(ws.url()).pathname === '/ws');
    await submitAt(host, [{ lat: 55.7558, lng: 37.6173 }]);
    await reachResults(app, host, guest);
    const socket = await opened;
    await guest.getByRole('button', { name: 'Готов', exact: true }).click();
    await host.getByText('Готовы: 1 из 1', { exact: true }).waitFor();
    await Promise.all([scrollRound(host), scrollRound(guest)]);
    await capture(host, 'entry-round');
    await openGuestPreview(guest);
    const offsets = await Promise.all([scrollY(host), scrollY(guest)]);
    await host.getByRole('button', { name: 'К итогам', exact: true }).click();
    await host.getByRole('heading', { name: 'Итоги матча' }).waitFor();
    await capture(host, 'entry-final');

    expect(offsets).toEqual([530, 530]);
    await expect(guest.locator('.journal-reader, .zoomed-preview')).toHaveCount(0);
    for (const page of [host, guest]) {
      const winner = page.getByRole('heading', { name: 'Победил: Оля', exact: true });
      await expect(winner).toBeInViewport({ ratio: 1 });
      await expect(winner).toBeFocused();
      expect(await scrollY(page)).toBe(0);
    }

    // Returning to the lobby publishes another FINAL snapshot to the guest still reading.
    await guest.evaluate(() => {
      window.scrollTo(0, 240);
    });
    expect(await scrollY(guest)).toBe(240);
    const updated = socket.waitForEvent('framereceived', hostReturned);
    await host.getByRole('button', { name: 'В лобби', exact: true }).click();
    await updated;
    await guest.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    expect(await scrollY(guest)).toBe(240);
  } finally {
    await Promise.all([host.close(), guest.close()]);
    await app.stop();
  }
});
