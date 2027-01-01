import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { startIsolatedFakeServer } from './helpers';
import { closeLobbyDialog, openLobbyDialog } from './lobby-navigation';
import { capture } from './results-screens';
import { seedFlagHistory } from './flag-history';
import { expectScrollDismissal, measureFlagScroll, startSwipe } from './flag-scroll';

test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: `test-results/room-screens/flag-failure-${info.testId}.png` });
  }
});

async function join(page: Page, url: string) {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill('Оля');
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

async function expectPointerHit(image: Locator) {
  await image.hover();
  const cursor = await image.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return hit === el ? getComputedStyle(hit).cursor : 'covered';
  });
  expect(cursor).toBe('pointer');
}

async function expectPreview(flag: Locator) {
  const preview = flag.page().getByTestId('flag-preview');
  await expect(preview).toHaveCount(1);
  await expect(flag).toHaveCSS('cursor', 'pointer');
  await expect(preview).toHaveAttribute(
    'src',
    await flag.evaluate((el: HTMLImageElement) => el.src),
  );
  await preview.evaluate((el: HTMLImageElement) => el.decode());
  // A bounding box alone still passes for an image cropped by overflow or behind a sticky cell.
  await expect
    .poll(() =>
      flag.evaluate((source) => {
        const zoom = document.querySelector('[data-testid="flag-preview"]');
        if (!zoom) return 'gone';
        const rect = source.getBoundingClientRect();
        const width = 4 * rect.width;
        const height = 4 * rect.height;
        const x = Math.max(0, Math.min(innerWidth - width, rect.x - 1.5 * rect.width));
        const y = Math.max(0, Math.min(innerHeight - height, rect.y - 1.5 * rect.height));
        const actual = zoom.getBoundingClientRect();
        for (const [key, expected] of Object.entries({ x, y, width, height })) {
          const value = actual[key as 'x' | 'y' | 'width' | 'height'];
          if (Math.abs(value - expected) > 0.1) return `${key}: ${value} instead of ${expected}`;
        }
        for (const px of [x + 2, x + width / 2, x + width - 2]) {
          for (const py of [y + 2, y + height / 2, y + height - 2]) {
            if (document.elementFromPoint(px, py) !== zoom) return `covered at ${px}, ${py}`;
          }
        }
        return 'visible';
      }),
    )
    .toBe('visible');
}

async function dismiss(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('flag-preview')).toHaveCount(0);
}

async function inspect(flag: Locator) {
  await flag.click();
  await expectPreview(flag);
  await dismiss(flag.page());
}

async function chooseJapan(page: Page) {
  const settings = await openLobbyDialog(page, 'Настройки партии');
  const trigger = settings.getByTestId('region-select');
  await trigger.click();
  const search = settings.getByTestId('region-search');
  await search.fill('Япония');
  await expect(settings.getByTestId('region-options').getByRole('option').first()).toHaveText(
    'Япония',
  );
  await search.press('Enter');
  await expect(trigger).toHaveAttribute('data-value', 'country:JPN');
  return settings;
}

async function swipeList(list: Locator, flag: Locator) {
  const page = list.page();
  const session = await page.context().newCDPSession(page);
  try {
    const { x, y } = await flag.evaluate((el) => {
      const box = el.closest('ul')?.getBoundingClientRect();
      if (!box) throw new Error('Region list not found');
      return { x: box.left + box.width / 2, y: el.getBoundingClientRect().top };
    });
    await expectScrollDismissal(list, () => startSwipe(session, x, y));
    // Cancel after the first real movement so inertia cannot scroll the next preview away.
    await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  } finally {
    await session.detach();
  }
}

// Pan a zoomed viewport horizontally, independently of the document and the dialog's list.
async function panViewport(flag: Locator) {
  const page = flag.page();
  const session = await page.context().newCDPSession(page);
  try {
    await flag.tap();
    await expectPreview(flag);
    await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.2 });
    await expect.poll(() => page.evaluate(() => window.visualViewport?.scale)).toBeGreaterThan(1);
    await page.mouse.move(80, 80);
    await expectScrollDismissal(page.locator('html'), () => page.mouse.wheel(16, 0), 'visual');
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
  } finally {
    await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    await session.detach();
  }
}

async function scrollOption(page: Page) {
  const list = page.getByTestId('region-options');
  const flag = list.getByRole('option', { name: 'Германия', exact: true }).locator('img');
  const search = page.getByTestId('region-search');
  const openCentered = async () => {
    await flag.evaluate((el) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    await flag.tap();
    await expectPreview(flag);
    await expect(search).toBeFocused();
  };
  await openCentered();
  // The active option is still Japan. ArrowUp brings its neighbour back into view.
  await expectScrollDismissal(list, () => page.keyboard.press('ArrowUp'));
  await expect(search).toBeFocused();
  await openCentered();
  await swipeList(list, flag);
  await expect(search).toBeFocused();
  await openCentered();
  const before = await flag.evaluate((el) => el.getBoundingClientRect().top);
  // Reopen at the list's inside edge so part of the preview must escape its clipping rectangle.
  await expectScrollDismissal(list, () =>
    flag.evaluate((el) => {
      const list = el.closest('ul');
      if (!list) throw new Error('Region list not found');
      list.scrollTop += el.getBoundingClientRect().top - list.getBoundingClientRect().top - 4;
    }),
  );
  await flag.tap();
  await expectPreview(flag);
  expect(await flag.evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(before);
  await capture(page, 'flag-preview-picker-edge');
  await expectScrollDismissal(list, () =>
    list.evaluate((el) => {
      el.scrollBy(0, 50);
    }),
  );
}

async function scrollDuringPress(list: Locator, flag: Locator, release: 'padding' | 'image') {
  const { mouse } = list.page();
  const point = await flag.evaluate((img, release) => {
    const rect = img.getBoundingClientRect();
    const x = Math.floor(rect.left + rect.width / 2);
    const y = Math.floor(release === 'padding' ? rect.bottom - 1 : rect.top + rect.height / 2);
    if (document.elementFromPoint(x, y) !== img) throw new Error('Expected an exposed flag');
    return { x, y };
  }, release);
  await mouse.move(point.x, point.y);
  await mouse.down();
  // Leave the mouse stationary: scrolling alone can retarget the release to the option.
  await expectScrollDismissal(list, () =>
    list.evaluate((el) => {
      el.scrollBy(0, 3);
    }),
  );
  const target = await flag.evaluate((img, { x, y }) => {
    const hit = document.elementFromPoint(x, y);
    if (hit === img) return 'image';
    return hit === img.closest('[role="option"]') ? 'padding' : 'unexpected';
  }, point);
  expect(target).toBe(release);
  await mouse.up();
}

// A press reserved for switching flags must not turn into an option click or a fresh
// preview when the list scrolls under the pointer. The next independent click still works.
test('scrolling during a flag press cancels only that press', async ({ page }) => {
  const app = await startIsolatedFakeServer();
  try {
    await join(page, app.hostUrl);
    const settings = await chooseJapan(page);
    const trigger = settings.getByTestId('region-select');
    await trigger.press('ArrowDown');
    const list = settings.getByTestId('region-options');
    const option = list.getByRole('option', { name: 'Германия', exact: true });
    const flag = option.locator('img');
    await flag.evaluate((img) => {
      img.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    for (const release of ['padding', 'image'] as const) {
      await trigger.locator('img').click();
      await expectPreview(trigger.locator('img'));
      await scrollDuringPress(list, flag, release);
      await expect(page.getByTestId('flag-preview')).toHaveCount(0);
      await expect(trigger).toHaveAttribute('data-value', 'country:JPN');
      await expect(settings.getByTestId('region-search')).toBeFocused();
    }
    await option.click();
    await expect(trigger).toHaveAttribute('data-value', 'country:DEU');
  } finally {
    await app.stop();
  }
});

// Value: protects=immediate dismissal, uninterrupted scrolling and the next input;
// fails_when=the preview lingers, reappears or adds per-frame layouts; why_new=paired frame
// measurements on the same long list; seam=fake lobby; no_claim=hardware FPS or timing budget.
test('region flag disappears on the first small scroll and releases the picker', async ({
  page,
}) => {
  test.skip(!process.env.CI, 'Compare headless Chromium samples on Actions runners only');
  const app = await startIsolatedFakeServer();
  try {
    await join(page, app.hostUrl);
    const settings = await openLobbyDialog(page, 'Настройки партии');
    await settings.getByTestId('region-select').click();
    const list = settings.getByTestId('region-options');
    const flag = list.getByRole('option', { name: 'Германия', exact: true }).locator('img');
    await flag.evaluate(async (el: HTMLImageElement) => {
      await document.fonts.ready;
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      await el.decode();
      await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    });
    const start = await list.evaluate((el) => el.scrollTop);
    await expect(page.getByTestId('flag-preview')).toHaveCount(0);
    const closed = await measureFlagScroll(flag, start);
    await list.evaluate((el, top) => {
      el.scrollTop = top;
    }, start);
    await flag.click();
    await expectPreview(flag);
    await capture(page, 'flag-preview-picker');
    const search = settings.getByTestId('region-search');
    await expect(search).toBeFocused();
    const before = await flag.evaluate((el) => el.getBoundingClientRect().top);
    const open = await expectScrollDismissal(list, () => measureFlagScroll(flag, start));
    console.log(`FLAG_SCROLL ${JSON.stringify({ closed, open })}`);
    await expect(search).toBeFocused();
    // Allow incidental lobby layouts, but not one extra layout per scroll frame.
    expect(open.layouts).toBeLessThan(closed.layouts + 10);

    // Reopen with a single click at each reversal, outside the measured frame loop.
    for (const offset of [-40, 40]) {
      await flag.click();
      await expectPreview(flag);
      await expectScrollDismissal(list, () =>
        list.evaluate((el, top) => {
          el.scrollTop = top;
        }, start + offset),
      );
      const top = await flag.evaluate((el) => el.getBoundingClientRect().top);
      expect(top - before).toBeCloseTo(-offset, 1);
      await expect(search).toBeFocused();
    }
    await list.getByRole('option', { name: 'Германия', exact: true }).click();
    const trigger = settings.getByTestId('region-select');
    await expect(trigger).toHaveAttribute('data-value', 'country:DEU');
    await expect(trigger).toBeFocused();
  } finally {
    await app.stop();
  }
});

async function filterRetainedOption(search: Locator) {
  const page = search.page();
  const options = page.getByTestId('region-options').getByRole('option');
  await search.fill('Австр');
  await expect(options).toHaveText(['Австралия', 'Австрия']);
  const flag = options.filter({ hasText: 'Австрия' }).locator('img');
  const list = page.getByTestId('region-options');
  await list.evaluate((el) => {
    el.addEventListener(
      'click',
      () => {
        el.setAttribute('data-clicked', 'true');
      },
      { once: true },
    );
  });
  await flag.hover();
  await page.mouse.down();
  await options.first().hover();
  await page.mouse.up();
  await expect(page.getByTestId('flag-preview')).toHaveCount(0);
  await expect(list).not.toHaveAttribute('data-clicked', 'true');
  await expect(search).toBeFocused();
  await flag.tap();
  await expectPreview(flag);
  await expect(search).toBeFocused();
  const top = await flag.evaluate((el) => el.getBoundingClientRect().top);
  await page.keyboard.insertText('и');
  await expect(options).toHaveText(['Австрия']);
  expect(await flag.evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(top);
  await expectPreview(flag);
  await dismiss(page);
  await expect(search).toBeFocused();
}

async function switchToJapanTrigger(trigger: Locator, search: Locator) {
  const image = trigger.locator('img');
  await image.tap();
  await expectPreview(image);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(trigger).toHaveAttribute('data-value', 'country:JPN');
  await expect(search).toBeFocused();
}

// The enlarged image is outside the panel's scroll chain. Observe the swipe before
// lifting the finger so neither a tap nor a deferred outro can satisfy this test.
test.describe('Touch on the enlarged flag', () => {
  test.use({ hasTouch: true });

  test('one swipe on the preview dismisses it without blocking the gesture', async ({ page }) => {
    const app = await startIsolatedFakeServer();
    try {
      await join(page, app.hostUrl);
      const settings = await chooseJapan(page);
      const trigger = settings.getByTestId('region-select');
      const flag = trigger.locator('img');
      await flag.tap();
      await expectPreview(flag);
      const preview = page.getByTestId('flag-preview');
      const sample = await preview.evaluateHandle((img) => {
        const rect = img.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        const result = { x, y, dismissed: false, prevented: true };
        img.addEventListener(
          'touchmove',
          (event) => {
            result.dismissed = !img.isConnected;
            result.prevented = event.defaultPrevented;
          },
          { once: true, passive: true },
        );
        return result;
      });
      const session = await page.context().newCDPSession(page);
      try {
        const { x, y } = await sample.jsonValue();
        await startSwipe(session, x, y);
        await expect
          .poll(() => sample.jsonValue())
          .toMatchObject({ dismissed: true, prevented: false });
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } finally {
        await session.detach();
        await sample.dispose();
      }
      await expect(preview).toHaveCount(0);
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await trigger.tap();
      await expect(settings.getByTestId('region-search')).toBeFocused();
    } finally {
      await app.stop();
    }
  });
});

test.describe('Touch input', () => {
  test.use({ hasTouch: true, reducedMotion: 'reduce' });

  // Value: protects=region and settings buttons, focused search and scroll clipping;
  // fails_when=tapping selects, closes a dialog or leaves an orphaned preview;
  // why_new=existing picker coverage targets the labels; seam=fake lobby; no_claim=real devices.
  test('flag taps inspect without selecting or closing the region picker', async ({ page }) => {
    const app = await startIsolatedFakeServer();
    try {
      await join(page, app.hostUrl);
      const settings = await chooseJapan(page);
      const trigger = settings.getByTestId('region-select');
      await expect(trigger).toHaveAccessibleName(/Япония/);
      await trigger.locator('img').tap();
      await expectPreview(trigger.locator('img'));
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(
        await page.getByTestId('flag-preview').evaluate((el) => el.getAnimations().length),
      ).toBe(0);
      await page.getByTestId('flag-preview').tap();
      await expect(page.getByTestId('flag-preview')).toHaveCount(0);
      await panViewport(trigger.locator('img'));
      await trigger.press('ArrowDown');
      await scrollOption(page);
      const search = settings.getByTestId('region-search');
      await expect(search).toBeFocused();
      await filterRetainedOption(search);
      await search.fill('Германия');
      const option = settings.getByRole('option', { name: 'Германия', exact: true });
      const flag = option.locator('img');
      await flag.tap();
      await expectPreview(flag);
      await expect(search).toBeFocused();
      await search.fill('Япония');
      await expect(page.getByTestId('flag-preview')).toHaveCount(0);
      // The option and trigger share a flag URL but are distinct preview anchors.
      const japan = settings.getByRole('option', { name: 'Япония', exact: true }).locator('img');
      await japan.tap();
      await expectPreview(japan);
      await switchToJapanTrigger(trigger, search);
      await dismiss(page);
      await search.fill('Германия');
      await flag.tap();
      await expectPreview(flag);
      await dismiss(page);
      await expect(search).toBeFocused();
      await flag.tap();
      await expectPreview(flag);
      await switchToJapanTrigger(trigger, search);
      await flag.tap();
      await expectPreview(flag);
      await expect(search).toBeFocused();
      await settings.getByRole('button', { name: 'Закрыть', exact: true }).tap();
      await expect(page.getByTestId('flag-preview')).toHaveCount(0);
      await expect(search).toBeFocused();
      await expect(trigger).toHaveAttribute('data-value', 'country:JPN');
      await option.tap();
      await expect(trigger).toHaveAttribute('data-value', 'country:DEU');
      await closeLobbyDialog(settings);
      const stage = page.getByRole('button', { name: 'Настройки партии', exact: true });
      await inspect(stage.locator('img'));
      await expect(settings).toHaveCount(0);
      await stage.press('Enter');
      await expect(settings).toBeVisible();
    } finally {
      await app.stop();
    }
  });
});

// Hold only this client's readiness message: the flag can be inspected for as long as needed,
// then the real countdown and shutter exit run without clock manipulation or timing guesses.
async function holdPanorama(page: Page) {
  let ready: (() => void) | undefined;
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((message) => {
        const command = JSON.parse(message.toString()) as { type: string };
        if (command.type === 'pano_loaded') {
          ready = () => {
            server.send(message);
          };
        } else server.send(message);
      });
    },
  );
  return {
    waitForLoad: () => expect.poll(() => !!ready).toBe(true),
    release: () => {
      if (!ready) throw new Error('Missing panorama readiness message');
      ready();
    },
  };
}

async function shutterHandoff(page: Page, release: () => void) {
  const shutter = page.locator('.loading-veil');
  const flag = shutter.locator('.rules img');
  // Test the exit from a settled shutter, not the transition into the round.
  await shutter.locator('.title-block').evaluate(async (title) => {
    await Promise.all(title.getAnimations().map((animation) => animation.finished));
  });
  await flag.click();
  await expectPreview(flag);
  // Observe the exact handoff in the page, before a 150ms closing animation could mask a bug.
  await shutter.evaluate((veil) => {
    const observer = new MutationObserver(() => {
      if (!veil.classList.contains('parting')) return;
      observer.disconnect();
      const canvas = document.querySelector('.fake-pano-canvas');
      if (!canvas) return;
      const clear =
        !document.querySelector('[data-testid="flag-preview"]') &&
        document.elementFromPoint(innerWidth / 2, innerHeight / 2) === canvas;
      canvas.setAttribute('data-handoff', clear ? 'clear' : 'blocked');
      canvas.addEventListener(
        'pointerdown',
        () => {
          canvas.setAttribute('data-first-input', 'received');
        },
        { once: true },
      );
    });
    observer.observe(veil, { attributeFilter: ['class'] });
  });
  release();
  const canvas = page.locator('.fake-pano-canvas');
  await expect(canvas).toHaveAttribute('data-handoff', 'clear', { timeout: 12_000 });
  const center = await page.evaluate(() => ({ x: innerWidth / 2, y: innerHeight / 2 }));
  await page.mouse.click(center.x, center.y);
  await expect(canvas).toHaveAttribute('data-first-input', 'received');
}

async function layout(flag: Locator) {
  return flag.evaluate((image) => {
    const label = document.createRange();
    const button = image.closest('button');
    if (!button) throw new Error('Missing replay link');
    label.selectNodeContents(button);
    label.setStartAfter(image);
    const extents = [];
    for (let el: HTMLElement | null = button; el; el = el.parentElement) {
      extents.push([el.scrollLeft, el.scrollTop, el.scrollWidth, el.scrollHeight]);
    }
    const bounds = ({ x, y, width, height }: DOMRect) => ({ x, y, width, height });
    return {
      flag: bounds(image.getBoundingClientRect()),
      label: bounds(label.getBoundingClientRect()),
      extents,
    };
  });
}

// Value: protects=4x bounds, edge clamp, unchanged flag, label and scroll extents at both widths;
// fails_when=preview clips, moves a cell or introduces scrolling; why_new=layout test covers closed
// flags only; seam=fake final standings; no_claim=physical devices.
async function matrixLayout(page: Page, flag: Locator, width: number) {
  await page.setViewportSize({ width, height: 540 });
  await flag.evaluate(async (el) => {
    await document.fonts.ready;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    window.scrollBy({ top: el.getBoundingClientRect().top - 6, behavior: 'instant' });
  });
  const before = await layout(flag);
  await flag.click();
  await expectPreview(flag);
  expect(before.label.width).toBeGreaterThan(0);
  expect(before.label.x).toBeGreaterThanOrEqual(before.flag.x + before.flag.width);
  expect(before.flag.y).toBeGreaterThanOrEqual(0);
  expect(before.flag.y).toBeLessThan(1.5 * before.flag.height);
  await expect(page.getByTestId('flag-preview')).toHaveCSS('top', '0px');
  expect(await layout(flag)).toEqual(before);
  await dismiss(page);
  expect(await layout(flag)).toEqual(before);
  if (width === 1280) {
    await flag.click();
    await expectPreview(flag);
    await expectScrollDismissal(page.locator('html'), () =>
      page.evaluate(() => {
        window.scrollBy(0, -2);
      }),
    );
    await expect(flag).toBeInViewport({ ratio: 1 });
  }
}

// A native click can retarget to the host when the pointer crosses the image edge.
async function releaseInGap(flag: Locator, replay: Locator) {
  const { mouse } = flag.page();
  const { x, y } = await flag.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const x = Math.floor(rect.right);
    const y = rect.top + rect.height / 2;
    if (
      document.elementFromPoint(x - 1, y) !== el ||
      document.elementFromPoint(x + 2, y) !== el.closest('button')
    ) {
      throw new Error('Expected an exposed flag and replay button gap');
    }
    return { x, y };
  });
  await mouse.move(x - 1, y);
  await mouse.down();
  await mouse.move(x + 2, y);
  await mouse.up();
  await expect(replay).not.toBeFocused();
  await expectPreview(flag);
  await dismiss(flag.page());
}

async function dismissOnDisabled(replay: Locator) {
  const page = replay.page();
  const toggle = replay.getByRole('button', { name: 'Показать ход догадок' });
  await expect(toggle).toBeDisabled();
  const flag = replay.locator('.countries strong:not(.hidden) img');
  await flag.click();
  await expectPreview(flag);
  const { x, y } = await toggle.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const x = rect.left + 5;
    const y = rect.top + rect.height / 2;
    if (document.elementFromPoint(x, y) !== el) throw new Error('Expected disabled button padding');
    return { x, y };
  });
  await page.mouse.click(x, y);
  await expect(page.getByTestId('flag-preview')).toHaveCount(0);
}

async function finalFlags(page: Page) {
  const round = page.getByRole('button', { name: /Открыть разбор.*Р1/ });
  const replay = page.getByRole('region', { name: 'Разбор партии', exact: true });
  const flag = round.locator('img');
  await expect(flag).toBeVisible();
  await flag.evaluate((el) => {
    el.scrollIntoView({ block: 'center' });
  });
  await expectPointerHit(flag);
  await flag.click();
  await expectPreview(flag);
  await expectPointerHit(page.getByTestId('flag-preview'));
  await expect(replay).not.toBeFocused();
  await capture(page, 'flag-preview-final');
  await page.setViewportSize({ width: 1100, height: 720 });
  await expectPreview(flag);
  await page.getByTestId('flag-preview').click();
  await expect(page.getByTestId('flag-preview')).toHaveCount(0);
  await expect(replay).not.toBeFocused();
  for (const width of [320, 1280]) await matrixLayout(page, flag, width);
  await releaseInGap(flag, replay);
  // Aim at the number, not at the centre of a button that also contains an image.
  const point = await round.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    return { x: rect.width - 7, y: rect.height / 2 };
  });
  await round.click({ position: point });
  await expect(replay).toBeFocused();
  await inspect(replay.locator('.countries strong:not(.hidden) img'));
  await dismissOnDisabled(replay);
  await round.focus();
  await page.keyboard.press('Enter');
  await expect(replay).toBeFocused();
}

// Value: protects=shutter release, result toolbar, matrix and replay mouse and keyboard actions;
// fails_when=the first panorama input is eaten or a flag jumps to replay; why_new=targets images,
// not the surrounding buttons; seam=fake solo match; no_claim=real panoramas or all browser engines.
test('flags release panorama input on shutter exit and keep replay opt-in', async ({ page }) => {
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  try {
    const panorama = await holdPanorama(page);
    await join(page, app.hostUrl);
    await closeLobbyDialog(await chooseJapan(page));
    await page.getByRole('button', { name: 'Начать', exact: true }).click();
    await panorama.waitForLoad();
    await shutterHandoff(page, panorama.release);
    const canvas = page.getByTestId('fake-guess-map').locator('canvas');
    await canvas.click({ position: { x: 80, y: 80 } });
    await page.getByRole('button', { name: 'Угадать', exact: true }).click();
    await inspect(page.locator('.round-header .location img'));
    await page.getByRole('button', { name: 'К итогам', exact: true }).click();
    await finalFlags(page);
  } finally {
    await app.stop();
  }
});

async function archiveMatrix(dialog: Locator) {
  const page = dialog.page();
  const matrix = dialog.getByRole('region', { name: 'Очки по раундам' });
  const territory = matrix.getByRole('button', { name: /Гуам · Р4/ }).locator('img');
  await expect(territory).toHaveAttribute('src', /\/gu(?:-[\w-]+)?\.svg$/);
  const first = dialog.getByRole('button', { name: 'Раунд 1 · Япония', exact: true });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await inspect(territory);
  await expect(first).toHaveAttribute('aria-pressed', 'true');

  await page.setViewportSize({ width: 320, height: 720 });
  const flag = matrix.getByRole('button', { name: /Япония · Р1/ }).locator('img');
  await flag.evaluate((el) => {
    const scroll = el.closest('.table-scroll');
    if (!scroll) throw new Error('Missing matrix scrollport');
    scroll.scrollLeft = 0;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
  });
  await flag.click();
  await expectPreview(flag);
  const scrollport = matrix.locator('.table-scroll');
  await expectScrollDismissal(scrollport, () =>
    scrollport.evaluate((el) => {
      el.scrollBy(2, 0);
    }),
  );
  await expect(flag).toBeInViewport({ ratio: 1 });
  await flag.click();
  await expectPreview(flag);
  // Keep the image inside the scrollport, entirely under the pinned participant header.
  const covered = await flag.evaluate((el) => {
    const scroll = el.closest('.table-scroll');
    const sticky = scroll?.querySelector('th.sticky-col');
    if (!scroll || !sticky) throw new Error('Missing sticky matrix header');
    const header = sticky.getBoundingClientRect();
    scroll.scrollLeft += Math.ceil(el.getBoundingClientRect().right - header.right) + 2;
    const rect = el.getBoundingClientRect();
    return (
      rect.left >= header.left &&
      rect.right <= header.right &&
      rect.top >= header.top &&
      rect.bottom <= header.bottom
    );
  });
  expect(covered).toBe(true);
  await expect(page.getByTestId('flag-preview')).toHaveCount(0);
}

// Value: protects=the six statistics placements and their dialog and replay actions;
// fails_when=flag hits navigate or Escape closes statistics; why_new=uses a country-specific
// archive with paired guesses and pin history; seam=fake archive; no_claim=all browser engines.
test('statistics flags keep the archive open and leave entries actionable', async ({ page }) => {
  const app = await startIsolatedFakeServer();
  try {
    await join(page, app.hostUrl);
    await seedFlagHistory(app);
    await page.goto(app.hostUrl);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика', exact: true });
    const region = (name: string) => dialog.getByRole('region', { name, exact: true });
    for (const name of [
      'Недавние партии',
      'Перемещения метки',
      'Сравнение с соперниками',
      'Результаты по странам',
      'Результаты по режимам',
    ]) {
      await test.step(name, async () => {
        await inspect(region(name).locator('img:visible').first());
        await expect(region(name)).toBeVisible();
        await expect(region('Разбор партии')).toHaveCount(0);
      });
    }
    await dialog.getByRole('button', { name: 'Прошлые игры', exact: true }).click();
    const history = region('Результаты партий');
    const flag = history.locator('img');
    await flag.click();
    await expectPreview(flag);
    const entry = history.getByRole('button', { name: /^\d{1,2} / });
    await entry.click();
    await expect(page.getByTestId('flag-preview')).toHaveCount(0);
    await expect(history).toBeVisible();
    await expect(region('Разбор партии')).toHaveCount(0);
    await entry.press('Enter');
    await expect(region('Разбор партии')).toBeVisible();
    await archiveMatrix(dialog);
  } finally {
    await app.stop();
  }
});
