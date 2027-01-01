// The lobby's primary action and the cue for the last guest everyone waits for (#180).
import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { test, ruContext, ruPage } from './russian-ui';
import { assertAxeClean, startIsolatedFakeServer, type StartedFakeApp } from './helpers';
import { roomWire } from './lobby-readiness-wire';
import { roomBots } from './full-room';
import { capture } from './results-screens';

async function join(page: Page, url: string, nick: string, showNotice = false): Promise<void> {
  await page.goto(url);
  if ((page.viewportSize()?.width ?? 900) < 900)
    await page.getByRole('button', { name: 'Всё равно войти' }).click();
  await page.getByLabel('Ваше имя').fill(nick);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
  await expect(page.locator('.seats:not([inert])')).toBeVisible({ timeout: 15_000 });
  const notice = page.getByRole('button', { name: 'Понятно', exact: true });
  if (showNotice) await expect(notice).toBeVisible();
  else if (await notice.isVisible()) await notice.click();
}

const readyButton = (page: Page): Locator =>
  page.getByRole('button', { name: 'Я готов', exact: true });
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
    (await ruContext(browser, { hasTouch })).newPage();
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
    await both(last, readyLabel);
    await expectCue(last, false);
    await join(other, app.guestUrl, 'Лена');
    await expect(label(last, 'Лена')).toHaveText('Не готов');
    await both(last, readyLabel);
    await expectCue(last, false);
    await readyButton(other).click();
    await expectCue(last, true);
    await both(last, readyLabel);
    await expect(last.getByText('Все ждут вас', { exact: true })).toBeVisible();
    await expect(label(last, 'Лена')).toHaveText('✓ Готов');
    for (const page of [host, other]) {
      await expect(label(page, 'Дима')).toHaveText('Не готов');
      await expect(label(page, 'Дима').getByRole('button')).toHaveCount(0);
      await expect(page.locator('.readiness')).toHaveCount(2);
    }
    await expect(overhead(host)).toHaveCount(0);
    await both(other, cancelLabel);
    await expectCue(other, false);
    await host.getByRole('button', { name: 'Начать', exact: true }).click();
    const warning = host.getByRole('dialog', { name: 'Не все готовы' });
    await expect(warning).toContainText('Дима');

    await overhead(last).focus();
    await last.keyboard.press('Enter');
    await both(last, 'Отправляем…', true);
    await expectCue(last, false);
    await expect(last.getByRole('group', { name: 'Начало партии' })).toBeFocused();
    await last.keyboard.press('Enter');
    await last.keyboard.press('Space');
    expect(held).toHaveLength(1);
    await expect(last.getByRole('button', { name: cancelLabel, exact: true })).toHaveCount(0);
    await expect(warning).toContainText('Дима');

    held[0]?.refuse();
    await expect(last.getByText('Не получилось. Повторите', { exact: true })).toBeVisible();
    await both(last, readyLabel);
    await expect(overhead(last)).toBeFocused();
    await last.keyboard.press('Space');
    await expect.poll(() => held.length).toBe(2);
    held[1]?.deliver();
    await both(last, cancelLabel);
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
    await expectCue(last, true);
    await both(last, readyLabel);
    // Without another ready guest the cue is stale at once.
    await other.close();
    await expectCue(last, false);
    await expect(last.getByText('Все ждут вас', { exact: true })).toHaveCount(0);
    await both(last, readyLabel);

    const third = await ruPage(browser);
    await join(third, app.guestUrl, 'Марс');
    await readyButton(third).click();
    await expectCue(last, true);
    await last.setViewportSize({ width: 375, height: 812 });
    await overhead(last).tap();
    await expect.poll(() => held.length).toBe(1);
    await both(last, 'Отправляем…', true);
    await expect(last.getByRole('dialog')).toHaveCount(0);
    await expect(last.locator('article[data-gesture]')).toHaveCount(0);
    held[0]?.refuse();
    // The main button is the same action.
    await expect(readyButton(last)).toBeEnabled();
    await readyButton(last).click();
    await expect.poll(() => held.length).toBe(2);
    held[1]?.deliver();
    await both(last, cancelLabel);
    await expect(label(third, 'Дима')).toHaveText('✓ Готов');
    await overhead(last).tap();
    await both(last, readyLabel);
    await expectCue(last, false);
    await expect(label(third, 'Дима')).toHaveText('Не готов');
    await third.close();
  } finally {
    await Promise.all([host, last].map((page) => page.context().close()));
    await app.stop();
  }
});

test('ending the cue remotely keeps overhead focus; the main button stays put after a refusal', async ({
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
    await expectCue(last, true);
    await overhead(last).focus();
    await other.close();
    await expectCue(last, false);
    await both(last, readyLabel);
    await expect(overhead(last)).toBeFocused();
    await readyButton(last).focus();
    await expect(readyButton(last)).toBeFocused();

    const place = await readyButton(last).boundingBox();
    const waiting = last.getByText('Ждём хоста: Оля', { exact: true });
    await expect(waiting).toBeVisible();
    await last.keyboard.press('Enter');
    await expect.poll(() => held.length).toBe(1);
    held[0]?.refuse();
    await expect(last.getByText('Не получилось. Повторите', { exact: true })).toBeVisible();
    await expect(waiting).toHaveCount(0);
    await expect(readyButton(last)).toBeFocused();
    expect(await readyButton(last).boundingBox()).toEqual(place);

    await readyButton(last).click();
    await expect.poll(() => held.length).toBe(2);
    held[1]?.deliver();
    await both(last, cancelLabel);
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
  const late = await ruPage(browser);
  try {
    const connection = await controlConnection(last);
    await join(last, app.guestUrl, 'Дима');
    await join(other, app.guestUrl, 'Лена');
    await readyButton(other).click();
    await expectCue(last, true);
    await both(last, readyLabel);

    connection.cut();
    await expectCue(last, false);
    await both(last, readyLabel, true);
    await expect(readyButton(last)).toBeDisabled();
    await expect(last.locator('.status-banner')).toContainText('Переподключаемся');
    await expect.poll(() => actionProblems(last)).toEqual([]);
    await expect(label(other, 'Дима')).toHaveCount(0);
    // The room changes while the guest is away: they are no longer the last one.
    await join(late, app.guestUrl, 'Марс');
    connection.restore();
    await expect(readyButton(last)).toBeEnabled({ timeout: 15_000 });
    await expect(label(last, 'Марс')).toHaveText('Не готов');
    await both(last, readyLabel);
    await expectCue(last, false);
    await readyButton(late).click();
    await expectCue(last, true);
    await both(last, readyLabel);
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
    await expectCue(last, true);
    await both(last, readyLabel);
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
    for (const cue of [readyButton(last), overhead(last)]) {
      await expect(cue).toHaveCSS('animation-name', 'none');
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
  const button = footer(page).and(page.getByRole('button', { name, exact: true }));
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

test('the primary action keeps its place and leaves the stage clear at every size', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ bots: roomBots().slice(0, 4) });
  const [host, last, other] = await openRoom(browser, app);
  try {
    const held = await holdReadiness(last);
    await join(last, app.guestUrl, 'Дима');
    await join(other, app.guestUrl, 'Картограф океана');
    await readyButton(other).click();
    await expectCue(last, true);
    await both(last, readyLabel);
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
        [readyButton(last), overhead(last)].map((cue) =>
          cue.evaluate((element) => getComputedStyle(element).animationName !== 'none'),
        ),
      );
    expect(await glow()).toEqual([true, true]);
    await last.emulateMedia({ reducedMotion: 'reduce' });
    expect(await glow()).toEqual([false, false]);
    await assertAxeClean(last, 'lobby with the ready prompt');

    await readyButton(last).click();
    await expect.poll(() => held.length).toBe(1);
    await both(last, 'Отправляем…', true);
    await expectSamePlace(last, 'Отправляем…', before);
    held[0]?.deliver();
    await both(last, cancelLabel);
    await expectSamePlace(last, cancelLabel, before);
    await assertAxeClean(last, 'lobby with confirmed readiness');
    await capture(last, 'lobby-ready-confirmed');
    await overhead(last).tap();
    await both(last, readyLabel);
    await expectCue(last, false);
    await expectSamePlace(last, 'Я готов', before);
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

const cancelLabel = '✓ Готов · Отменить';
const readyLabel = 'Я готов!';
const overhead = (page: Page) => page.locator('button.ready-prompt');
const footer = (page: Page) => page.locator('.ready-footer button');
const reminder = (page: Page) => page.getByText('Все ждут вас', { exact: true });

async function both(page: Page, text: string, disabled = false) {
  for (const button of [overhead(page), footer(page)]) {
    await expect(button).toBeVisible();
    await expect(button).toHaveText(text);
    if (disabled) await expect(button).toBeDisabled();
    else await expect(button).toBeEnabled();
    if (text === cancelLabel) await expect(button).toHaveAccessibleName(/Отменить/u);
  }
}

function positions(page: Page) {
  return page.locator('.ready-prompt, .ready-footer button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    }),
  );
}

async function stillInPlace(page: Page, before: Awaited<ReturnType<typeof positions>>) {
  await expect
    .poll(async () => {
      const now = await positions(page);
      return before.map(({ x, y }, i) => {
        const current = now[i];
        return current && Math.abs(x - current.x) <= 2 && Math.abs(y - current.y) <= 2;
      });
    })
    .toEqual([true, true]);
}

async function expectCue(page: Page, active: boolean) {
  await expect(reminder(page)).toHaveCount(active ? 1 : 0);
  for (const button of [overhead(page), footer(page)]) {
    if (active) await expect(button).not.toHaveCSS('animation-name', 'none');
    else await expect(button).toHaveCSS('animation-name', 'none');
  }
}

test('with just the host a guest can alternate buttons and cancel in either direction', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ bots: [] });
  const [host, guest, other] = await openRoom(browser, app);
  try {
    const avatarCommands: string[] = [];
    guest.on('websocket', (socket) =>
      socket.on('framesent', ({ payload }) => {
        const { type } = JSON.parse(payload.toString()) as { type: string };
        if (['avatar_turn', 'avatar_spin', 'avatar_gesture'].includes(type))
          avatarCommands.push(type);
      }),
    );
    await join(guest, app.guestUrl, 'Дима', true);
    await both(guest, readyLabel);
    await expect.poll(() => stageProblems(guest)).toEqual([]);
    await expectCue(guest, false);
    await expect(overhead(host)).toHaveCount(0);
    await expect(label(host, 'Дима').getByRole('button')).toHaveCount(0);
    const before = await positions(guest);
    for (const [first, second] of [
      [overhead(guest), footer(guest)],
      [footer(guest), overhead(guest)],
    ] as const) {
      await first.focus();
      await guest.keyboard.press('Enter');
      await both(guest, cancelLabel);
      await expect(first).toBeFocused();
      await expect(label(host, 'Дима')).toHaveText('✓ Готов');
      await expect(host.getByText('Готовы: 1 из 1')).toBeVisible();
      await stillInPlace(guest, before);
      await second.focus();
      await guest.keyboard.press('Space');
      await both(guest, readyLabel);
      await expect(second).toBeFocused();
      await expect(label(host, 'Дима')).toHaveText('Не готов');
      await expect(host.getByText('Готовы: 0 из 1')).toBeVisible();
      await stillInPlace(guest, before);
    }
    await overhead(guest).tap();
    await both(guest, cancelLabel);
    await footer(guest).tap();
    await both(guest, readyLabel);
    await expect(guest.getByRole('button', { name: 'Понятно', exact: true })).toBeVisible();
    expect(avatarCommands).toEqual([]);
    await footer(host).click();
    await expect(host.getByRole('dialog', { name: 'Не все готовы' })).toContainText('Дима');
    await expect(guest.getByRole('dialog')).toHaveCount(0);
    await expect(guest.locator('article[data-gesture]')).toHaveCount(0);
  } finally {
    await Promise.all([host, guest, other].map((page) => page.context().close()));
    await app.stop();
  }
});

test('holding Enter through a confirmation sends one command per press on either action', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ bots: [] });
  const [host, guest, other] = await openRoom(browser, app);
  try {
    const commands: string[] = [];
    guest.on('websocket', (socket) =>
      socket.on('framesent', ({ payload }) => {
        const { type } = JSON.parse(payload.toString()) as { type: string };
        if (type === 'lobby_ready' || type === 'lobby_unready') commands.push(type);
      }),
    );
    await join(guest, app.guestUrl, 'Дима');
    for (const [button, confirmed, expected] of [
      [overhead(guest), cancelLabel, ['lobby_ready']],
      [footer(guest), readyLabel, ['lobby_ready', 'lobby_unready']],
    ] as const) {
      await button.focus();
      await guest.keyboard.down('Enter');
      await both(guest, confirmed);
      await expect(button).toBeFocused();
      // A second down without an up sets KeyboardEvent.repeat on the restored toggle.
      await guest.keyboard.down('Enter');
      await guest.keyboard.up('Enter');
      await both(guest, confirmed);
      expect(commands).toEqual(expected);
    }
  } finally {
    await Promise.all([host, guest, other].map((page) => page.context().close()));
    await app.stop();
  }
});

/** Delay cancellations in both directions, including a snapshot that outlives its ack. */
async function holdCancellations(page: Page) {
  const requests: { deliver: () => void; refuse: () => void }[] = [];
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (client) => {
      const room = client.connectToServer();
      const suppressed = new Set<number>();
      room.onMessage((message) => {
        const { type, seq } = JSON.parse(message.toString()) as { type: string; seq: number };
        if (type !== 'ack' || !suppressed.has(seq)) client.send(message);
      });
      client.onMessage((message) => {
        const { type, seq } = JSON.parse(message.toString()) as { type: string; seq: number };
        if (type !== 'lobby_unready') {
          room.send(message);
          return;
        }
        suppressed.add(seq);
        requests.push({
          deliver: () => {
            room.send(message);
          },
          refuse: () => {
            client.send(
              JSON.stringify({ type: 'ack', seq, result: 'invalid', serverNow: Date.now() }),
            );
          },
        });
      });
    },
  );
  return requests;
}

test('a late cancellation snapshot wins without an ack and survives a reload; stale refusal cannot settle retry', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ bots: [] });
  const [host, guest, other] = await openRoom(browser, app);
  try {
    await guest.clock.install();
    const held = await holdCancellations(guest);
    await join(guest, app.guestUrl, 'Дима');
    await join(other, app.guestUrl, 'Лена');
    await both(guest, readyLabel);
    await expectCue(guest, false);
    await footer(other).click();
    await expectCue(guest, true);
    await guest.emulateMedia({ reducedMotion: 'reduce' });
    for (const cue of [overhead(guest), footer(guest)]) {
      await expect(cue).toHaveCSS('animation-name', 'none');
      await expect(cue).not.toHaveCSS('box-shadow', 'none');
    }
    await overhead(guest).tap();
    await both(guest, cancelLabel);
    const before = await positions(guest);

    const failure = guest.getByText('Не получилось. Повторите', { exact: true });
    await footer(guest).tap();
    await both(guest, 'Отправляем…', true);
    await stillInPlace(guest, before);
    await overhead(guest).evaluate((button) => {
      if (button instanceof HTMLButtonElement) button.click();
    });
    await expect.poll(() => held.length).toBe(1);
    await guest.clock.fastForward(10_001);
    await expect(failure).toBeVisible();
    await both(guest, cancelLabel);
    await stillInPlace(guest, before);
    await overhead(guest).tap();
    await expect.poll(() => held.length).toBe(2);
    held[0]?.refuse();
    await both(guest, 'Отправляем…', true);
    await expect(label(host, 'Дима')).toHaveText('✓ Готов');
    held[1]?.refuse();
    await expect(failure).toBeVisible();
    await both(guest, cancelLabel);
    await footer(guest).tap();
    await expect.poll(() => held.length).toBe(3);
    await guest.clock.fastForward(10_001);
    await expect(failure).toBeVisible();
    held[2]?.deliver();
    await both(guest, readyLabel);
    await expect(failure).toHaveCount(0);
    await expectCue(guest, false);
    await stillInPlace(guest, before);
    await expect(label(other, 'Дима')).toHaveText('Не готов');
    await expect(host.getByText('Готовы: 1 из 2')).toBeVisible();
    await verifyRestoredCancellation(guest, host, held);
  } finally {
    await Promise.all([host, guest, other].map((page) => page.context().close()));
    await app.stop();
  }
});

async function verifyRestoredCancellation(
  guest: Page,
  host: Page,
  held: Awaited<ReturnType<typeof holdCancellations>>,
) {
  await guest.reload();
  await both(guest, readyLabel);
  await expectCue(guest, false);
  await footer(host).click();
  const warning = host.getByRole('dialog', { name: 'Не все готовы' });
  await expect(warning).toContainText('Дима');
  await warning.getByRole('checkbox').check();
  await overhead(guest).tap();
  await both(guest, cancelLabel);
  await expect(warning).toHaveCount(0);
  await overhead(guest).tap();
  await expect.poll(() => held.length).toBe(4);
  held[3]?.deliver();
  await both(guest, readyLabel);
  await expectCue(guest, false);
  await expect(label(host, 'Дима')).toHaveText('Не готов');
  await footer(host).click();
  await expect(warning.getByRole('checkbox')).not.toBeChecked();
  await expect(guest.getByRole('dialog')).toHaveCount(0);
  await expect(guest.locator('article[data-gesture]')).toHaveCount(0);
}

function actionProblems(page: Page, waving = false) {
  return page.locator('.seats').evaluate((seats, requireWave) => {
    const button = seats.querySelector('.ready-prompt');
    const figure = seats.querySelector('.lead .figure')?.getBoundingClientRect();
    if (!button || !figure) return ['missing action'];
    const box = button.getBoundingClientRect();
    const issues: string[] = [];
    const lineup = seats.getBoundingClientRect();
    if (
      box.left < Math.max(0, lineup.left) - 0.5 ||
      box.right > Math.min(innerWidth, lineup.right) + 0.5 ||
      box.top < Math.max(0, lineup.top) - 0.5 ||
      box.bottom > Math.min(innerHeight, lineup.bottom) + 0.5
    )
      issues.push('outside lineup or viewport');
    const lead = seats.querySelector('.lead');
    if (lead && seats.querySelectorAll('article').length === 3) {
      const feet = figure.bottom - 0.05 * lead.getBoundingClientRect().height;
      const distance = (feet - box.bottom) / figure.width;
      if (!(distance > 1.1 && distance < 1.35)) issues.push('wrong distance above face');
    }
    if (innerWidth >= 1280 && (box.width < 160 || box.height < 48)) issues.push('small');
    if (Math.abs(box.left + box.width / 2 - figure.left - figure.width / 2) > 2)
      issues.push('off center');
    if (box.bottom > figure.top + 0.5) issues.push('covers headwear');
    const overlaps = (a: DOMRect, b: DOMRect) =>
      a.left < b.right - 0.5 &&
      a.right > b.left + 0.5 &&
      a.top < b.bottom - 0.5 &&
      a.bottom > b.top + 0.5;
    const obstacles =
      '.scene header, .scene header button, .status-banner, .wins-warning, .save-code-notice, .nameplate, .action-cue:not(:empty), .gesture-strip button, .stage-pages button, .wins-plate, .docked .readiness, .figure button';
    for (const item of document.querySelectorAll(obstacles)) {
      if (overlaps(box, item.getBoundingClientRect())) issues.push(item.className);
    }
    if (requireWave) {
      const cue = seats
        .querySelector('.lead[data-gesture="wave"] .action-cue:not(:empty)')
        ?.getBoundingClientRect();
      const trophy = lead?.querySelector('.wins-plate')?.getBoundingClientRect();
      if (!cue?.width || !trophy?.width) issues.push('missing wave or trophy');
      else if (overlaps(cue, trophy)) issues.push('wave covers trophy');
    }
    return issues;
  }, waving);
}

const matrix = [
  [1280, 720],
  [1920, 1080],
  [2560, 1440],
  [3440, 1440],
  [3840, 2160],
  [5120, 1440],
  [375, 812],
  [812, 375],
] as const;

async function captureLineup(page: Page, name: string) {
  await expect(page.getByRole('article')).toHaveCount(7);
  await expect(page.locator('article canvas[data-avatar-renderer]')).toHaveCount(7, {
    timeout: 15_000,
  });
  await capture(page, `lobby-actions-${name}`);
  await expect.poll(() => stageProblems(page)).toEqual([]);
  await expect.poll(() => actionProblems(page)).toEqual([]);
}

for (const [width, height] of matrix) {
  test(`seven visible characters and paging at ${width}x${height}: both actions stay clear`, async ({
    browser,
  }) => {
    const app = await startIsolatedFakeServer({ bots: roomBots().slice(0, 5) });
    const [host, guest, other] = await openRoom(browser, app);
    try {
      await guest.setViewportSize({ width, height });
      await join(guest, app.guestUrl, 'Дима', true);
      await both(guest, readyLabel);
      await expect.poll(() => stageProblems(guest)).toEqual([]);
      await expect.poll(() => actionProblems(guest)).toEqual([]);
      await expect(guest.getByRole('article')).toHaveCount(7);
      const idle = await positions(guest);
      await guest.getByRole('button', { name: 'Помахать', exact: true }).click();
      await expect.poll(() => actionProblems(guest, true)).toEqual([]);
      await stillInPlace(guest, idle);
      await guest.getByRole('button', { name: 'Понятно', exact: true }).click();
      await expect(guest.locator('.guest-notice')).toHaveCount(0);
      await join(other, app.guestUrl, 'Лена');
      await expect(label(guest, 'Лена')).toHaveText('Не готов');
      await both(guest, readyLabel);
      await expectCue(guest, false);
      await captureLineup(guest, `initial-${width}x${height}`);
      const before = await positions(guest);
      await footer(other).click();
      await expectCue(guest, true);
      await captureLineup(guest, `last-${width}x${height}`);
      await stillInPlace(guest, before);
      await overhead(guest).tap();
      await both(guest, cancelLabel);
      await stillInPlace(guest, before);
      await expect.poll(() => actionProblems(guest)).toEqual([]);
      await guest.getByRole('button', { name: 'Следующие участники' }).click();
      await expect(guest.getByRole('article')).toHaveCount(2);
      await both(guest, cancelLabel);
      await expect.poll(() => actionProblems(guest)).toEqual([]);
      await capture(guest, `lobby-actions-page2-${width}x${height}`);
      await footer(guest).tap();
      await both(guest, readyLabel);
      await expectCue(guest, false);
      await guest.getByRole('button', { name: 'Предыдущие участники' }).click();
      await expect(guest.getByRole('article')).toHaveCount(7);
      await stillInPlace(guest, before);
      await expect.poll(() => actionProblems(guest)).toEqual([]);
    } finally {
      await Promise.all([host, guest, other].map((page) => page.context().close()));
      await app.stop();
    }
  });
}

test('only the same host in the same connected lobby can use a checked warning', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ bots: [] });
  const host = await ruPage(browser);
  const guest = await ruPage(browser);
  try {
    const wire = await roomWire(host);
    await join(host, app.hostUrl, 'Оля');
    await join(guest, app.guestUrl, 'Дима');
    await expect(label(host, 'Дима')).toHaveText('Не готов');
    const warning = host.getByRole('dialog', { name: 'Не все готовы' });
    const checkbox = warning.getByRole('checkbox');
    await footer(host).click();
    await checkbox.check();
    const current = wire.view();
    if (!current) throw new Error('Missing lobby');
    wire.update({ players: current.players.map((p) => ({ ...p, wins6h: 42 })) });
    await expect(host.locator('.lead .wins-plate')).toHaveText('42');
    await expect(checkbox).toBeChecked();
    wire.update({ gen: current.gen + 1 });
    await expect(warning).toHaveCount(0);
    await footer(host).click();
    await expect(checkbox).not.toBeChecked();
    await checkbox.check();
    wire.disconnect();
    await expect(warning).toHaveCount(0);
    await expect(footer(host)).toBeEnabled({ timeout: 15_000 });
    await footer(host).click();
    await expect(checkbox).not.toBeChecked();
  } finally {
    await Promise.all([host.close(), guest.close()]);
    await app.stop();
  }
});

test('a mismatched snapshot cannot complete a retry; role change clears pending', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ bots: [] });
  const [host, guest, other] = await openRoom(browser, app);
  try {
    const wire = await roomWire(guest);
    await join(guest, app.guestUrl, 'Дима');
    wire.reject();
    await footer(guest).focus();
    await guest.keyboard.press('Space');
    await expect(guest.getByText('Не получилось. Повторите', { exact: true })).toBeVisible();
    await expect(footer(guest)).toBeFocused();
    wire.block();
    await guest.keyboard.press('Enter');
    await expect.poll(wire.held).toBeDefined();
    await both(guest, 'Отправляем…', true);
    await expect(guest.getByRole('group', { name: 'Начало партии' })).toBeFocused();
    wire.update({ players: wire.view()?.players.map((p) => ({ ...p, wins6h: 42 })) }, wire.held());
    await expect(guest.locator('.lead .wins-plate')).toHaveText('42');
    await both(guest, 'Отправляем…', true);
    wire.update({ viewerIsHost: true });
    await expect(footer(guest)).toHaveText('Начать');
    wire.update({ viewerIsHost: false });
    await both(guest, readyLabel);
  } finally {
    await Promise.all([host, guest, other].map((p) => p.context().close()));
    await app.stop();
  }
});

test('reconnect reconciles a cancellation applied while the reply was lost', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ bots: [] });
  const [host, guest, other] = await openRoom(browser, app);
  try {
    await guest.clock.install();
    const wire = await roomWire(guest);
    await join(guest, app.guestUrl, 'Дима');
    await join(other, app.guestUrl, 'Лена');
    await footer(other).click();
    await expectCue(guest, true);
    await expect(guest.getByRole('article')).toHaveCount(3);
    await expect.poll(() => actionProblems(guest)).toEqual([]);
    await overhead(guest).tap();
    await both(guest, cancelLabel);
    await expect(label(host, 'Дима')).toHaveText('✓ Готов');
    await footer(guest).tap();
    await expect(label(host, 'Дима')).toHaveText('Не готов');
    await both(guest, 'Отправляем…', true);
    // Freeze the request deadline. Only allow the first reconnect timer to fire.
    await guest.clock.pauseAt(new Date(await guest.evaluate(() => Date.now() + 1000)));
    wire.disconnect();
    await expect(guest.locator('.status-banner')).toContainText('Переподключаемся');
    await both(guest, cancelLabel, true);
    await guest.clock.fastForward(1001);
    await expect(footer(guest)).toBeEnabled({ timeout: 15_000 });
    await both(guest, readyLabel);
    await expectCue(guest, false);
    const failure = guest.getByText('Не получилось. Повторите', { exact: true });
    await expect(failure).toHaveCount(0);
    await guest.clock.fastForward(10_001);
    await expect(failure).toHaveCount(0);
    await both(guest, readyLabel);
  } finally {
    await Promise.all([host, guest, other].map((p) => p.context().close()));
    await app.stop();
  }
});
