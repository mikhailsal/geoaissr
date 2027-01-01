import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { defaultAvatar } from '../../shared/avatar';
import type { ServerMessage } from '../../shared/protocol';
import { roomBots } from './full-room';
import { startIsolatedFakeServer } from './helpers';

test.skip(!process.env.CI, 'Compare headless Chromium samples on Actions runners only');
test.use({ deviceScaleFactor: 1, reducedMotion: 'no-preference' });

async function enter(page: Page, url: string, eligible: number) {
  // Starter outfits depend on the randomly assigned profile ID. Keep geometry fixed.
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        const state = JSON.parse(message.toString()) as ServerMessage;
        if (state.type === 'state') {
          for (const player of state.view.players) player.avatar = defaultAvatar(false);
        }
        socket.send(JSON.stringify(state));
      });
    },
  );
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill('Луна');
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
  const stage = page.getByRole('region', { name: 'Сцена лобби' });
  await expect(stage).toContainText(`Игроки 1/8 · ИИ ${eligible - 1}`);
  await expect(page.getByText('Загружаем персонажей', { exact: true })).toHaveCount(0);
  const actors = stage.getByRole('article');
  await expect(actors).toHaveCount(Math.min(eligible, 7));
  const visible = await actors.count();
  expect(visible).toBeGreaterThanOrEqual(6);
  expect(visible).toBeLessThanOrEqual(eligible);
  await expect(actors.locator('canvas[data-avatar-renderer]')).toHaveCount(visible);
  await expect(page.locator('[data-avatar-base] canvas')).toHaveCount(visible);
  for (const canvas of await actors.locator('canvas').all()) {
    await expect(canvas).toBeInViewport();
  }
  return { stage, visible };
}

async function warmUp(page: Page, stage: Locator) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // Discard a full meter interval after every actor has presented a frame.
  await stage.getByTitle('Версия игры').click();
  await expect(stage.getByTitle(/^Кадров в секунду/u)).toHaveText(/фигуры\s*\d+/u);
}

async function inventory(page: Page) {
  return page.evaluate(() => {
    const avatars = [
      ...document.querySelectorAll<HTMLCanvasElement>('canvas[data-avatar-renderer]'),
    ];
    return {
      cores: navigator.hardwareConcurrency,
      dpr: devicePixelRatio,
      renderer: [...new Set(avatars.map((canvas) => canvas.dataset.avatarRenderer))],
      canvases: document.querySelectorAll('canvas').length,
      avatarCanvases: avatars.length,
      avatarPixels: avatars.reduce((sum, canvas) => sum + canvas.width * canvas.height, 0),
    };
  });
}

// The app meter reports the slowest continuously moving figure, deduplicating
// worker presentations per display frame. Read it just after each one-second tick.
async function sample(page: Page, active: boolean) {
  const wave = page.getByRole('button', { name: 'Помахать', exact: true });
  if (active) {
    await wave.click();
    await expect(page.locator('article[data-gesture="wave"]')).toHaveCount(1);
  }
  return wave.evaluate(async (button, repeat) => {
    const version = document.querySelector<HTMLButtonElement>('button[title="Версия игры"]');
    if (!version) throw new Error('Missing meter switch');
    // Start a fresh meter window so gesture readings exclude idle time.
    version.click();
    await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    const next = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
    // Equal consecutive readings need not mutate the DOM. Observe only the interval
    // registered while switching the meter on, without changing its cadence.
    const timers: Window = window;
    const original = Object.getOwnPropertyDescriptor(timers, 'setInterval');
    const schedule = timers.setInterval.bind(timers);
    let publications = 0;
    timers.setInterval = (handler, delay, ...args: unknown[]) => {
      if (delay !== 1000 || typeof handler !== 'function' || args.length) {
        return schedule(handler, delay, ...args);
      }
      const tick = handler as () => void;
      return schedule(() => {
        tick();
        publications++;
      }, delay);
    };
    let start: number;
    try {
      version.click();
      start = await next();
    } finally {
      if (original) Object.defineProperty(timers, 'setInterval', original);
      else Reflect.deleteProperty(timers, 'setInterval');
    }
    let previous = start;
    const readings = [];
    for (let i = 1; i <= 3; i++) {
      const gaps: number[] = [];
      const since = previous;
      do {
        const now = await next();
        gaps.push(now - previous);
        previous = now;
      } while (previous - start < i * 1000 + 100 || publications < i);
      if (publications !== i) throw new Error(`Missed meter publication ${i}`);
      const text = document.querySelector('[title^="Кадров в секунду"]')?.textContent;
      const match = text?.match(/фигуры\s*(\d+)/u);
      if (!match) throw new Error(`No moving figures: ${text ?? 'meter missing'}`);
      gaps.sort((a, b) => a - b);
      readings.push({
        pageFps: Math.round((10000 * gaps.length) / (previous - since)) / 10,
        p95Ms: Math.round(10 * (gaps[Math.ceil(gaps.length * 0.95) - 1] ?? NaN)) / 10,
        slowestAvatarFps: Number(match[1]),
      });
      if (repeat && i === 1 && button instanceof HTMLButtonElement) button.click();
    }
    return readings;
  }, active);
}

// Value: protects=only on-stage figures allocate and paint avatar canvases;
// fails_when=an off-page avatar renders or the frame meter loses moving figures;
// why_new=compares identical rosters across stage capacities at rest and during motion;
// seam=fake room with fixed viewer outfit; no_claim=hardware FPS or an absolute timing budget.
for (const [width, height, eligible] of [
  [1920, 1080, 7],
  [1280, 720, 7],
  [1920, 1080, 6],
] as const) {
  test(`lobby frames at ${width}x${height} with ${eligible} eligible`, async ({ page }) => {
    const room = await startIsolatedFakeServer({ bots: roomBots().slice(0, eligible - 1) });
    try {
      await page.setViewportSize({ width, height });
      const { stage, visible } = await enter(page, room.hostUrl, eligible);
      await warmUp(page, stage);
      const display = await inventory(page);
      expect(display.avatarCanvases).toBe(visible);
      expect(display.avatarPixels).toBeGreaterThan(0);
      const idle = await sample(page, false);
      const wave = await sample(page, true);
      const workers = page.workers().length;
      const result = { width, height, eligible, visible, ...display, workers, idle, wave };
      console.log(`LOBBY_PERF ${JSON.stringify(result)}`);
      for (const reading of [...idle, ...wave]) {
        expect(Object.values(reading).every(Number.isFinite)).toBe(true);
        expect(reading.pageFps).toBeGreaterThan(0);
        expect(reading.slowestAvatarFps).toBeGreaterThan(0);
      }
    } finally {
      await room.stop();
    }
  });
}

// Exercise overflow without another warmup or timed series.
test('an eighth eligible player allocates no off-page avatar canvas', async ({ page }) => {
  const room = await startIsolatedFakeServer({ bots: roomBots().slice(0, 7) });
  try {
    await page.setViewportSize({ width: 1920, height: 1080 });
    const { stage } = await enter(page, room.hostUrl, 8);
    await expect(stage.getByRole('article').filter({ hasText: 'Поиск 6' })).toHaveCount(0);
    expect((await inventory(page)).avatarCanvases).toBe(7);
  } finally {
    await room.stop();
  }
});
