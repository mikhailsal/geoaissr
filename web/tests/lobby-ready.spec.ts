// The lobby's primary action and the cue for the last guest everyone waits for (#180).
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { assertAxeClean, startIsolatedFakeServer, type StartedFakeApp } from './helpers';
import { roomBots } from './full-room';
import { capture } from './results-screens';

const PROMPT = 'Вы не готовы. Подтвердить готовность';

async function join(page: Page, url: string, nick: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(nick);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
  await expect(page.locator('.seats:not([inert])')).toBeVisible({ timeout: 15_000 });
  const notice = page.getByRole('button', { name: 'Понятно', exact: true });
  if (await notice.isVisible()) await notice.click();
}

const readyButton = (page: Page): Locator =>
  page.getByRole('button', { name: 'Я готов', exact: true });
const prompt = (page: Page): Locator => page.getByRole('button', { name: PROMPT, exact: true });
const label = (page: Page, nick: string): Locator =>
  page.getByRole('article', { name: nick, exact: true }).locator('.readiness');

interface HeldRequest {
  seq: number;
  deliver: () => void;
  refuse: () => void;
}

/** Holds every readiness request of a page until the test delivers or refuses it. */
async function holdReadiness(page: Page): Promise<HeldRequest[]> {
  const held: HeldRequest[] = [];
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (client) => {
      const room = client.connectToServer();
      client.onMessage((message) => {
        const { type, seq } = JSON.parse(message.toString()) as { type: string; seq: number };
        if (type !== 'lobby_ready') {
          room.send(message);
          return;
        }
        held.push({
          seq,
          deliver: () => {
            room.send(message);
          },
          refuse: () => {
            client.send(
              JSON.stringify({ type: 'ack', serverNow: Date.now(), seq, result: 'invalid' }),
            );
          },
        });
      });
    },
  );
  return held;
}

async function openRoom(browser: Browser, app: StartedFakeApp): Promise<[Page, Page, Page]> {
  // axe needs pages of an explicit context.
  const open = async (hasTouch: boolean): Promise<Page> =>
    (await browser.newContext({ hasTouch })).newPage();
  const [host, last, other] = [await open(false), await open(true), await open(false)];
  await join(host, app.hostUrl, 'Оля');
  return [host, last, other];
}

test('the last guest confirms from the bubble once, retries a refusal and settles the host warning', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ seedBot: true });
  const [host, last, other] = await openRoom(browser, app);
  try {
    const held = await holdReadiness(last);
    await join(last, app.guestUrl, 'Дима');
    // Alone with the host there is nobody to hold up.
    await expect(label(last, 'Дима')).toHaveText('Не готов');
    await join(other, app.guestUrl, 'Лена');
    await expect(label(last, 'Лена')).toHaveText('Не готов');
    await expect(prompt(last)).toHaveCount(0);
    await readyButton(other).click();
    await expect(prompt(last)).toHaveText('Вы не готовы');
    await expect(last.getByText('Все ждут вас', { exact: true })).toBeVisible();
    await expect(label(last, 'Лена')).toHaveText('✓ Готов');
    for (const page of [host, other]) {
      await expect(label(page, 'Дима')).toHaveText('Не готов');
      await expect(prompt(page)).toHaveCount(0);
      await expect(page.locator('.readiness')).toHaveCount(2);
    }
    await host.getByRole('button', { name: 'Начать', exact: true }).click();
    const warning = host.getByRole('dialog', { name: 'Не все готовы' });
    await expect(warning).toContainText('Дима');

    await prompt(last).focus();
    await last.keyboard.press('Enter');
    await expect(prompt(last)).toHaveCount(0);
    await expect(last.getByRole('button', { name: 'Отправляем…', exact: true })).toBeDisabled();
    await expect(last.getByRole('group', { name: 'Начало партии' })).toBeFocused();
    await last.keyboard.press('Enter');
    await last.keyboard.press('Space');
    expect(held).toHaveLength(1);
    await expect(last.getByRole('button', { name: 'Вы готовы', exact: true })).toHaveCount(0);
    await expect(warning).toContainText('Дима');

    held[0]?.refuse();
    await expect(last.getByText('Не получилось. Повторите', { exact: true })).toBeVisible();
    await prompt(last).focus();
    await last.keyboard.press('Space');
    await expect.poll(() => held.length).toBe(2);
    held[1]?.deliver();
    await expect(last.getByRole('button', { name: 'Вы готовы', exact: true })).toBeDisabled();
    await expect(warning).toHaveCount(0);
    await expect(label(host, 'Дима')).toHaveText('✓ Готов');
  } finally {
    await Promise.all([host, last, other].map((page) => page.context().close()));
    await app.stop();
  }
});

test('the bubble answers a tap without touching the character and follows the room', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ seedBot: true });
  const [host, last, other] = await openRoom(browser, app);
  try {
    const held = await holdReadiness(last);
    await join(last, app.guestUrl, 'Дима');
    await join(other, app.guestUrl, 'Лена');
    await readyButton(other).click();
    await expect(prompt(last)).toBeVisible();
    // Without another ready guest the cue is stale at once.
    await other.close();
    await expect(prompt(last)).toHaveCount(0);
    await expect(last.getByText('Все ждут вас', { exact: true })).toHaveCount(0);
    await expect(label(last, 'Дима')).toHaveText('Не готов');

    const third = await browser.newPage();
    await join(third, app.guestUrl, 'Марс');
    await readyButton(third).click();
    await last.setViewportSize({ width: 375, height: 812 });
    await prompt(last).tap();
    await expect.poll(() => held.length).toBe(1);
    await expect(last.getByRole('dialog')).toHaveCount(0);
    await expect(last.locator('article[data-gesture]')).toHaveCount(0);
    held[0]?.refuse();
    // The main button is the same action.
    await expect(readyButton(last)).toBeEnabled();
    await readyButton(last).click();
    await expect.poll(() => held.length).toBe(2);
    held[1]?.deliver();
    await expect(last.getByRole('button', { name: 'Вы готовы', exact: true })).toBeDisabled();
    await expect(label(last, 'Дима')).toHaveText('✓ Готов');
    await third.close();
  } finally {
    await Promise.all([host, last].map((page) => page.context().close()));
    await app.stop();
  }
});

test('a cue that ends remotely hands focus to the main button, which stays put after a refusal', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ seedBot: true });
  const [host, last, other] = await openRoom(browser, app);
  try {
    const held = await holdReadiness(last);
    await join(last, app.guestUrl, 'Дима');
    await join(other, app.guestUrl, 'Лена');
    await readyButton(other).click();
    const own = last.getByRole('button', { name: 'Мой персонаж: Дима', exact: true });
    await expect(own).toHaveAccessibleDescription('Не готов');
    await prompt(last).focus();
    await other.close();
    await expect(prompt(last)).toHaveCount(0);
    await expect(readyButton(last)).toBeFocused();

    const place = await readyButton(last).boundingBox();
    const waiting = last.getByText('Ждём хоста: Оля', { exact: true });
    await expect(waiting).toBeVisible();
    await last.keyboard.press('Enter');
    await expect.poll(() => held.length).toBe(1);
    held[0]?.refuse();
    await expect(last.getByText('Не получилось. Повторите', { exact: true })).toBeVisible();
    await expect(waiting).toHaveCount(0);
    expect(await readyButton(last).boundingBox()).toEqual(place);

    await readyButton(last).click();
    await expect.poll(() => held.length).toBe(2);
    held[1]?.deliver();
    await expect(own).toHaveAccessibleDescription('Готов');
  } finally {
    await Promise.all([host, last].map((page) => page.context().close()));
    await app.stop();
  }
});

/** Cuts a page off the room until the test lets it back in. */
async function controlConnection(page: Page): Promise<{ cut: () => void; restore: () => void }> {
  let online = true;
  let hangUp = (): void => undefined;
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (client) => {
      if (!online) {
        void client.close({ code: 1012 });
        return;
      }
      const room = client.connectToServer();
      hangUp = () => {
        void client.close({ code: 1012 });
        // A page may only close with 1000 or 3000-4999; another code leaves the socket open.
        void room.close({ code: 4000 });
      };
    },
  );
  return {
    cut: () => {
      online = false;
      hangUp();
    },
    restore: () => {
      online = true;
    },
  };
}

test('a guest cut off from the room gets no cue until the current room asks again', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ seedBot: true });
  const [host, last, other] = await openRoom(browser, app);
  const late = await browser.newPage();
  try {
    const connection = await controlConnection(last);
    await join(last, app.guestUrl, 'Дима');
    await join(other, app.guestUrl, 'Лена');
    await readyButton(other).click();
    await expect(prompt(last)).toBeVisible();

    connection.cut();
    await expect(prompt(last)).toHaveCount(0);
    await expect(readyButton(last)).toBeDisabled();
    await expect(label(other, 'Дима')).toHaveCount(0);
    // The room changes while the guest is away: they are no longer the last one.
    await join(late, app.guestUrl, 'Марс');
    connection.restore();
    await expect(readyButton(last)).toBeEnabled({ timeout: 15_000 });
    await expect(label(last, 'Марс')).toHaveText('Не готов');
    await expect(prompt(last)).toHaveCount(0);
    await readyButton(late).click();
    await expect(prompt(last)).toBeVisible();
  } finally {
    await late.close();
    await Promise.all([host, last, other].map((page) => page.context().close()));
    await app.stop();
  }
});

test('the bubble stays by the head of its character in a room of three', async ({ browser }) => {
  const app = await startIsolatedFakeServer({ bots: [] });
  const [host, last, other] = await openRoom(browser, app);
  try {
    await join(last, app.guestUrl, 'Дима');
    await join(other, app.guestUrl, 'Лена');
    await readyButton(other).click();
    await expect(prompt(last)).toBeVisible();
    await expect(last.getByRole('article')).toHaveCount(3);
    const own = last.getByRole('article', { name: 'Дима', exact: true });
    for (const [width, height] of [
      [375, 812],
      [580, 900],
      [1280, 720],
    ] as const) {
      await last.setViewportSize({ width, height });
      // The feet stand 5% above the lower edge, and the bubble 1.28 widths above the feet.
      const heads = () =>
        own.evaluate((performer) => {
          const figure = performer.querySelector('.figure')?.getBoundingClientRect();
          const bubble = performer.querySelector('.ready-prompt')?.getBoundingClientRect();
          if (!figure || !bubble) return NaN;
          const feet = figure.bottom - 0.05 * performer.getBoundingClientRect().height;
          return (feet - bubble.bottom) / figure.width;
        });
      await expect.poll(heads, { message: `above the face at ${width}px` }).toBeGreaterThan(1.1);
      await expect.poll(heads, { message: `near the head at ${width}px` }).toBeLessThan(1.35);
      await expect.poll(() => stageProblems(last), { message: `${width}px stage` }).toEqual([]);
      await capture(last, `lobby-ready-three-${width}`);
    }
    // Without motion both cues keep a steady glow.
    await last.emulateMedia({ reducedMotion: 'reduce' });
    for (const cue of [readyButton(last), prompt(last)]) {
      await expect(cue).not.toHaveCSS('box-shadow', 'none');
    }
  } finally {
    await Promise.all([host, last, other].map((page) => page.context().close()));
    await app.stop();
  }
});

/** Controls and labels that leave the viewport, are covered, or cover each other. */
function stageProblems(page: Page): Promise<string[]> {
  return page.getByRole('region', { name: 'Сцена лобби' }).evaluate((stage) => {
    const issues: string[] = [];
    const root = document.documentElement;
    if (root.scrollHeight > innerHeight || root.scrollWidth > innerWidth) issues.push('scrolls');
    const boxes = (query: string) =>
      [...stage.querySelectorAll<HTMLElement>(query)].map((element) => ({
        element,
        box: element.getBoundingClientRect(),
      }));
    const buttons = boxes('.nameplate, .figure button, .ready-prompt, .action-area button');
    for (const { element, box } of [...buttons, ...boxes('.readiness, .ready-footer [role]')]) {
      const name = element.getAttribute('aria-label') ?? element.textContent.trim();
      if (box.left < -0.5 || box.top < 0 || box.right > innerWidth + 0.5) issues.push(name);
      if (box.bottom > innerHeight) issues.push(`${name} below the viewport`);
      if (element.scrollWidth > element.clientWidth + 1 && element.matches('.readiness, [role]')) {
        issues.push(`${name} overflows`);
      }
    }
    for (const { element, box } of buttons) {
      // A figure stands at the foot of its turn target, which can be much taller.
      const middle = element.matches('.figure button')
        ? Math.min(box.height / 2, box.width * 0.6)
        : box.height / 2;
      const hit = document.elementFromPoint(box.x + box.width / 2, box.bottom - middle);
      if (!element.contains(hit)) issues.push(`${element.ariaLabel ?? ''} is covered`);
    }
    const labels = boxes('.readiness');
    for (const { element, box } of labels) {
      for (const { element: other, box: rival } of [...labels, ...boxes('.wins-plate')]) {
        const apart =
          box.right <= rival.left ||
          rival.right <= box.left ||
          box.bottom <= rival.top ||
          rival.bottom <= box.top;
        if (other !== element && !apart) issues.push(`${element.textContent.trim()} overlaps`);
      }
    }
    return issues;
  });
}

async function expectAction(page: Page, name: string, width: number, height: number) {
  const button = page.getByRole('button', { name, exact: true });
  await expect(button).toBeVisible();
  const settings = page.getByRole('button', { name: 'Настройки партии', exact: true });
  const [action, summary] = await Promise.all([button.boundingBox(), settings.boundingBox()]);
  if (!action || !summary) throw new Error('Missing lobby action');
  expect(action.height).toBeGreaterThanOrEqual(44);
  if (width > 1080 && height >= 720) {
    expect(action.width).toBeGreaterThanOrEqual(240);
    expect(action.width).toBeLessThanOrEqual(280);
    expect(action.height).toBeGreaterThanOrEqual(64);
    expect(action.height).toBeLessThanOrEqual(72);
    expect(summary.width).toBeCloseTo(action.width, 0);
    expect(summary.x).toBeCloseTo(action.x, 0);
    expect(summary.y + summary.height).toBeLessThanOrEqual(action.y);
    const type = await button.evaluate((element) => {
      const { fontSize, fontWeight } = getComputedStyle(element);
      return [parseFloat(fontSize), Number(fontWeight)] as const;
    });
    expect(type[0]).toBeGreaterThanOrEqual(18);
    expect(type[1]).toBeGreaterThanOrEqual(700);
  }
  return action;
}

const SIZES = [
  [1280, 720],
  [1366, 768],
  [1920, 1080],
  // Narrow desktops stack the settings above the action.
  [1180, 820],
  [375, 812],
  [812, 375],
] as const;

async function captureBefore(page: Page, state: 'none-ready' | 'last-unready'): Promise<void> {
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request') return;
  await expect(label(page, 'Дима')).toHaveText(
    state === 'none-ready' ? 'Не готов' : 'Вы не готовы',
  );
  await expect(label(page, 'Картограф океана')).toHaveText(
    state === 'none-ready' ? 'Не готов' : '✓ Готов',
  );
  await expect(prompt(page)).toHaveCount(state === 'none-ready' ? 0 : 1);
  const stage = page.getByRole('region', { name: 'Сцена лобби' });
  for (const [width, height] of [
    [3840, 2160],
    [5120, 1440],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(stage).toHaveCSS('min-height', `${height}px`);
    await expect(stage.locator('article canvas[data-avatar-renderer]:visible')).toHaveCount(7);
    await expect(page.getByText('Загружаем персонажей', { exact: true })).toHaveCount(0);
    // Container units can lag the seats by a paint after a resize.
    await expect
      .poll(() =>
        stage.evaluate(async (root) => {
          await document.fonts.ready;
          const layout = async () => {
            await new Promise<number>((resolve) => requestAnimationFrame(resolve));
            return JSON.stringify(
              Array.from(
                root.querySelectorAll('.seats, article, .figure, .ready-prompt, .action-area'),
                (node) => node.getBoundingClientRect(),
              ),
            );
          };
          return (await layout()) === (await layout());
        }),
      )
      .toBe(true);
    await capture(page, `lobby-before-${state}-${width}x${height}`);
  }
}

test('the primary action keeps its place and leaves the stage clear at every size', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ bots: roomBots().slice(0, 4) });
  const [host, last, other] = await openRoom(browser, app);
  try {
    const held = await holdReadiness(last);
    await join(last, app.guestUrl, 'Дима');
    await join(other, app.guestUrl, 'Картограф океана');
    await captureBefore(last, 'none-ready');
    await readyButton(other).click();
    await expect(prompt(last)).toBeVisible();
    await captureBefore(last, 'last-unready');
    const before = new Map<number, Awaited<ReturnType<typeof expectAction>>>();
    for (const [width, height] of SIZES) {
      for (const page of [host, last]) await page.setViewportSize({ width, height });
      await expect.poll(() => stageProblems(last), { message: `${width}px guest` }).toEqual([]);
      await expect.poll(() => stageProblems(host), { message: `${width}px host` }).toEqual([]);
      before.set(width, await expectAction(last, 'Я готов', width, height));
      await expectAction(host, 'Начать', width, height);
      await capture(last, `lobby-ready-last-${width}`);
      await capture(host, `lobby-ready-host-${width}`);
    }
    const glow = () =>
      Promise.all(
        [readyButton(last), prompt(last)].map((cue) =>
          cue.evaluate((element) => getComputedStyle(element).animationName !== 'none'),
        ),
      );
    expect(await glow()).toEqual([true, true]);
    await last.emulateMedia({ reducedMotion: 'reduce' });
    expect(await glow()).toEqual([false, false]);
    await assertAxeClean(last, 'lobby with the ready prompt');

    await readyButton(last).click();
    await expect.poll(() => held.length).toBe(1);
    await expectSamePlace(last, 'Отправляем…', before);
    held[0]?.deliver();
    await expectSamePlace(last, 'Вы готовы', before);
    await assertAxeClean(last, 'lobby with confirmed readiness');
    await capture(last, 'lobby-ready-confirmed');
  } finally {
    await Promise.all([host, last, other].map((page) => page.context().close()));
    await app.stop();
  }
});

async function expectSamePlace(
  page: Page,
  name: string,
  before: ReadonlyMap<number, unknown>,
): Promise<void> {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    // poll() does not retry when its callback throws, and the layout can trail the new viewport.
    await expect(async () => {
      const action = await expectAction(page, name, width, height);
      expect(action, `${name} at ${width}px`).toEqual(before.get(width));
    }).toPass({ timeout: 5_000 });
  }
}
