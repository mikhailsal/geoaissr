import { openLobbyDialog } from './lobby-navigation';
import { expect, type Page } from '@playwright/test';
import { test, ruContext, ruPage } from './russian-ui';
import { assertNoHorizontalOverflow, startIsolatedFakeServer } from './helpers';

async function join(page: Page, url: string, name: string) {
  await page.goto(url);
  const continueButton = page.getByRole('button', { name: 'Всё равно войти' });
  if (await continueButton.isVisible()) await continueButton.click();
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
}

// Value: protects=host and guest see configured quota values and zero/nonzero details; fails_when=metrics use defaults, hide from guests, or show a forecast for zero; no_claim=does not verify server arithmetic independently
test('host and guest see configured quota metrics', async ({ browser }) => {
  const server = await startIsolatedFakeServer({
    quotaCeilings: { staticRequests: 200, panoLoads: 100, mapLoads: 100 },
    initialQuota: { staticRequests: 0, panoLoads: 100, mapLoads: 20 },
  });
  const host = await ruPage(browser);
  const guest = await ruPage(browser);
  try {
    await join(host, server.hostUrl, 'Host');
    await join(guest, server.guestUrl, 'Guest');
    for (const page of [host, guest]) {
      await openLobbyDialog(page, 'Настройки партии');
      const staticButton = page.getByRole('button', { name: 'Static Street View' });
      await expect(staticButton).toHaveText('0%');
      await expect(staticButton).toHaveCSS('cursor', 'pointer');
      await expect(staticButton).toHaveAccessibleName('Static Street View: 0%');
      await staticButton.hover();
      const staticDetails = page.getByRole('region', { name: 'Static Street View' });
      await expect(staticDetails).toContainText('0 / 200');
      await expect(staticDetails).not.toContainText('сутки');
      await expect(staticDetails).not.toContainText('месяц');
      const pano = page.getByRole('button', { name: 'Dynamic Pano' });
      await expect(pano).toHaveText('100%');
      await expect(pano).toHaveAccessibleName('Dynamic Pano: 100%');
      await pano.hover();
      const panoDetails = page.getByRole('region', { name: 'Dynamic Pano' });
      await expect(panoDetails).toContainText('100 / 100');
      await expect(panoDetails).toContainText('сутки');
      await expect(panoDetails).toContainText('Лимит исчерпан');
      if (page === host) await page.screenshot({ path: '/tmp/geoaissr-quota-widget.png' });
      await expect(page.getByRole('button', { name: 'Maps JS' })).toHaveText('20%');
      await assertNoHorizontalOverflow(page);
    }
  } finally {
    await host.close();
    await guest.close();
    await server.stop();
  }
});

// Value: protects=keyboard focus, Escape, tap toggle and outside dismissal of quota details; fails_when=details cannot be opened or dismissed on these input paths; no_claim=does not emulate a physical touch device
test('quota details support keyboard and touch dismissal', async ({ browser }) => {
  const server = await startIsolatedFakeServer();
  const context = await ruContext(browser, {
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  try {
    await join(page, server.hostUrl, 'Host');
    await openLobbyDialog(page, 'Настройки партии');
    const button = page.getByRole('button', { name: 'Static Street View' });
    const details = page.getByRole('region', { name: 'Static Street View' });
    await button.focus();
    await expect(details).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(details).toHaveCount(0);
    await button.blur();
    await button.tap();
    await expect(details).toBeVisible();
    await button.tap();
    await expect(details).toHaveCount(0);
    await button.tap();
    await expect(details).toBeVisible();
    await page.getByRole('heading', { name: 'Настройки партии', exact: true }).tap();
    await expect(details).toHaveCount(0);
    await assertNoHorizontalOverflow(page);
  } finally {
    await context.close();
    await server.stop();
  }
});

for (const exceeded of [false, true]) {
  // Value: protects=visible quota details and stable dialog geometry; fails_when=details clip or change scrolling; no_claim=does not verify quota calculations
  test(`quota details preserve settings layout at the ${exceeded ? 'top' : 'bottom'}`, async ({
    browser,
  }) => {
    const server = await startIsolatedFakeServer({
      quotaCeilings: { staticRequests: 1000, panoLoads: 1000, mapLoads: 1000 },
      initialQuota: { staticRequests: 1, panoLoads: exceeded ? 1001 : 10, mapLoads: 1 },
    });
    const page = await ruPage(browser, { hasTouch: true });
    try {
      await join(page, server.hostUrl, 'Host');
      const dialog = await openLobbyDialog(page, 'Настройки партии');
      const body = dialog.locator('.body');
      const layout = () =>
        body.evaluate(({ scrollHeight, scrollTop, clientWidth }) => ({
          scrollHeight,
          scrollTop,
          clientWidth,
        }));
      for (const viewport of [
        { width: 1600, height: 900 },
        { width: 1280, height: 720 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(viewport);
        await body.evaluate((el, top) => {
          el.scrollTop = top ? 0 : el.scrollHeight;
        }, exceeded);
        const before = await layout();
        for (const [name, action] of [
          ['Dynamic Pano', 'hover'],
          ['Static Street View', 'focus'],
          ['Maps JS', 'tap'],
        ] as const) {
          const button = dialog.getByRole('button', { name });
          const details = dialog.getByRole('region', { name });
          await expect(button).toBeInViewport({ ratio: 1 });
          await button[action]();
          await expect(details).toBeInViewport({ ratio: 1 });
          expect(await layout()).toEqual(before);
          await page.keyboard.press('Escape');
          await expect(details).toHaveCount(0);
          expect(await layout()).toEqual(before);
          await page.mouse.move(0, 0);
          await button.blur();
        }
      }
    } finally {
      await page.close();
      await server.stop();
    }
  });
}
