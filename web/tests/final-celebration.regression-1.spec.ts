import { capture } from './results-screens';
import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import type { ClientMessage } from '../../shared/protocol';
import { startIsolatedFakeServer } from './helpers';
import { reachResults, showFinal } from './results-fixture';

async function watchConfetti(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let count = 0;
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof HTMLCanvasElement && record.target === document.body) count += 1;
        }
      }
      document.documentElement.dataset.confettiCount = String(count);
    }).observe(document, { childList: true, subtree: true });
  });
}

async function chooseGuess(page: Page, lat: number, lng: number): Promise<void> {
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (socket) => {
      const upstream = socket.connectToServer();
      socket.onMessage((message) => {
        const frame = typeof message === 'string' ? (JSON.parse(message) as ClientMessage) : null;
        upstream.send(
          frame?.type === 'submit_guess' ? JSON.stringify({ ...frame, lat, lng }) : message,
        );
      });
    },
  );
}

// Regression: ISSUE-001 — losing viewers saw the winner's confetti.
// Found by /qa on 2026-12-02.
// Value: protects=celebration belongs to the first-place viewer; fails_when=both browsers celebrate; why_new=podium assertions never observe animation; seam=none; no_claim=headless Chromium with fake locations.
test('only the first-place viewer sees confetti on the final screen', async ({ browser }) => {
  const app = await startIsolatedFakeServer({ rounds: 1 });
  const host = await ruPage(browser, { reducedMotion: 'no-preference' });
  const guest = await ruPage(browser, { reducedMotion: 'no-preference' });
  try {
    await watchConfetti(host);
    await watchConfetti(guest);
    await chooseGuess(host, 70, 0);
    await chooseGuess(guest, -70, 180);
    await reachResults(app, host, guest);
    await showFinal(host, guest);
    const heading = host.getByRole('heading', { name: /^Победил: /u });
    await expect(heading).toBeVisible();
    const hostWon = (await heading.textContent()) === 'Победил: Оля';
    const winner = hostWon ? host : guest;
    const other = hostWon ? guest : host;
    await expect(other.getByRole('heading', { name: /^Победил: /u })).toBeVisible();
    await expect(winner.locator('html')).toHaveAttribute('data-confetti-count', '1');
    await expect(other.locator('html')).toHaveAttribute('data-confetti-count', '0');
    await capture(winner, 'winner-confetti');
  } finally {
    await Promise.all([host.close(), guest.close()]);
    await app.stop();
  }
});
