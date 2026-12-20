import type { Page } from '@playwright/test';

export async function capture(page: Page, name: string) {
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request') return;
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const figure = page.locator('.figure .orbit-avatar:visible').first();
  if (await figure.count()) await figure.locator('canvas[data-avatar-renderer]').waitFor();
  await page.screenshot({
    path: 'test-results/room-screens/' + name + '.png',
    animations: 'disabled',
  });
}
