import { expect } from '@playwright/test';
import { test } from './russian-ui';
import type { ServerMessage } from '../../shared/protocol';
import { openResults } from './bot-journal-fixture';
import { startIsolatedFakeServer } from './helpers';

// Fake bots always write English. Substitute a mixed-script reply at the display boundary.
test('Arabic replies read right to left without changing quoted frame text', async ({ page }) => {
  const server = await startIsolatedFakeServer({ seedBot: true, rounds: 1 });
  const summary = 'رأيت لافتة «MAGAZIN 24» بجوار الطريق.';
  const quip = 'وصلنا!';
  try {
    await page.routeWebSocket(
      (url) => url.pathname === '/ws',
      (socket) => {
        const upstream = socket.connectToServer();
        upstream.onMessage((message) => {
          const state = JSON.parse(message.toString()) as ServerMessage;
          if (state.type === 'state') {
            const bot = state.view.results?.entries.find((entry) => entry.isAi);
            if (bot?.journal) {
              bot.journal.summary = summary;
              bot.quip = quip;
            }
          }
          socket.send(JSON.stringify(state));
        });
      },
    );
    await openResults(page, server.hostUrl);
    await page.getByRole('button', { name: 'почему?' }).first().click();
    const card = page.locator('.bot-card');
    for (const text of [summary, `«${quip}»`]) {
      const reply = card.getByText(text, { exact: true });
      await expect(reply).toBeVisible();
      await expect(reply).toHaveAttribute('dir', 'auto');
      await expect(reply).toHaveCSS('direction', 'rtl');
    }
  } finally {
    await server.stop();
  }
});
