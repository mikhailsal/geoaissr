import { expect } from '@playwright/test';
import { test } from './russian-ui';
import { startIsolatedFakeServer } from './helpers';
import { openRoundRoster } from './round-roster';

// Value: protects=a usable roster at the desktop breakpoint; fails_when=the sticky
// heading and mixed summary squeeze out HP; no_claim=every possible toolbar height.
test('short desktop keeps each HP line reachable below the wrapped heading', async ({ page }) => {
  const app = await startIsolatedFakeServer({ rounds: 2 });
  try {
    await page.setViewportSize({ width: 900, height: 581 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openRoundRoster(page, app.hostUrl, 4, 'short');
    await expect(page.getByTestId('pin-feedback')).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await expect(page.locator('.round-header .location')).toContainText(
      'Демократическая Республика Конго',
    );
    const locationBottom = await page
      .locator('.round-header .location')
      .evaluate((el) => el.getBoundingClientRect().bottom);
    const personalTop = await page
      .locator('.round-header .personal')
      .evaluate((el) => el.getBoundingClientRect().top);
    expect(personalTop).toBeGreaterThan(locationBottom);
    const list = page.locator('#round-results-panel .table-scroll');
    const lines = list.getByTestId('damage-result');
    await expect(lines).toHaveCount(4);
    const summary = page.getByRole('region', { name: 'Сводка за раунд' });
    await expect(summary.getByRole('region', { name: 'Счёт люди против ИИ' })).toBeVisible();
    for (const line of await lines.all()) {
      await line.evaluate((el) => {
        el.scrollIntoView({ block: 'center' });
      });
      await expect(line).toBeInViewport({ ratio: 1 });
      const hp = await line.evaluate((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        return { top, bottom };
      });
      const heading = await list
        .locator('thead')
        .evaluate((el) => el.getBoundingClientRect().bottom);
      expect(hp.top).toBeGreaterThanOrEqual(heading);
      expect(hp.bottom).toBeLessThanOrEqual(
        await summary.evaluate((el) => el.getBoundingClientRect().top),
      );
    }
    const why = list.getByRole('button', { name: 'почему?' }).first();
    await why.focus();
    const hint = why.getByRole('tooltip');
    await expect(hint).toBeInViewport({ ratio: 1 });
    const hintTop = await hint.evaluate((el) => el.getBoundingClientRect().top);
    expect(hintTop).toBeGreaterThanOrEqual(
      await list.locator('thead').evaluate((el) => el.getBoundingClientRect().bottom),
    );
    const scoreTop = await list
      .locator('tbody tr')
      .nth(1)
      .locator('.score')
      .evaluate((el) => el.getBoundingClientRect().top);
    expect(await hint.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
      scoreTop,
    );
    await summary.scrollIntoViewIfNeeded();
    await expect(summary).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Дальше' })).toBeEnabled();
  } finally {
    await app.stop();
  }
});
