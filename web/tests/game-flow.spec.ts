import { readyInLobby, expectLobbyPlayers } from './lobby-navigation';
// Value: protects=bot card zoom preview loads fullUrl with responsive CSS limits and broken thumb suppresses zoom; fails_when=zoomed preview ignores fullUrl or CSS sizing regresses or broken thumb still renders button; why_new=game-flow verified thumb presence but omitted CSS constraints, full-res naturalWidth, and broken thumb fallback; seam=none; no_claim=does not assert visual image canvas pixels or network disconnection timing
import { expect, type Page } from '@playwright/test';
import { test, ruContext } from './russian-ui';
import {
  assertAxeClean,
  assertNoHorizontalOverflow,
  closeRoundMenu,
  openRoundMenu,
  roundMapReady,
  startIsolatedFakeServer,
  trackMapLoadedMessages,
  type StartedFakeApp,
} from './helpers';

import { assertLocationLinks } from './location-links';
import { assertReplayDesktopHeader, assertReplayMobileControls } from './replay-layout';
import { clickAnswerMarker } from './statistics-map';

let server: StartedFakeApp | undefined;

function getServer(): StartedFakeApp {
  if (!server) throw new Error('E2E server was not initialized');
  return server;
}

test.beforeAll(async () => {
  // This journey checks controls and match transitions, not the duration of the intro audio.
  server = await startIsolatedFakeServer({ seedBot: true, rounds: 2, shortRoundIntro: true });
});

test.afterAll(async () => {
  await server?.stop();
});

async function joinPlayer(page: Page, nick: string): Promise<void> {
  await expect(page.getByLabel('Ваше имя')).toBeVisible();
  await expect.poll(() => page.url()).not.toContain('#t=');
  await page.getByLabel('Ваше имя').fill(nick);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
  const notice = page.getByRole('button', { name: 'Понятно', exact: true });
  if (await notice.isVisible()) await notice.click();
}

async function assertInviteHeader(page: Page): Promise<void> {
  const invite = page.getByRole('button', { name: /^(Скопировать приглашение|Скопировано)$/ });
  await expect(invite).toHaveCount(1);
  await expect(page.locator('.host-menu-bar .copy-btn')).toBeVisible();
  await expect(page.locator('.host-menu-bar .copy-btn')).toHaveCount(1);
}

async function assertInviteViewports(page: Page): Promise<void> {
  await assertInviteBounds(page, 375, 667);
  await assertInviteBounds(page, 1280, 720);
}

async function assertInviteBounds(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await assertInviteHeader(page);
  const box = await page.locator('.host-menu-bar .copy-btn').boundingBox();
  expect(box).not.toBeNull();
  if (!box) throw new Error('Invite button has no bounding box');
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
  await assertNoHorizontalOverflow(page);
}

async function assertHostMenu(page: Page): Promise<void> {
  const menu = page.getByRole('button', { name: 'Меню хоста' });
  await expect(menu).toBeVisible();
  await menu.click();
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await expect(page.getByRole('menuitem', { name: 'Завершить партию' })).toBeVisible();
  await menu.click();
}

async function placePinOnFakeMap(page: Page, offsetX: number, offsetY: number): Promise<void> {
  const canvas = page.getByTestId('fake-guess-map').locator('canvas');
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveCSS('cursor', 'crosshair');
  // Hover expands the dock with a CSS transition; measure only once its size has settled.
  await canvas.hover();
  let box = await canvas.boundingBox();
  await expect
    .poll(async () => {
      const prev = box;
      box = await canvas.boundingBox();
      return (
        prev !== null && box !== null && prev.width === box.width && prev.height === box.height
      );
    })
    .toBe(true);
  expect(box).toBeTruthy();
  if (box) {
    await page.mouse.click(box.x + offsetX, box.y + offsetY);
  }
  await expect(page.getByRole('button', { name: 'Угадать' })).toBeEnabled();
}

// protects=round results links, open host menu and target marker on a phone; fails_when=links overlap the menu or map, or the marker stops opening the answer panorama; why_new=the earlier journey only checked the invite and menu; seam=none; no_claim=the popup response is local, not a live panorama check
async function assertResultsMenuClear(page: Page, width: number, height: number): Promise<void> {
  const mapPane = page.getByRole('region', { name: 'Карта результатов' });
  const canvas = mapPane.getByTestId('offline-results-map').locator('canvas');
  await page.setViewportSize({ width, height });
  await assertLocationLinks(mapPane, 55.7558, 37.6173);
  const menu = mapPane.getByRole('button', { name: 'Меню хоста' });
  await menu.click();
  await expect(mapPane.getByRole('menuitem', { name: 'Завершить партию' })).toBeVisible();
  const menuBox = await mapPane.getByRole('menu').boundingBox();
  if (!menuBox) throw new Error('The results menu is missing');
  const mapBox = await canvas.boundingBox();
  if (!mapBox) throw new Error('The results map is missing');
  for (const link of await mapPane.getByRole('link').all()) {
    const box = await link.boundingBox();
    if (!box) throw new Error('A location link is missing');
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(mapBox.y);
    expect(box.y).toBeGreaterThanOrEqual(menuBox.y + menuBox.height);
  }
  await menu.click();
}

async function assertShortResultsConfirmation(page: Page): Promise<void> {
  await page.setViewportSize({ width: 900, height: 361 });
  const mapPane = page.getByRole('region', { name: 'Карта результатов' });
  const menu = mapPane.getByRole('button', { name: 'Меню хоста' });
  await menu.click();
  await mapPane.getByRole('menuitem', { name: 'Завершить партию' }).click();
  const canvas = await mapPane.locator('canvas').boundingBox();
  if (!canvas) throw new Error('The results map is missing during confirmation');
  expect(canvas.height).toBeGreaterThanOrEqual(160);
  await mapPane.getByRole('button', { name: 'Отмена', exact: true }).click();
  await menu.click();
}

async function assertMobileResultLinks(page: Page): Promise<void> {
  await assertShortResultsConfirmation(page);
  await assertResultsMenuClear(page, 932, 430);
  await assertResultsMenuClear(page, 375, 667);
  const canvas = page.getByTestId('offline-results-map').locator('canvas');
  const panorama = 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=55.7558,37.6173';
  await page.context().route(panorama, (route) => route.fulfill({ body: 'Panorama' }));
  const [popup] = await Promise.all([page.waitForEvent('popup'), clickAnswerMarker(canvas)]);
  await expect(popup).toHaveURL(panorama);
  await popup.close();
  // A short, wide results screen keeps a usable map independent of the score table height.
  await page.setViewportSize({ width: 1000, height: 300 });
  const shortMap = await canvas.boundingBox();
  if (!shortMap) throw new Error('The short results map is missing');
  expect(shortMap.height).toBeGreaterThanOrEqual(160);
  expect(shortMap.height).toBeLessThanOrEqual(200);
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function playRoundOne(hostPage: Page, guestPage: Page): Promise<void> {
  await expect(hostPage.getByTestId('fake-guess-map')).toBeVisible({ timeout: 12_000 });
  await expect(guestPage.getByTestId('fake-guess-map')).toBeVisible({ timeout: 12_000 });
  await assertAxeClean(hostPage, 'Round');
  await assertNoHorizontalOverflow(hostPage);
  await assertNoHorizontalOverflow(guestPage);
  // A round keeps the invitation and the host's actions behind one menu button.
  await Promise.all([openRoundMenu(hostPage), openRoundMenu(guestPage)]);
  await Promise.all([assertInviteHeader(hostPage), assertInviteHeader(guestPage)]);
  await expect(hostPage.getByRole('menuitem')).toHaveCount(1);
  await expect(hostPage.getByRole('menuitem', { name: 'Завершить партию' })).toBeVisible();
  await expect(guestPage.getByRole('menuitem')).toHaveCount(0);
  await assertInviteViewports(hostPage);
  await Promise.all([closeRoundMenu(hostPage), closeRoundMenu(guestPage)]);
  await assertRoundMenuEdges(hostPage);

  await placePinOnFakeMap(hostPage, 140, 110);
  await hostPage.keyboard.press('Enter');
  await expect(hostPage.getByText(/Ответ принят/)).toBeVisible();
  // The guest's screen is narrow: it hides the names, and the mark alone says who has answered.
  const guestRail = guestPage.getByRole('complementary', { name: 'Участники раунда' });
  await expect(guestRail.locator('.row', { hasText: 'Оля' }).locator('.mark')).toBeVisible();
  await expect(guestRail.locator('.row', { hasText: 'Дима' })).toHaveCount(1);
  await expect(guestRail.locator('.row', { hasText: 'Дима' }).locator('.mark')).toHaveCount(0);

  await placePinOnFakeMap(guestPage, 160, 120);
  await guestPage.getByRole('button', { name: 'Угадать' }).click();

  await expect(hostPage.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
  await expect(guestPage.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
  await hostPage.keyboard.press('Space');
  await assertAxeClean(hostPage, 'RoundResults');
  await assertNoHorizontalOverflow(hostPage);
  await Promise.all([assertInviteHeader(hostPage), assertInviteHeader(guestPage)]);
  await assertHostMenu(hostPage);
  await assertInviteViewports(hostPage);

  await assertMobileResultLinks(hostPage);
  await assertLocationLinks(
    guestPage.getByRole('region', { name: 'Карта результатов' }),
    55.7558,
    37.6173,
  );
  await assertBotCardInteractions(hostPage);
}

/** The round menu beside a pinned map and on a phone held sideways. */
async function assertRoundMenuEdges(page: Page): Promise<void> {
  const trigger = page.locator('.host-menu-bar.collapsed .menu-trigger');
  const pin = page.locator('.map-dock button[aria-pressed]');
  // Escape closes the menu alone: the map keeps its pinned size until the next Escape.
  await page.keyboard.press('KeyM');
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await openRoundMenu(page);
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(pin).toHaveAttribute('aria-pressed', 'false');

  // A phone held sideways: the map opened over the menu closes first, and the menu stays.
  await page.setViewportSize({ width: 667, height: 331 });
  const dock = page.locator('.map-dock');
  await openRoundMenu(page);
  await page.keyboard.press('KeyM');
  await expect(dock).toHaveClass(/mobile-open/);
  await page.keyboard.press('Escape');
  await expect(dock).not.toHaveClass(/mobile-open/);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  // The menu scrolls inside the screen, down to the confirmation.
  await page.getByRole('menuitem', { name: 'Завершить партию' }).click();
  await expect(page.getByRole('button', { name: 'Завершить', exact: true })).toBeInViewport({
    ratio: 1,
  });
  expect(await page.locator('.round-stage').evaluate((stage) => stage.scrollTop)).toBe(0);
  // M must move focus off the destructive confirmation before Enter can activate it (#85).
  const confirm = page.getByRole('button', { name: 'Завершить', exact: true });
  await confirm.focus();
  await expect(confirm).toBeFocused();
  await page.keyboard.press('KeyM');
  await expect(dock).toHaveClass(/mobile-open/);
  await page.keyboard.press('Enter');
  await expect(dock).toBeFocused();
  // Even an explicit focus request cannot reach the covered menu.
  await trigger.focus();
  await expect(dock).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeFocused();
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  await closeRoundMenu(page);

  const openMap = page.getByRole('button', { name: 'Карта', exact: true });
  await openMap.click();
  await expect(dock).toBeFocused();
  await page.getByRole('button', { name: 'Скрыть карту' }).click();
  await expect(openMap).toBeFocused();
  await page.keyboard.press('KeyM');
  await expect(dock).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(dock).not.toHaveClass(/mobile-open/);
  await trigger.focus();
  await expect(trigger).toBeFocused();
}

async function assertBotCardInteractions(hostPage: Page): Promise<void> {
  const whyBtn = hostPage.getByRole('button', { name: 'почему?' }).first();
  await whyBtn.click();
  await expect(hostPage.locator('.bot-card')).toBeVisible();
  await hostPage.getByRole('button', { name: /Ход за ходом/ }).click();
  // All four start frames (N, E, S, W) are shown, not only the first one.
  expect(await hostPage.locator('.bot-card .frame-btn').count()).toBeGreaterThanOrEqual(4);
  const firstThumb = hostPage.locator('.bot-card .frame-btn').first();
  await firstThumb.click();
  const zoomedImg = hostPage.locator('.zoomed-preview img');
  await expect(zoomedImg).toBeVisible();
  expect(await zoomedImg.getAttribute('src')).toMatch(/^\/thumb\//);
  const preview = hostPage.getByRole('dialog', { name: 'Снимок бота' });
  await expect(preview).toBeVisible();
  const bounds = await preview.boundingBox();
  if (!bounds) throw new Error('Snapshot dialog has no bounds');
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(hostPage.viewportSize()?.height ?? 720);
  await expect(zoomedImg).toHaveCSS('max-width', '100%');
  await expect(zoomedImg).toHaveCSS('object-fit', 'contain');
  await expect(async () => {
    const nw = await zoomedImg.evaluate((img: HTMLImageElement) => img.naturalWidth);
    expect(nw).toBeGreaterThan(160);
  }).toPass();
  // When the full-res zoomed image errors, it falls back to the 160px thumbUrl.
  const fullSrc = await zoomedImg.getAttribute('src');
  const thumbSrc = await firstThumb.locator('img').getAttribute('src');
  expect(fullSrc).not.toBe(thumbSrc);
  await zoomedImg.dispatchEvent('error');
  await expect(zoomedImg).toBeVisible();
  expect(await zoomedImg.getAttribute('src')).toBe(thumbSrc);
  await hostPage.getByRole('button', { name: 'Закрыть снимок' }).click();
  await expect(zoomedImg).toHaveCount(0);

  const secondThumb = hostPage.locator('.bot-card .frame-btn').nth(1);
  await secondThumb.locator('img').dispatchEvent('error');
  await expect(secondThumb).toHaveText('Кадр недоступен');
  await expect(secondThumb).toBeDisabled();
  await expect(hostPage.locator('.zoomed-preview')).toHaveCount(0);

  await hostPage.keyboard.press('Escape');
  await expect(hostPage.locator('.bot-card')).toHaveCount(0);
  await expect(whyBtn).toBeFocused();
}

async function playRoundTwoAndFinal(hostPage: Page, guestPage: Page): Promise<void> {
  await expect(hostPage.locator('header').getByText('раунд 2 из 2')).toBeVisible({
    timeout: 12_000,
  });
  await expect(hostPage.getByTestId('fake-guess-map')).toBeVisible({ timeout: 12_000 });
  await expect(guestPage.getByTestId('fake-guess-map')).toBeVisible({ timeout: 12_000 });

  await roundMapReady(hostPage);
  await hostPage.keyboard.press('KeyM');
  await Promise.all([
    placePinOnFakeMap(hostPage, 140, 120),
    placePinOnFakeMap(guestPage, 130, 100),
  ]);
  await Promise.all([
    hostPage.getByRole('button', { name: 'Угадать' }).click(),
    guestPage.getByRole('button', { name: 'Угадать' }).click(),
  ]);

  await expect(hostPage.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
  await assertLocationLinks(
    hostPage.getByRole('region', { name: 'Карта результатов' }),
    48.8566,
    2.3522,
  );
  // The guest has not pressed «Готов»: the host is asked first and may go on anyway.
  await hostPage.getByRole('button', { name: 'К итогам' }).click();
  await hostPage.getByRole('dialog').getByRole('checkbox', { name: 'Я уверен' }).check();
  await hostPage.getByRole('dialog').getByRole('button', { name: 'Запускать' }).click();

  await expect(hostPage.getByRole('button', { name: 'В лобби', exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await assertAxeClean(hostPage, 'Final');
  await assertNoHorizontalOverflow(hostPage);
  await Promise.all([assertInviteHeader(hostPage), assertInviteHeader(guestPage)]);
  await expect(hostPage.getByRole('button', { name: 'Меню хоста' })).toHaveCount(0);
  await assertInviteViewports(hostPage);
  // The final screen replays every round: map, pins and per-player answers, as in statistics.
  const replay = hostPage.getByRole('region', { name: 'Разбор партии' });
  await expect(replay).toBeVisible();
  await expect(replay.getByTestId('offline-results-map')).toBeVisible();
  await expect(replay.locator('.center-crosshair')).toHaveCount(0);
  const first = replay.getByRole('button', { name: /Раунд 1/ });
  const second = replay.getByRole('button', { name: /Раунд 2/ });
  await expect(first).toBeVisible();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await hostPage.emulateMedia({ reducedMotion: 'reduce' });
  await second.hover();
  const hoverColor = await second.evaluate((node) => getComputedStyle(node).backgroundColor);
  await expect(first).not.toHaveCSS('background-color', hoverColor);
  await hostPage.emulateMedia({ reducedMotion: null });
  const header = replay.locator('header');
  const headerBox = await header.boundingBox();
  if (!headerBox) throw new Error('The replay header is missing');
  expect(headerBox.height).toBeLessThanOrEqual(120);
  await assertReplayDesktopHeader(replay);
  await second.click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(header.getByText('Франция', { exact: true })).toBeVisible();
  await expect(header.getByText('Франция', { exact: true }).locator('img')).toHaveAttribute(
    'src',
    /\/fr[.-]/,
  );
  await assertLocationLinks(replay, 48.8566, 2.3522);
  await hostPage.setViewportSize({ width: 375, height: 667 });
  await assertReplayMobileControls(replay, 375);
  await hostPage.setViewportSize({ width: 1280, height: 720 });
  const answer = replay.getByRole('button', { name: /Дима/ });
  await answer.click();
  await expect(answer).toHaveAttribute('aria-pressed', 'true');
  await expect(replay.locator('.explanation')).toHaveCount(0);
}

// protects=single header invitation in each phase, host menu actions, clipboard and responsive bounds in each phase; fails_when=duplicates, missing controls, incorrect clipboard or overflow occur; why_new=the match journey did not cover invite behavior across phases or viewport sizes; seam=none; no_claim=does not cover every viewport or operating-system clipboard implementation
test('full 2-round match satisfies T53 map telemetry, axe WCAG AA, and BotCard/Space/Esc flows', async ({
  browser,
}) => {
  const hostCtx = await ruContext(browser, {
    viewport: { width: 1280, height: 720 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const guestCtx = await ruContext(browser, {
    viewport: { width: 1024, height: 640 },
  });
  const hostPage = await hostCtx.newPage();
  const guestPage = await guestCtx.newPage();

  const srv = getServer();
  const hostMaps = trackMapLoadedMessages(hostPage);
  const guestMaps = trackMapLoadedMessages(guestPage);

  try {
    await Promise.all([hostPage.goto(srv.hostUrl), guestPage.goto(srv.guestUrl)]);
    await expect(hostPage.getByLabel('Ваше имя')).toBeVisible();
    await assertAxeClean(hostPage, 'Join');
    await assertNoHorizontalOverflow(hostPage);
    await joinPlayer(hostPage, 'Оля');

    await expectLobbyPlayers(hostPage, 1);
    await assertAxeClean(hostPage, 'Lobby');
    await assertNoHorizontalOverflow(hostPage);

    await expect(hostPage.getByRole('button', { name: 'Меню хоста' })).toHaveCount(0);
    await assertInviteViewports(hostPage);
    await hostPage.getByRole('button', { name: 'Скопировать приглашение' }).click();
    await expect(hostPage.getByText('Скопировано', { exact: true }).first()).toBeVisible();
    expect(await hostPage.evaluate(() => navigator.clipboard.readText())).toBe(srv.guestUrl);

    await joinPlayer(guestPage, 'Дима');
    await expectLobbyPlayers(hostPage, 2);
    await assertInviteHeader(guestPage);

    await readyInLobby(hostPage, guestPage);
    await hostPage.getByRole('button', { name: 'Начать' }).click();
    await playRoundOne(hostPage, guestPage);

    await hostPage.getByRole('button', { name: 'Дальше' }).click();
    await hostPage.getByRole('dialog').getByRole('checkbox', { name: 'Я уверен' }).check();
    await hostPage.getByRole('dialog').getByRole('button', { name: 'Запускать' }).click();
    await playRoundTwoAndFinal(hostPage, guestPage);

    expect(hostMaps.getCount()).toBeLessThanOrEqual(2);
    expect(guestMaps.getCount()).toBeLessThanOrEqual(2);

    await hostPage.getByRole('button', { name: 'В лобби', exact: true }).click();
    await expect(
      hostPage.getByRole('button', { name: 'Настройки партии', exact: true }),
    ).toBeVisible({
      timeout: 10_000,
    });
    await expectLobbyPlayers(hostPage, 2);
    await hostPage.getByRole('button', { name: 'Начать', exact: true }).click();
    const warning = hostPage.getByRole('dialog', { name: 'Не все готовы' });
    const start = warning.getByRole('button', { name: 'Начать', exact: true });
    await expect(start).toBeDisabled();
    await warning.getByRole('checkbox', { name: 'Я уверен' }).check();
    await expect(start).toBeEnabled();
    await start.click();
    await expect(guestPage.locator('header').getByText('раунд 1 из 2')).toBeVisible({
      timeout: 12_000,
    });
  } finally {
    await Promise.all([hostCtx.close(), guestCtx.close()]);
  }
});
