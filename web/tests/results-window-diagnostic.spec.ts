import { expect, test, type Page } from '@playwright/test';
import { startIsolatedFakeServer } from './helpers';
import { reachResults } from './results-fixture';
import { capture } from './results-screens';

async function readStandings(host: Page) {
  return host.locator('.table-pane').evaluate(async (pane) => {
    await document.fonts.ready;
    const root = document.documentElement;
    pane.scrollTo({ top: pane.scrollHeight, behavior: 'instant' });
    window.scrollTo({ top: root.scrollHeight, behavior: 'instant' });
    await new Promise(requestAnimationFrame);
    return {
      scrollY: window.scrollY,
      documentMaxScroll: root.scrollHeight - root.clientHeight,
      tableScrollTop: pane.scrollTop,
      tableMaxScroll: pane.scrollHeight - pane.clientHeight,
    };
  });
}

async function measureFinal(host: Page) {
  const winner = host.locator('.final-page .winner-line');
  await expect(winner).toBeVisible();
  return winner.evaluate(async (heading) => {
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const { y, bottom, height } = heading.getBoundingClientRect();
    const visible = Math.min(bottom, window.innerHeight) - Math.max(y, 0);
    return { scrollY: window.scrollY, y, bottom, visibleFraction: Math.max(0, visible) / height };
  });
}

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 1024, height: 560 },
]) {
  const name = `results-window-${viewport.width}x${viewport.height}`;
  test(name, async ({ browser }) => {
    test.setTimeout(90_000);
    const app = await startIsolatedFakeServer({ rounds: 1, seedBot: true });
    const host = await browser.newPage({ viewport });
    const guest = await browser.newPage({ viewport });
    try {
      await reachResults(app, host, guest);
      await guest.getByRole('button', { name: 'Готов', exact: true }).click();
      await expect(host.getByText('Готовы: 1 из 1', { exact: true })).toBeVisible();
      const before = await readStandings(host);
      await capture(host, `${name}-before`);
      await host.getByRole('button', { name: 'К итогам', exact: true }).click();
      const final = await measureFinal(host);
      console.log('WINDOW_METRIC ' + JSON.stringify({ viewport, before, final }));
      await capture(host, `${name}-after`);
      expect(host.viewportSize()).toEqual(viewport);
      expect(guest.viewportSize()).toEqual(viewport);
      expect(Math.abs(before.documentMaxScroll - before.scrollY)).toBeLessThanOrEqual(1);
      expect(final.bottom).toBeGreaterThan(final.y);
      expect(Number.isFinite(final.visibleFraction)).toBe(true);
    } finally {
      await Promise.all([host.close(), guest.close()]);
      await app.stop();
    }
  });
}
