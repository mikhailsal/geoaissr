import type { Page } from '@playwright/test';

export async function capture(page: Page, name: string) {
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request') return;
  await page.evaluate(() => document.fonts.ready.then(() => true));
  // The lobby remains mounted behind statistics and pauses its own avatars.
  const stats = page.getByRole('dialog', { name: 'Статистика', exact: true });
  const scope = (await stats.count()) ? stats : page;
  const portrait = scope.locator(':is(.hero, .portrait) .figure .orbit-avatar:visible').first();
  const box = (await portrait.count()) ? await portrait.boundingBox() : null;
  if (box && box.y >= 0 && box.y < (page.viewportSize()?.height ?? Infinity)) {
    await portrait.locator('canvas[data-avatar-renderer]').waitFor();
  }
  await page.screenshot({
    path: 'test-results/room-screens/' + name + '.png',
    animations: 'disabled',
  });
}
