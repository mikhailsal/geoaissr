import type { Page } from '@playwright/test';

export async function capture(page: Page, name: string) {
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request') return;
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.screenshot({
    path: 'test-results/room-screens/' + name + '.png',
    animations: 'disabled',
  });
}
