import { expect, type CDPSession, type Locator } from '@playwright/test';

async function counters(session: CDPSession) {
  const { metrics } = await session.send('Performance.getMetrics');
  const value = (name: string) => metrics.find((metric) => metric.name === name)?.value ?? NaN;
  return { layouts: value('LayoutCount'), recalcs: value('RecalcStyleCount') };
}

export async function measureFlagScroll(flag: Locator, start: number) {
  const page = flag.page();
  // Keep pointer hover changes and Playwright round trips out of the frame loop.
  await page.mouse.move(0, 0);
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Performance.enable');
    await expect(flag).toBeInViewport({ ratio: 1 });
    const before = await counters(session);
    const sample = await flag.evaluate(async (image, origin) => {
      const list = image.closest('ul');
      if (!list || list.scrollHeight < 2 * list.clientHeight || list.scrollTop !== origin) {
        throw new Error('Expected the full region list at the same scroll offset');
      }
      const next = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
      const box = list.getBoundingClientRect();
      const flagBox = image.getBoundingClientRect();
      if (flagBox.top - box.top < 40 || box.bottom - flagBox.bottom < 40) {
        throw new Error('Expected space to scroll in both directions without clipping the flag');
      }
      const gaps: number[] = [];
      // Travel 0 → +40 → -40 → +40 px. Leave a nonzero offset so a frozen preview fails.
      let offset = 0;
      const first = await next();
      let previous = first;
      for (const target of [40, -40, 40]) {
        while (offset !== target) {
          offset += Math.sign(target - offset) * 4;
          list.scrollTop = origin + offset;
          const now = await next();
          gaps.push(now - previous);
          previous = now;
        }
      }
      // Allow the last scroll event and a deferred positioning frame to finish before reading layout.
      await next();
      await next();
      gaps.sort((a, b) => a - b);
      return {
        frames: gaps.length,
        pageFps: Math.round((10000 * gaps.length) / (previous - first)) / 10,
        p95Ms: Math.round(10 * (gaps[Math.ceil(gaps.length * 0.95) - 1] ?? NaN)) / 10,
        listShift: list.getBoundingClientRect().top - box.top,
        flagShift: image.getBoundingClientRect().top - flagBox.top,
      };
    }, start);
    const after = await counters(session);
    const result = {
      ...sample,
      layouts: after.layouts - before.layouts,
      recalcs: after.recalcs - before.recalcs,
    };
    expect(Object.values(result).every(Number.isFinite)).toBe(true);
    expect(sample.frames).toBe(50);
    expect(sample.listShift).toBeCloseTo(0, 1);
    expect(sample.flagShift).toBeCloseTo(-40, 1);
    await expect(flag).toBeInViewport({ ratio: 1 });
    return result;
  } finally {
    await session.detach();
  }
}
