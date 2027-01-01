import { expect, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { startIsolatedFakeServer } from './helpers';
import { openRoundRoster } from './round-roster';

interface Frame {
  hp: number;
  knockout: boolean;
  loss: string;
  width: number;
  fill: number;
  barColor: string;
  badgeColor: string;
  trail: number;
  ready: boolean;
}

declare global {
  interface Window {
    hpFrames: Frame[];
  }
}

// Record before navigation paints the first results. Playwright polling by itself can
// miss a replay on ready or the entire drain while a screenshot is being encoded.
function watchHit(index = 3) {
  window.hpFrames = [];
  function visible(element: Element) {
    const box = element.getBoundingClientRect();
    return (
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      box.width > 0 &&
      box.height > 0 &&
      box.left >= 0 &&
      box.right <= innerWidth &&
      box.top >= 0 &&
      box.bottom <= innerHeight
    );
  }
  function sample() {
    requestAnimationFrame(sample);
    const hit = document.querySelectorAll('#round-results-panel [data-testid="damage-result"]')[
      index
    ];
    const track = hit?.querySelector('.health-bar');
    const fill = track?.querySelector('.fill');
    const trail = track?.querySelector('.trail');
    const digits = hit?.querySelector('.hp > span');
    const loss = hit?.querySelector('b');
    const out = hit?.querySelector('.out');
    if (!track || !fill || !digits || !visible(track)) return;
    const width = track.getBoundingClientRect().width;
    window.hpFrames.push({
      width,
      knockout: !!out && visible(out),
      barColor: getComputedStyle(fill).backgroundColor,
      badgeColor: loss ? getComputedStyle(loss).backgroundColor : '',
      fill: visible(fill) ? fill.getBoundingClientRect().width : 0,
      trail: trail && visible(trail) ? trail.getBoundingClientRect().width : 0,
      hp: visible(digits) ? Number(digits.textContent.replace(/\D/g, '')) : 0,
      loss: loss && visible(loss) ? loss.textContent.replace(/\s/g, '') : '',
      ready: !!document.querySelector('.ready-mark'),
    });
  }
  requestAnimationFrame(sample);
}

async function capture(page: Page, step: string) {
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request') return;
  await page.screenshot({
    path: `test-results/room-screens/hp-motion-${step}.png`,
    clip: { x: 800, y: 0, width: 800, height: 940 },
    animations: 'allow',
  });
}

async function expectDrain(page: Page) {
  await page.waitForFunction(() => window.hpFrames.length > 0);
  await capture(page, '01');
  await page.waitForFunction(() => window.hpFrames.some(({ hp }) => hp > 0 && hp < 9000));
  await capture(page, '02');
  await page.waitForFunction(() => {
    const last = window.hpFrames.at(-1);
    return last?.hp === 6000 && Math.abs(last.trail - last.fill) < 0.1;
  });
  await capture(page, '03');
  const frames = await page.evaluate(() => window.hpFrames);
  const start = frames[0];
  if (!start) throw new Error('No visible HP frames');
  expect(start.hp).toBe(10000);
  expect(start.fill).toBeCloseTo(start.width, 1);
  expect(start.width).toBeGreaterThan(100);
  const middle = frames.filter(({ hp }) => hp < 9700 && hp > 6300);
  expect(new Set(middle.map(({ hp }) => hp)).size).toBeGreaterThan(2);
  let previous = 1;
  for (const frame of middle) {
    const { hp, fill, width, trail, loss } = frame;
    expect(loss).toBe('−4000HP');
    expect(trail).toBeGreaterThan(fill);
    // Compare painted pixels, not target styles. Allow for integer HP rounding.
    expect(Math.abs(fill - (width * hp) / 10000)).toBeLessThan(1);
    expect(fill / width).toBeLessThanOrEqual(previous);
    previous = fill / width;
  }
  expect(frames.some(({ hp, trail, fill }) => hp === 6000 && trail > fill + 1)).toBe(true);
  expectSettled(frames.slice(-1));
}

function expectSettled(frames: Frame[]) {
  expect(frames.length).toBeGreaterThan(0);
  for (const { hp, width, fill, trail, loss } of frames) {
    expect(hp).toBe(6000);
    expect(loss).toBe('−4000HP');
    expect(Math.abs(fill - width * 0.6)).toBeLessThan(1);
    expect(trail).toBeLessThanOrEqual(fill + 1);
  }
}

test.use({ viewport: { width: 1600, height: 940 } });

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`round HP settles once and stays put on ready (${reducedMotion})`, async ({ page }) => {
    const app = await startIsolatedFakeServer({ rounds: 2 });
    try {
      await page.emulateMedia({ reducedMotion });
      await page.addInitScript(watchHit);
      const ready = await openRoundRoster(page, app.hostUrl, 4);
      if (reducedMotion === 'no-preference') await expectDrain(page);
      else await page.waitForFunction(() => window.hpFrames.length >= 3);
      const hits = page.getByTestId('damage-result');
      await expect(hits).toHaveCount(4);
      await expect(hits.last()).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.ready-mark')).toHaveCount(0);
      await ready();
      await page.waitForFunction(() => window.hpFrames.filter(({ ready }) => ready).length >= 5);
      const frames = await page.evaluate(() => window.hpFrames);
      expectSettled(reducedMotion === 'reduce' ? frames : frames.filter(({ ready }) => ready));
    } finally {
      await app.stop();
    }
  });
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`a one-point hit strikes both bar and badge (${reducedMotion})`, async ({ page }) => {
    const app = await startIsolatedFakeServer({ rounds: 2 });
    try {
      await page.emulateMedia({ reducedMotion });
      await page.addInitScript(watchHit, 1);
      await openRoundRoster(page, app.hostUrl, 4, 'chip');
      await page.waitForFunction(
        () => window.hpFrames.length >= 3 && window.hpFrames.at(-1)?.hp === 9999,
      );
      const frames = await page.evaluate(() => window.hpFrames);
      expect(frames.every(({ loss }) => loss === '−1HP')).toBe(true);
      const motion = reducedMotion === 'no-preference';
      expect(frames[0]?.hp).toBe(motion ? 10000 : 9999);
      expect(frames.every(({ fill, width }) => Math.abs(width - fill) < 1)).toBe(true);
      for (const key of ['barColor', 'badgeColor'] as const) {
        expect(frames.at(-1)?.[key]).toBe(frames[0]?.[key]);
        expect(frames.some((f) => f[key] !== frames[0]?.[key])).toBe(motion);
      }
    } finally {
      await app.stop();
    }
  });
}

test('knockout stays hidden until HP reaches zero', async ({ page }) => {
  const app = await startIsolatedFakeServer({ rounds: 2 });
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.addInitScript(watchHit, 2);
    await openRoundRoster(page, app.hostUrl, 4, 'edge');
    await page.waitForFunction(() => window.hpFrames.at(-1)?.hp === 0);
    const frames = await page.evaluate(() => window.hpFrames);
    expect(frames.some(({ hp }) => hp > 0 && hp < 2000)).toBe(true);
    expect(frames.every(({ hp, knockout }) => knockout === (hp === 0))).toBe(true);
    await expect(page.getByTestId('damage-result').nth(2).locator('.hp > span')).toHaveText('0 HP');
  } finally {
    await app.stop();
  }
});

test('ready preserves a running drain and returning from standings does not replay it', async ({
  page,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 2 });
  try {
    await page.addInitScript(watchHit);
    const ready = await openRoundRoster(page, app.hostUrl, 4);
    await page.waitForFunction(() => window.hpFrames.some(({ hp }) => hp < 9900));
    await ready();
    await page.waitForFunction(() => window.hpFrames.at(-1)?.hp === 6000);
    const frames = await page.evaluate(() => window.hpFrames);
    expect(frames.some(({ ready, hp }) => ready && hp > 6000 && hp < 9900)).toBe(true);
    const health = frames.map(({ hp }) => hp);
    expect(health).toEqual([...health].sort((a, b) => b - a));

    await page.getByRole('tab', { name: 'Рейтинг за игру' }).click();
    await expect(page.locator('#round-results-panel')).toHaveCount(0);
    await page.evaluate(() => {
      window.hpFrames = [];
    });
    await page.getByRole('tab', { name: 'Раунд' }).click();
    await page.waitForFunction(() => window.hpFrames.length >= 3);
    expectSettled(await page.evaluate(() => window.hpFrames));
  } finally {
    await app.stop();
  }
});

test('a mobile hit waits behind the sticky actions until uncovered', async ({ page }) => {
  const app = await startIsolatedFakeServer({ rounds: 2 });
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(watchHit);
    await openRoundRoster(page, app.hostUrl, 12);
    const hits = page.getByTestId('damage-result');
    const track = hits.nth(3).locator('.health-bar');
    await track.evaluate(async (bar) => {
      await document.fonts.ready;
      const footer = document.querySelector('.results-layout > .actions');
      if (!footer) throw new Error('Missing sticky actions');
      const top = footer.getBoundingClientRect().top;
      window.scrollBy({ top: bar.getBoundingClientRect().top - top - 4, behavior: 'instant' });
    });
    // The preceding hit is our clock. The fourth is in the viewport but painted over.
    await expect(hits.nth(2).locator('.hp > span')).toHaveText(/8\s*000 HP/);
    await expect(track).toBeInViewport({ ratio: 1 });
    expect(
      await track.evaluate((bar) => {
        const box = bar.getBoundingClientRect();
        return (
          document
            .elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
            ?.closest('.actions') != null
        );
      }),
    ).toBe(true);
    await expect(hits.nth(3).locator('.hp > span')).toHaveText(/10\s*000 HP/);
    await track.evaluate((bar) => {
      bar.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    await page.waitForFunction(() => window.hpFrames.at(-1)?.hp === 6000);
    const frames = await page.evaluate(() => window.hpFrames);
    expect(frames.some(({ hp, fill, trail }) => hp > 6000 && hp < 10000 && trail > fill)).toBe(
      true,
    );
  } finally {
    await app.stop();
  }
});
