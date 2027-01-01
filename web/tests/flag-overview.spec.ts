import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { historicalWin } from '../../test/fixtures/returning-profile';
import { startRooms, submitLegacyClaim } from './account-rooms-helpers';
import { capture } from './results-screens';

const guest = {
  profileId: 'overview-guest',
  profileToken: '0123456789abcdef0123456789abcdef',
  role: 'guest',
  color: 'p-3',
  nick: 'Север',
} as const;

function overviewHistory() {
  // Three scored rounds per country qualify all five for the leaderboard beside the chart.
  const countries = [
    ['JPN', 'Japan'],
    ['FRA', 'France'],
    ['CAN', 'Canada'],
    ['DEU', 'Germany'],
    ['ITA', 'Italy'],
  ] as const;
  const now = Date.now();
  return countries.flatMap(([countryId, countryName], index) =>
    [0, 1, 2].map((visit) => {
      const match = historicalWin(guest);
      const self = match.participants[0];
      const round = match.rounds[0];
      if (!self || !round) throw new Error('Missing historical seat or round');
      const game = visit * countries.length + index;
      const ended = now - game * 3_600_000;
      match.matchId = `overview-${game}`;
      match.startedAt = new Date(ended - 60_000).toISOString();
      match.endedAt = new Date(ended).toISOString();
      const totalScore = 4600 - index * 400 + visit * 50;
      const peer = {
        ...self,
        profileId: undefined,
        id: 'traveller',
        name: 'Путник',
        color: 'p-4' as const,
        totalScore,
      };
      self.rank = 2;
      match.participants.push(peer);
      match.humanVsAi.humansTotal += totalScore;
      round.countryId = countryId;
      round.countryName = countryName;
      round.answers = match.participants.map(({ id, totalScore, totalDistanceKm }) => ({
        id,
        roundScore: totalScore,
        distanceKm: totalDistanceKm,
        lat: 55,
        lng: 37,
      }));
      return match;
    }),
  );
}

async function openOverview(page: Page, url: string) {
  await page.goto(new URL('/', url).href);
  await page.getByRole('button', { name: 'У меня есть код профиля' }).click();
  await page.getByLabel('Логин', { exact: true }).fill('overview-guest');
  await page.getByLabel('Новый пароль', { exact: true }).fill('synthetic-overview-password');
  await page.getByLabel('Код профиля', { exact: true }).fill(guest.profileToken);
  await submitLegacyClaim(page);
  await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Статистика', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Статистика' });
  await dialog.getByRole('button', { name: /Путник/ }).click();
  await expect(dialog.getByRole('heading', { name: 'Путник', exact: true })).toBeVisible();
  return dialog;
}

async function wheelOverview(panel: Locator) {
  // Snapshot the first actual scroll in the browser: waiting for a hidden locator
  // after the wheel round trip would also pass with a 150 ms closing animation.
  const sample = await panel.evaluateHandle((body) => {
    const preview = document.querySelector('[data-testid="flag-preview"]');
    if (!preview) throw new Error('Preview disappeared before scrolling');
    const start = body.scrollTop;
    const result = { delta: 0, attached: true };
    body.addEventListener(
      'scroll',
      () => {
        result.delta = body.scrollTop - start;
        result.attached = preview.isConnected;
      },
      { once: true },
    );
    return result;
  });
  await panel.page().mouse.wheel(0, 40);
  await expect.poll(() => sample.evaluate((s) => s.delta)).toBeGreaterThan(0);
  expect(await sample.evaluate((s) => s.attached)).toBe(false);
  await sample.dispose();
}

async function expectEnlarged(preview: Locator, flag: Locator) {
  const width = await preview.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    await Promise.all(img.getAnimations().map((a) => a.finished));
    return img.getBoundingClientRect().width;
  });
  expect(width).toBeGreaterThan(await flag.evaluate((img) => img.getBoundingClientRect().width));
  await expect(preview).toBeInViewport({ ratio: 1 });
}

async function expectOnlyPreview(preview: Locator, src: string) {
  // Do not retry past a stale preview's outro or a delayed second opening.
  expect(await preview.evaluateAll((imgs) => imgs.map((img) => img.getAttribute('src')))).toEqual([
    src,
  ]);
}

async function switchCountry(dialog: Locator, first: Locator, second: Locator) {
  const panel = dialog.locator('.body');
  const page = dialog.page();
  const url = page.url();
  const top = await panel.evaluate((el) => el.scrollTop);
  const preview = page.getByTestId('flag-preview');
  await expect(first).toBeInViewport({ ratio: 1 });
  const firstSrc = await first.evaluate((img: HTMLImageElement) => img.src);
  const secondSrc = await second.evaluate((img: HTMLImageElement) => img.src);
  expect(firstSrc).not.toBe(secondSrc);
  await first.click();
  await expect(preview).toHaveAttribute('src', firstSrc);
  await expectEnlarged(preview, first);
  await second.click();
  await expectOnlyPreview(preview, secondSrc);
  expect(await panel.evaluate((el) => el.scrollTop)).toBe(top);
  expect(page.url()).toBe(url);
  await expect(dialog.getByRole('button', { name: 'Обзор', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(dialog.getByRole('button', { name: /Путник/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
}

async function switchMidZoom(dialog: Locator, first: Locator, second: Locator) {
  const preview = dialog.page().getByTestId('flag-preview');
  const secondSrc = await second.evaluate((img: HTMLImageElement) => img.src);
  // Pause before the first paint so the clicks need not beat the 150 ms zoom on CI.
  await dialog.evaluate((root) => {
    const observer = new MutationObserver(() => {
      const zoom = root.querySelector('[data-testid="flag-preview"]')?.getAnimations()[0];
      if (!zoom) return;
      observer.disconnect();
      zoom.pause();
      zoom.currentTime = 75;
    });
    observer.observe(root, { childList: true });
  });
  await first.click();
  const previous = await preview.evaluateHandle((img) => {
    const [zoom] = img.getAnimations();
    if (zoom?.playState !== 'paused') throw new Error('Expected a paused opening zoom');
    return { img, zoom };
  });
  try {
    await second.click();
    await expectOnlyPreview(preview, secondSrc);
    expect(await previous.evaluate(({ img, zoom }) => [img.isConnected, zoom.playState])).toEqual([
      false,
      'idle',
    ]);
    await expectEnlarged(preview, second);
  } finally {
    await previous.dispose();
  }
}

async function wheelPreview(preview: Locator) {
  await preview.hover();
  // The popover is outside the scrolling panel. Observe the wheel itself, after
  // the preview's own listener, rather than relying on a panel scroll event.
  const sample = await preview.evaluateHandle((img) => {
    const result = { received: false, attached: true, prevented: true };
    img.addEventListener(
      'wheel',
      (event) => {
        result.received = true;
        result.attached = img.isConnected;
        result.prevented = event.defaultPrevented;
      },
      { once: true },
    );
    return result;
  });
  await preview.page().mouse.wheel(0, 40);
  await expect.poll(() => sample.evaluate((s) => s.received)).toBe(true);
  expect(await sample.evaluate((s) => s.attached)).toBe(false);
  expect(await sample.evaluate((s) => s.prevented)).toBe(false);
  await sample.dispose();
  await expect(preview).toHaveCount(0);
}

// Value: the rooms directory's player overview scrolls independently of the dialog.
// A small wheel step must dismiss the zoom even while the same flag remains in view.
test('scrolling the statistics overview immediately dismisses a country score flag', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 800 });
  const server = await startRooms(guest, overviewHistory());
  try {
    const dialog = await openOverview(page, server.url);
    const trend = dialog.getByRole('region', { name: 'Динамика результатов' });
    await expect(trend.getByRole('button', { name: /^Открыть игру/ }).first()).toBeVisible();
    const recent = dialog.getByRole('region', { name: 'Недавние партии' });
    await expect(recent.getByRole('button')).toHaveCount(4);
    const leaders = dialog
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Лучшие страны' }) });
    const row = leaders.locator('.country').filter({ hasText: 'Канада' });
    const flag = row.locator('img[data-country-flag]');
    await row.evaluate((el) => {
      el.scrollIntoView({ block: 'center' });
    });
    await expect(flag).toBeInViewport({ ratio: 1 });
    const japan = leaders
      .locator('.country')
      .filter({ hasText: 'Япония' })
      .locator('img[data-country-flag]');
    await switchCountry(dialog, japan, flag);
    const preview = dialog.getByTestId('flag-preview');
    await expectEnlarged(preview, flag);
    // Send the wheel over the score, not the top-layer preview outside the scroll panel.
    await row.locator('b').hover();
    await capture(page, 'flag-overview-before-scroll');
    await wheelOverview(dialog.locator('.body'));
    await expect(preview).toHaveCount(0);
    await expect(flag).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: 'Обзор', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(dialog.getByRole('button', { name: /Путник/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await capture(page, 'flag-overview-after-scroll');
    await switchMidZoom(dialog, japan, flag);
    await expect(preview).toBeVisible();
    await wheelPreview(preview);
  } finally {
    await server.stop();
  }
});
