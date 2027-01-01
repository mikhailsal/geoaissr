import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { openJournalRound } from './bot-journal-fixture';
import { assertNoHorizontalOverflow, startIsolatedFakeServer } from './helpers';
import { capture } from './results-screens';

// Measure rendered text, not the height of the panel, paragraph box or reading area.
async function storyPixels(story: Locator) {
  return story.evaluate((node) => {
    const style = getComputedStyle(node);
    const range = document.createRange();
    range.selectNodeContents(node);
    const text = range.getBoundingClientRect();
    let top = Math.max(0, text.top);
    let bottom = Math.min(window.innerHeight, text.bottom);
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowY !== 'visible') {
        const rect = parent.getBoundingClientRect();
        top = Math.max(top, rect.top + parent.clientTop);
        bottom = Math.min(bottom, rect.top + parent.clientTop + parent.clientHeight);
      }
      // The top-layer dialog clips its contents, but its DOM ancestors cannot clip it.
      if (parent.matches(':modal')) break;
    }
    const x = text.left + text.width / 2;
    const samples = [top + 1, bottom - 1];
    for (const rect of range.getClientRects()) {
      const center = rect.top + rect.height / 2;
      if (center > top && center < bottom) samples.push(center);
    }
    return {
      font: parseFloat(style.fontSize),
      line: parseFloat(style.lineHeight),
      height: bottom - top,
      overflows: text.bottom > bottom,
      unobscured: samples.every((y) => node.contains(document.elementFromPoint(x, y))),
    };
  });
}

async function expectSingleScroller(reader: Locator) {
  const layout = await reader.evaluate((dialog) => {
    const all = [dialog, ...dialog.querySelectorAll('*')];
    const scrollers = all.filter(
      (el) =>
        el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY),
    );
    return {
      single: scrollers.length === 1 && scrollers[0] === dialog.querySelector('.journal-scroll'),
      clipped: [dialog, dialog.querySelector('.journal-scroll')].some(
        (el) => el && el.scrollWidth > el.clientWidth,
      ),
    };
  });
  expect(layout).toEqual({ single: true, clipped: false });
}

async function expandedShot(page: Page, reader: Locator, width: number) {
  const tabs = reader.getByRole('tablist');
  const close = reader.getByRole('button', { name: 'свернуть' });
  const before = [await tabs.boundingBox(), await close.boundingBox()];
  const toggle = reader.getByRole('button', { name: /^Ход за ходом/ });
  await toggle.click();
  const frame = reader.getByRole('button', { name: /^Кадр шага 1:/ }).locator('img');
  await frame.evaluate((img) => {
    img.scrollIntoView({ block: 'center' });
  });
  await expect
    .poll(() => frame.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(frame).toHaveCSS('opacity', '1');
  await expect(frame).toBeInViewport({ ratio: 1 });
  if (width > 320) expect((await frame.boundingBox())?.width).toBeGreaterThan(128);
  await expect(tabs).toBeInViewport({ ratio: 1 });
  await expect(close).toBeInViewport({ ratio: 1 });
  expect([await tabs.boundingBox(), await close.boundingBox()]).toEqual(before);
  await expectSingleScroller(reader);
  await assertNoHorizontalOverflow(page);
  await capture(page, `journal-${width}-step`);
}

// protects=unobscured reading height, sticky controls, enlarged single frames and one scrollport; fails_when=chrome crowds out text or a frame or tab gets clipped; no_claim=Chromium at 100% only.
for (const [width, height, minText] of [
  [1920, 1080, 600],
  [1280, 720, 360],
  [320, 700, 0],
] as const) {
  test(`journal story and expanded step at ${width}x${height}`, async ({ page }) => {
    const server = await startIsolatedFakeServer({ seedBot: true, rounds: 1 });
    try {
      await openJournalRound(page, server.hostUrl);
      await page.setViewportSize({ width, height });
      const origin = page.getByRole('button', { name: 'почему?' }).first();
      await origin.scrollIntoViewIfNeeded();
      const background = () => page.evaluate(() => window.scrollY);
      const before = await background();
      await origin.click();
      const reader = page.getByRole('dialog', { name: 'Рассуждения ИИ', exact: true });
      await expect(reader).toBeVisible();
      await expect(reader.getByRole('tab')).toHaveCount(3);
      await expect(reader.getByRole('button', { name: /^Ход за ходом/ })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      await expect(reader.locator('.journal-scroll')).toHaveJSProperty('scrollTop', 0);
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await expect(reader).toBeInViewport({ ratio: 1 });
      const panel = await reader.boundingBox();
      expect(panel?.height).toBeLessThanOrEqual(height * 0.9);
      if (width > 320) expect(panel?.width).toBe(960);
      await assertNoHorizontalOverflow(page);
      await expectSingleScroller(reader);
      await capture(page, `journal-${width}-story`);
      const pixels = await storyPixels(reader.getByText(/^Мира: На обочине/));
      console.log(
        `JOURNAL_LAYOUT ${JSON.stringify({ width, viewportHeight: height, panel, ...pixels })}`,
      );
      expect(pixels.overflows).toBe(true);
      expect(pixels.unobscured).toBe(true);
      expect(pixels.font).toBeGreaterThanOrEqual(16);
      expect(pixels.line).toBeGreaterThanOrEqual(1.5 * pixels.font);
      expect(pixels.height).toBeGreaterThanOrEqual(minText);
      await expandedShot(page, reader, width);
      expect(await background()).toBe(before);
      await page.keyboard.press('Escape');
      await expect(origin).toBeFocused();
      expect(await background()).toBe(before);
    } finally {
      await server.stop();
    }
  });
}
