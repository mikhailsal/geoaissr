import { expect, test, type Page } from '@playwright/test';
import type { ClientViewState, ServerMessage } from '../../shared/protocol';
import { roundMapReady, startIsolatedFakeServer } from './helpers';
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

function still(page: Page) {
  return page.getByRole('img', { name: 'Общий кадр панорамы NMPZ' });
}

async function startNmpz(host: Page, guest: Page): Promise<void> {
  const settings = await openLobbyDialog(host, 'Настройки партии');
  const mode = settings.getByRole('checkbox', { name: /^NMPZ/ });
  const movement = settings.getByRole('checkbox', { name: 'Движение по панораме' });
  await expect(mode).toBeEnabled();
  await mode.check();
  await expect(movement).toBeDisabled();
  await mode.uncheck();
  await expect(movement).toBeEnabled();
  await mode.check();
  await closeLobbyDialog(settings);
  const readOnly = await openLobbyDialog(guest, 'Настройки партии');
  const guestMode = readOnly.getByRole('checkbox', { name: /^NMPZ/ });
  await expect(guestMode).toBeChecked();
  await expect(guestMode).toBeDisabled();
  await closeLobbyDialog(readOnly);
  await readyInLobby(host, guest);
  const start = host.getByRole('button', { name: 'Начать', exact: true });
  await expect(start).toBeEnabled();
  await start.click();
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
  expect(frame).toEqual({ url, heading, width: 496, height: 279 });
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

// Value: protects=host-only mode, shared image across DPRs, no panorama UI, no new image on resize;
// fails_when=room size uses CSS pixels or viewers can fetch a different camera; seam=real WS/HTTP and browser.
test('NMPZ shows one device-pixel frame to both browsers and keeps it fixed mid-round', async ({
  browser,
  page: host,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 2, shortRoundIntro: true });
  const guest = await browser.newPage({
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
    for (const [p, cssWidth] of [
      [host, '496px'],
      [guest, '248px'],
    ] as const) {
      await expect(still(p)).toHaveAttribute('src', src ?? 'missing');
      await expect(still(p)).toHaveJSProperty('naturalWidth', 496);
      await expect(still(p)).toHaveJSProperty('naturalHeight', 279);
      await expect(still(p)).toHaveCSS('width', cssWidth);
      await expect(p.locator('.pano-root')).toHaveCount(0);
    }
    await guest.setViewportSize({ width: 240, height: 690 });
    await expect(still(guest)).toHaveCSS('width', '240px');
    await expect(still(guest)).toHaveAttribute('src', src ?? 'missing');
    await expect(still(host)).toHaveCSS('width', '496px');

    // A fresh connection must restore the current still, not use its smaller viewport yet.
    const reconnected = watchViews(guest);
    const socketOpened = guest.waitForEvent('websocket');
    await guest.reload();
    const params = new URL((await socketOpened).url()).searchParams;
    expect(params.get('vw')).toBe('480');
    expect(params.get('vh')).toBe('360');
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
  } finally {
    try {
      await guest.close();
    } finally {
      await server.stop();
    }
  }
});
