import { expect, test, type Page } from '@playwright/test';
import { startIsolatedFakeServer } from './helpers';
import { closeLobbyDialog, openLobbyDialog, readyInLobby } from './lobby-navigation';

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByRole('button', { name: 'Всё равно войти', exact: true }).click();
  await expect(page.getByLabel('Ваше имя')).toBeVisible();
  await expect.poll(() => page.url()).not.toContain('#t=');
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
  const notice = page.getByRole('button', { name: 'Понятно', exact: true });
  if (await notice.isVisible()) await notice.click();
}

// Value: protects=host-only mode, shared image across DPRs, no panorama UI, no new image on resize;
// fails_when=room size uses CSS pixels or viewers can fetch a different camera; seam=real WS/HTTP and browser.
test('NMPZ shows one device-pixel frame to both browsers and keeps it fixed mid-round', async ({
  browser,
  page: host,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 1 });
  const guest = await browser.newPage({
    viewport: { width: 360, height: 690 },
    deviceScaleFactor: 2,
  });
  try {
    host.setDefaultTimeout(8_000);
    guest.setDefaultTimeout(8_000);
    await host.setViewportSize({ width: 500, height: 690 });
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    const settings = await openLobbyDialog(host, 'Настройки партии');
    const mode = settings.getByRole('checkbox', { name: /^NMPZ/ });
    await expect(mode).toBeEnabled();
    await mode.check();
    await expect(settings.getByRole('checkbox', { name: 'Движение по панораме' })).toBeDisabled();
    await closeLobbyDialog(settings);
    await readyInLobby(host, guest);
    const start = host.getByRole('button', { name: 'Начать', exact: true });
    await expect(start).toBeEnabled();
    await start.click();

    const frame = (p: Page) => p.getByRole('img', { name: 'Общий кадр панорамы NMPZ' });
    await expect(frame(host)).toBeVisible({ timeout: 12_000 });
    await expect(frame(guest)).toBeVisible({ timeout: 12_000 });
    const src = await frame(host).getAttribute('src');
    expect(src).toMatch(/^\/thumb\//);
    for (const [p, cssWidth] of [
      [host, '496px'],
      [guest, '248px'],
    ] as const) {
      await expect(frame(p)).toHaveAttribute('src', src ?? 'missing');
      await expect(frame(p)).toHaveJSProperty('naturalWidth', 496);
      await expect(frame(p)).toHaveJSProperty('naturalHeight', 279);
      await expect(frame(p)).toHaveCSS('width', cssWidth);
      await expect(p.locator('.pano-root')).toHaveCount(0);
    }
    await guest.setViewportSize({ width: 240, height: 690 });
    await expect(frame(guest)).toHaveCSS('width', '240px');
    await expect(frame(guest)).toHaveAttribute('src', src ?? 'missing');
    await expect(frame(host)).toHaveCSS('width', '496px');
  } finally {
    try {
      await guest.close();
    } finally {
      await server.stop();
    }
  }
});
