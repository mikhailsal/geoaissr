import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { watchViewReports } from './view-reports';
import type { ClientViewState, ServerMessage } from '../../shared/protocol';
import { roundMapReady, startIsolatedFakeServer } from './helpers';
import { expectedTileRequests, readHdFrame, serveSyntheticTiles } from './nmpz-tiles';
import { closeLobbyDialog, openLobbyDialog, readyInLobby } from './lobby-navigation';

async function join(
  page: Page,
  url: string,
  name: string,
  layout: 'narrow' | 'desktop' = 'narrow',
): Promise<void> {
  await page.goto(url);
  const warning = page.getByRole('button', { name: 'Всё равно войти', exact: true });
  if (layout === 'narrow') await warning.click();
  else await expect(warning).toHaveCount(0);
  await expect(page.getByLabel('Ваше имя')).toBeVisible();
  await expect.poll(() => page.url()).not.toContain('#t=');
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
  const notice = page.getByRole('button', { name: 'Понятно', exact: true });
  if (await notice.isVisible()) await notice.click();
}

function still(page: Page) {
  return page.getByRole('img', { name: 'Общий кадр панорамы NMPZ' });
}

async function startNmpz(host: Page, guest: Page): Promise<void> {
  const settings = await openLobbyDialog(host, 'Настройки партии');
  const camera = settings.getByRole('group', { name: 'Режим панорамы' });
  const mode = camera.getByRole('checkbox', { name: 'NMPZ', exact: true });
  const movement = camera.getByRole('checkbox', { name: 'С движением', exact: true });
  const stationary = camera.getByRole('checkbox', { name: 'Без движения', exact: true });
  await expect(mode).toBeEnabled();
  await mode.check();
  await movement.uncheck();
  await expect(
    camera.getByText('Один кадр для всех, без движения, поворота и приближения.'),
  ).toBeVisible();
  await expect(movement).toBeEnabled();
  await movement.check();
  await mode.uncheck();
  await expect(movement).toBeChecked();
  await expect(mode).not.toBeChecked();
  await expect(camera.getByText(/^Можно перемещаться по улице/)).toBeVisible();
  await expect(stationary).toBeEnabled();
  await stationary.check();
  await movement.uncheck();
  await expect(stationary).toBeChecked();
  await expect(movement).not.toBeChecked();
  await expect(
    camera.getByText(/^Можно поворачивать и приближать панораму, но нельзя перемещаться/),
  ).toBeVisible();
  await mode.check();
  await stationary.uncheck();
  await expect(mode).toBeChecked();
  await closeLobbyDialog(settings);
  const readOnly = await openLobbyDialog(guest, 'Настройки партии');
  const guestCamera = readOnly.getByRole('group', { name: 'Режим панорамы' });
  const guestMode = guestCamera.getByRole('checkbox', { name: 'NMPZ', exact: true });
  await expect(guestMode).toBeChecked();
  for (const name of ['NMPZ', 'С движением', 'Без движения']) {
    await expect(guestCamera.getByRole('checkbox', { name, exact: true })).toBeDisabled();
  }
  await closeLobbyDialog(readOnly);
  await readyInLobby(host, guest);
  const start = host.getByRole('button', { name: 'Начать', exact: true });
  await expect(start).toBeEnabled();
  await start.click();
}

// Simulate a background tab without suppressing the HD renderer's animation frames.
async function simulateVisibility(page: Page, visible: boolean): Promise<void> {
  await page.evaluate((shown) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: !shown });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: shown ? 'visible' : 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, visible);
}

function watchViews(page: Page): ClientViewState[] {
  const views: ClientViewState[] = [];
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString()) as ServerMessage;
      if (message.type === 'state') views.push(message.view);
    });
  });
  return views;
}

async function guess(page: Page): Promise<void> {
  await roundMapReady(page);
  const map = page.getByTestId('fake-guess-map').locator('canvas');
  if (!(await map.isVisible()))
    await page.getByRole('button', { name: 'Карта', exact: true }).click();
  await expect(map).toBeVisible();
  await map.click();
  const confirm = page.getByRole('button', { name: 'Угадать', exact: true });
  await expect(confirm).toBeEnabled();
  await confirm.click();
}

async function finishAndAdvance(host: Page, guest: Page): Promise<void> {
  await guess(host);
  await expect(host.getByText(/Ответ принят/)).toBeVisible();
  await guess(guest);
  for (const page of [host, guest]) {
    await expect(page.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
  }
  await guest.getByRole('button', { name: 'Готов', exact: true }).click();
  const advance = host.getByRole('button', { name: 'Дальше', exact: true });
  await expect(advance).toBeEnabled();
  await advance.click();
}

async function expectStillOnly(page: Page, views: ClientViewState[], url: string): Promise<void> {
  const active = views.findLast((view) => view.active?.nmpzFrame?.url === url)?.active;
  expect(active).toBeDefined();
  expect(active).not.toHaveProperty('panoId');
  expect(active).not.toHaveProperty('fakeSceneIndex');
  const frame = active?.nmpzFrame;
  if (!frame) throw new Error('Missing active NMPZ frame');
  const { heading } = frame;
  expect(frame).toEqual({
    url,
    heading,
    width: 496,
    height: 279,
    displaySize: { width: 500, height: 690 },
  });
  const direction = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(heading / 45) % 8];
  const degrees = (Math.round(heading / 5) * 5) % 360;
  await expect(
    page.getByRole('img', { name: `Направление: ${direction ?? 'N'}, ${degrees}°` }),
  ).toBeVisible();
}

async function failAndWatchFirstStill(page: Page): Promise<string[]> {
  const urls: string[] = [];
  await page.route(
    (url) => url.pathname.startsWith('/thumb/'),
    async (route) => {
      urls.push(route.request().url());
      if (urls.length === 1) await route.abort();
      else await route.continue();
    },
  );
  return urls;
}

async function recoverStill(page: Page, urls: string[]): Promise<void> {
  await expect(
    page.getByRole('alert').filter({ hasText: 'Не удалось загрузить общий кадр' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Загрузить кадр снова' }).click();
  await expect.poll(() => urls.length).toBe(2);
  expect(urls[1]).toBe(urls[0]);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Не удалось загрузить общий кадр' }),
  ).toHaveCount(0);
}

async function expectViewportScaling(host: Page, guest: Page, src: string): Promise<void> {
  for (const [p, cssWidth] of [
    [host, '500px'],
    [guest, '360px'],
  ] as const) {
    await expect(still(p)).toHaveAttribute('src', src);
    await expect(still(p)).toHaveJSProperty('naturalWidth', 496);
    await expect(still(p)).toHaveJSProperty('naturalHeight', 279);
    await expect(still(p)).toHaveCSS('width', cssWidth);
    await expect(p.locator('.pano-root')).toHaveCount(0);
  }
  await guest.setViewportSize({ width: 240, height: 690 });
  await expect(still(guest)).toHaveCSS('width', '240px');
  await expect(still(guest)).toHaveAttribute('src', src);
  await host.setViewportSize({ width: 1440, height: 720 });
  await expect(still(host)).toHaveCSS('width', '1280px');
  await expect(still(host)).toHaveCSS('height', '720px');
  await expect(still(host)).toHaveAttribute('src', src);
  await expect(still(host)).toHaveJSProperty('naturalWidth', 496);
}

// Value: protects=host-only mode, shared image across DPRs, no panorama UI, no new image on resize;
// fails_when=room size uses CSS pixels or viewers can fetch a different camera; seam=real WS/HTTP and browser.
test('NMPZ shows one device-pixel frame to both browsers and keeps it fixed mid-round', async ({
  browser,
  page: host,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 2, shortRoundIntro: true });
  const guest = await ruPage(browser, {
    viewport: { width: 360, height: 690 },
    deviceScaleFactor: 2,
  });
  try {
    host.setDefaultTimeout(8_000);
    guest.setDefaultTimeout(8_000);
    await host.setViewportSize({ width: 500, height: 690 });
    const hostViews = watchViews(host);
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    const downloads = await failAndWatchFirstStill(guest);
    await startNmpz(host, guest);
    await recoverStill(guest, downloads);

    await expect(still(host)).toBeVisible({ timeout: 12_000 });
    await expect(still(guest)).toBeVisible({ timeout: 12_000 });
    const src = await still(host).getAttribute('src');
    expect(src).toMatch(/^\/thumb\//);
    const loadingCamera = hostViews.findLast(
      (view) => view.loading?.nmpzFrame?.url === src,
    )?.loading;
    expect(loadingCamera?.nmpzFrame).toBeDefined();
    expect(loadingCamera).not.toHaveProperty('panoId');
    await expectViewportScaling(host, guest, src ?? 'missing');

    // A fresh connection must restore the current still, not use its smaller viewport yet.
    const reconnected = watchViews(guest);
    const socketOpened = guest.waitForEvent('websocket');
    await guest.reload();
    const params = new URL((await socketOpened).url()).searchParams;
    expect(params.get('vw')).toBe('480');
    expect(params.get('vh')).toBe('1380');
    await expect(still(guest)).toBeVisible();
    await expect(still(guest)).toHaveAttribute('src', src ?? 'missing');
    await expect(still(guest)).toHaveJSProperty('naturalWidth', 496);
    await expect(still(guest)).toHaveCSS('width', '240px');
    await roundMapReady(guest);
    await expectStillOnly(guest, reconnected, src ?? 'missing');
    const reconnectFrame = reconnected.findLast((view) => view.active?.nmpzFrame?.url === src)
      ?.active?.nmpzFrame;
    expect(reconnectFrame).toEqual(loadingCamera?.nmpzFrame);
    await finishAndAdvance(host, guest);
    for (const page of [host, guest]) {
      await expect(still(page)).toBeVisible({ timeout: 12_000 });
      await expect(still(page)).not.toHaveAttribute('src', src ?? 'missing');
      await expect(still(page)).toHaveJSProperty('naturalWidth', 480);
      await expect(still(page)).toHaveJSProperty('naturalHeight', 270);
    }
    await expect(still(guest)).toHaveAttribute(
      'src',
      (await still(host).getAttribute('src')) ?? 'missing',
    );
    await expect(still(host)).toHaveCSS('width', '1280px');
    await expect(still(guest)).toHaveCSS('width', '240px');
  } finally {
    try {
      await guest.close();
    } finally {
      await server.stop();
    }
  }
});

// Value: protects=identical source requests and every rendered pixel across DPR, resize and reconnect;
// fails_when=CSS-only sizing, client-selected zoom or an upscaled JPEG substitutes for shared HD.
test('NMPZ projects identical synthetic HD tiles at 1x and 2x without reselecting on resize', async ({
  browser,
  page: host,
}) => {
  const server = await startIsolatedFakeServer({
    rounds: 2,
    shortRoundIntro: true,
    nmpzTiles: true,
  });
  const guest = await ruPage(browser, {
    viewport: { width: 640, height: 400 },
    deviceScaleFactor: 2,
  });
  try {
    await host.setViewportSize({ width: 1920, height: 900 });
    const hostViews = watchViews(host);
    const guestViews = watchViews(guest);
    const reports = watchViewReports(host);
    const hiddenReports = watchViewReports(guest);
    const hostRequests = await serveSyntheticTiles(host);
    const guestRequests = await serveSyntheticTiles(guest);
    await join(host, server.hostUrl, 'Оля', 'desktop');
    await join(guest, server.guestUrl, 'Дима');
    await simulateVisibility(guest, false);
    await startNmpz(host, guest);
    const original = await readHdFrame(host, 1600);
    expect(await readHdFrame(guest, 640)).toBe(original);
    const frame = hostViews.findLast((v) => v.active?.nmpzFrame)?.active?.nmpzFrame;
    if (!frame) throw new Error('Missing active frame');
    expect(guestViews.findLast((v) => v.active?.nmpzFrame)?.active?.nmpzFrame).toEqual(frame);
    const expected = expectedTileRequests(frame);
    expect([...hostRequests].sort()).toEqual(expected);
    expect([...guestRequests].sort()).toEqual(expected);

    await guest.setViewportSize({ width: 480, height: 400 });
    await host.setViewportSize({ width: 2240, height: 1170 });
    expect(await readHdFrame(guest, 480)).toBe(original);
    expect(await readHdFrame(host, 2080)).toBe(original);
    expect(guestRequests).toHaveLength(expected.length);
    expect(hostRequests).toHaveLength(expected.length);
    // The synthetic HD projection above is the actual renderer, not a fake loading ack.
    await expect
      .poll(() => reports)
      .toEqual([{ phase: 'ROUND_ACTIVE', heading: frame.heading, pitch: 0, horizontalFov: 90 }]);

    // The guest also loaded and drew the HD tiles, but has not seen them yet.
    expect(hiddenReports).toEqual([]);
    await simulateVisibility(guest, true);
    await expect.poll(() => hiddenReports).toEqual(reports);

    guestRequests.length = 0;
    await guest.reload();
    await roundMapReady(guest);
    expect(await readHdFrame(guest, 480)).toBe(original);
    expect([...guestRequests].sort()).toEqual(expected);
  } finally {
    try {
      await guest.close();
    } finally {
      await server.stop();
    }
  }
});
