import { expect, type CDPSession, type Locator } from '@playwright/test';

export async function startSwipe(session: CDPSession, x: number, y: number) {
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y }],
  });
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x, y: y - 56 }],
  });
}

async function counters(session: CDPSession) {
  const { metrics } = await session.send('Performance.getMetrics');
  const value = (name: string) => metrics.find((metric) => metric.name === name)?.value ?? NaN;
  return { layouts: value('LayoutCount'), recalcs: value('RecalcStyleCount') };
}

// Observe at the scroll target, after window capture but before a deferred frame or outro can run.
export async function expectScrollDismissal<T>(
  scroller: Locator,
  scroll: () => Promise<T>,
  viewport: 'visual' | 'layout' = 'layout',
) {
  const preview = scroller.page().getByTestId('flag-preview');
  await expect(preview).toHaveCount(1);
  const first = await scroller.evaluateHandle((el, viewport) => {
    const visual = viewport === 'visual' ? window.visualViewport : null;
    if (viewport === 'visual' && !visual) throw new Error('Missing visual viewport');
    const target = visual ?? (el === document.scrollingElement ? document : el);
    const offset = () => [visual?.offsetLeft ?? el.scrollLeft, visual?.offsetTop ?? el.scrollTop];
    const before = offset();
    const result = { moved: false, removed: false };
    target.addEventListener(
      'scroll',
      () => {
        result.moved = offset().some((value, index) => value !== before[index]);
        result.removed = !document.querySelector('[data-testid="flag-preview"]');
      },
      { once: true },
    );
    return result;
  }, viewport);
  try {
    const value = await scroll();
    await expect.poll(() => first.jsonValue()).toEqual({ moved: true, removed: true });
    await expect(preview).toHaveCount(0);
    return value;
  } finally {
    await first.dispose();
  }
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
      // Travel 0 → +40 → -40 → +40 px, keeping the source fully in view throughout.
      let offset = 0;
      const first = await next();
      let previous = first;
      for (const target of [40, -40, 40]) {
        while (offset !== target) {
          offset += Math.sign(target - offset) * 4;
          list.scrollTop = origin + offset;
          const now = await next();
          if (document.querySelector('[data-testid="flag-preview"]')) {
            throw new Error(`Preview still present after scrolling ${offset}px`);
          }
          gaps.push(now - previous);
          previous = now;
        }
      }
      // Include any trailing work from the last scroll event in the layout counters.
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
