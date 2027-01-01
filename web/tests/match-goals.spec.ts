import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { russianFormat } from '../src/i18n/format';
import { roundMapReady, startIsolatedFakeServer, type StartedFakeApp } from './helpers';
import {
  closeLobbyDialog,
  expectLobbyPlayers,
  openLobbyDialog,
  readyInLobby,
} from './lobby-navigation';
import { showFinal, submitAt } from './results-fixture';
import { capture } from './results-screens';
import { openRoundRoster } from './round-roster';
import { countRoundRows } from './round-density';

const { formatNumber } = russianFormat;

const moscow = { lat: 55.7558, lng: 37.6173 };
const paris = { lat: 48.8566, lng: 2.3522 };
// Far enough from both fake targets to score exactly zero on the world map.
const miss = { lat: -55, lng: -145 };

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

async function start(
  app: StartedFakeApp,
  host: Page,
  guest: Page,
  mode: 'damage' | 'score',
): Promise<void> {
  await submitAt(host, [moscow, paris]);
  await submitAt(guest, [mode === 'score' ? moscow : miss, miss]);
  await join(host, app.hostUrl, 'Оля');
  await join(guest, app.guestUrl, 'Дима');
  await expectLobbyPlayers(host, 2);
  const settings = await openLobbyDialog(host, 'Настройки партии');
  const viewer = await openLobbyDialog(guest, 'Настройки партии');
  const condition = settings.getByTestId('win-condition');
  await expect(condition).toHaveValue('rounds');
  await condition.selectOption(mode);
  await expect(viewer.getByTestId('win-condition')).toHaveValue(mode);
  await expect(settings.getByTestId('rounds')).toHaveCount(0);
  const id = mode === 'score' ? 'score-target' : 'starting-health';
  if (mode === 'damage') {
    await expect(settings.getByTestId(id)).toHaveValue('10000');
    await expect(viewer.getByTestId(id)).toHaveValue('10000');
  }
  const target = mode === 'score' ? '5000' : '7500';
  await settings.getByTestId(id).fill(target);
  await settings.getByTestId(id).press('Tab');
  await expect(viewer.getByTestId(id)).toHaveValue(target);
  await expect(viewer.getByTestId(id)).toBeDisabled();
  if (mode === 'damage') {
    await condition.evaluate((el) => {
      el.scrollIntoView({ block: 'center' });
    });
    await capture(host, 'damage-settings');
    await settings.getByText('Дополнительные правила', { exact: true }).click();
    await expect(settings.getByRole('checkbox', { name: 'Рост очков по раундам' })).toBeChecked();
  }
  await closeLobbyDialog(viewer);
  await closeLobbyDialog(settings);
  await readyInLobby(host, guest);
  await host.getByRole('button', { name: 'Начать', exact: true }).click();
  await roundMapReady(host);
}

async function guess(page: Page): Promise<void> {
  await roundMapReady(page);
  const map = page.getByTestId('fake-guess-map').locator('canvas');
  await map.click({ position: { x: 80, y: 80 } });
  await page.getByRole('button', { name: 'Угадать', exact: true }).click();
}

async function nextRound(host: Page, guest: Page): Promise<void> {
  await guest.getByRole('button', { name: 'Готов', exact: true }).click();
  await expect(host.getByText('Готовы: 1 из 1', { exact: true })).toBeVisible();
  await host.getByRole('button', { name: 'Дальше', exact: true }).click();
  await roundMapReady(host);
}

// The dormant fixed length is one round: a tie at the target must override that ending.
test('score waits for both answers and breaks a tie in an extra round', async ({
  page: host,
  browser,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  const guest = await ruPage(browser);
  try {
    await start(app, host, guest, 'score');
    await expect(host.getByTestId('live-goal')).toContainText(`До ${formatNumber(5000)} очков`);
    await guess(host);
    await guess(guest);
    await expect(host.getByText('У лидеров поровну — игра продолжается')).toBeVisible();
    for (const name of ['Оля', 'Дима']) {
      await expect(host.getByRole('row').filter({ hasText: name })).toContainText(
        formatNumber(5000),
      );
    }
    await nextRound(host, guest);
    await guess(host);
    await guess(guest);
    await showFinal(host, guest);
    await expect(host.locator('.winner-line')).toHaveText('Победил: Оля');
    await expect(host.locator('.winner strong')).toContainText(formatNumber(10_000));
  } finally {
    await guest.close();
    await app.stop();
  }
});

function hp(page: Page, name: string) {
  return page.getByRole('row').filter({ hasText: name }).getByTestId('damage-result');
}

async function expectFirstHit(page: Page): Promise<void> {
  await expect(hp(page, 'Оля')).toHaveText(`${formatNumber(7500)} HP`);
  const hit = hp(page, 'Дима');
  await expect(hit.getByText(`${formatNumber(2500)} HP`, { exact: true })).toBeVisible();
  await expect(hit.getByText(`−${formatNumber(5000)} HP`, { exact: true })).toBeVisible();
}

async function expectBothRowsInView(page: Page): Promise<void> {
  const scroll = page.locator('#round-results-panel .table-scroll');
  await expect(scroll).toHaveJSProperty('scrollTop', 0);
  const header = scroll.getByRole('columnheader', { name: 'Участник' });
  const bottom = await header.evaluate((el) => el.getBoundingClientRect().bottom);
  const first = page.getByRole('row').filter({ hasText: 'Оля' });
  // IntersectionObserver alone does not detect a sticky header covering a row.
  for (const part of [first.locator('.avatar'), first.getByRole('button', { name: 'Оля' })]) {
    expect(await part.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(
      bottom,
    );
  }
  await expect(hp(page, 'Дима')).toBeInViewport({ ratio: 1 });
}

// Hold only the delayed trail. The regular capture helper finishes CSS animations,
// which would hide the difference between the old and new HP in this screenshot.
async function captureHit(host: Page): Promise<void> {
  const bar = hp(host, 'Дима').locator('.health-bar');
  await expect
    .poll(() =>
      bar.evaluate((track) => {
        const trail = track.querySelector('.trail')?.getBoundingClientRect().width;
        const fill = track.querySelector('.fill')?.getBoundingClientRect().width;
        return trail !== undefined && fill !== undefined && trail > fill * 2;
      }),
    )
    .toBe(true);
  await host.evaluate(() => document.fonts.ready.then(() => true));
  await expectBothRowsInView(host);
  await bar.scrollIntoViewIfNeeded();
  await expectBothRowsInView(host);
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request') return;
  await host.screenshot({ path: 'test-results/room-screens/damage-result.png' });
}

test('damage survives a refresh, clamps lethal loss and replays the earlier HP', async ({
  page: host,
  browser,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  const guest = await ruPage(browser, { reducedMotion: 'reduce' });
  try {
    await start(app, host, guest, 'damage');
    await expect(host.getByTestId('live-goal')).toContainText(`${formatNumber(7500)} HP`);
    const pause = await host.addStyleTag({
      content: '[data-testid="damage-result"] .trail { animation-play-state: paused !important; }',
    });
    await guess(host);
    await guess(guest);
    await expectFirstHit(host);
    await expect(host.getByText('В борьбе за победу: 2 из 2', { exact: true })).toBeVisible();
    await captureHit(host);
    await pause.evaluate((style) => {
      style.parentNode?.removeChild(style);
    });
    await expectFirstHit(guest);
    await expect(hp(guest, 'Дима').locator('.trail')).toHaveCSS('animation-name', 'none');
    await guest.reload();
    await expectFirstHit(guest);
    await nextRound(host, guest);
    await roundMapReady(guest);
    await expect(guest.getByTestId('live-goal')).toContainText(`${formatNumber(2500)} HP`);
    const bars = guest.getByTestId('live-health');
    await expect(bars).toHaveCount(2);
    for (const health of [7500, 2500]) {
      const rail = bars.filter({ hasText: `${formatNumber(health)} HP` });
      await expect(rail.locator('.health-bar')).toBeVisible();
    }
    await capture(guest, 'damage-play');
    await guess(host);
    await guess(guest);
    const knockout = hp(host, 'Дима');
    await expect(knockout).toContainText('Нокаут · Р2');
    await expect(knockout.getByText('0 HP', { exact: true })).toBeVisible();
    await expect(knockout.getByText(`−${formatNumber(2500)} HP`, { exact: true })).toBeVisible();
    await expect(host.getByText('Победитель: Оля', { exact: true })).toBeVisible();
    await expectBothRowsInView(host);
    await showFinal(host, guest);
    await expect(host.locator('.winner-line')).toHaveText('Победил: Оля');
    await expect(host.locator('.winner strong')).toContainText(`${formatNumber(7500)} HP`);
    await capture(host, 'damage-final');
    const replay = host.getByRole('region', { name: 'Разбор партии' });
    await replay.getByRole('button', { name: /^Раунд 1/ }).click();
    const answer = replay.locator('.answer').filter({ hasText: 'Дима' });
    await expect(answer).toContainText(`${formatNumber(2500)} HP`);
    await replay.getByRole('button', { name: /^Раунд 2/ }).click();
    await expect(answer).toContainText('Нокаут');
  } finally {
    await guest.close();
    await app.stop();
  }
});

for (const [width, height, minimum] of [
  [1280, 720, 4],
  [1366, 768, 4],
  [1600, 900, 5],
  [1920, 1080, 7],
] as const) {
  test(`whole results at ${width}×${height}: HP minimum and more without damage`, async ({
    page,
    context,
  }) => {
    const app = await startIsolatedFakeServer({ rounds: 2 });
    try {
      await page.setViewportSize({ width, height });
      const damage = await countRoundRows(page, app.hostUrl, 12, 'damage');
      expect(damage).toBeGreaterThanOrEqual(minimum);
      const regular = await context.newPage();
      await regular.setViewportSize({ width, height });
      expect(await countRoundRows(regular, app.hostUrl, 12, 'rounds')).toBeGreaterThan(damage);
    } finally {
      await app.stop();
    }
  });
}

test('Portugal at 1600×940 shows all four 10,000 HP results before scrolling', async ({ page }) => {
  const app = await startIsolatedFakeServer({ rounds: 2 });
  try {
    await page.setViewportSize({ width: 1600, height: 940 });
    expect(await countRoundRows(page, app.hostUrl, 4, 'damage')).toBe(4);
  } finally {
    await app.stop();
  }
});

test('a delayed ghost preview shows round scores without inventing HP or exclusions', async ({
  page,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 2 });
  try {
    await openRoundRoster(page, app.hostUrl, 4, 'ghost-preview');
    await expect(page.getByRole('row').filter({ hasText: 'Оля' })).toBeVisible();
    await expect(page.getByText(/В борьбе за победу|Вне зачёта/)).toHaveCount(0);
    await expect(page.getByTestId('damage-result')).toHaveCount(0);
  } finally {
    await app.stop();
  }
});
