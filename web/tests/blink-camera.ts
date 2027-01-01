import { expect, type Browser, type Page } from '@playwright/test';
import { ruPage } from './russian-ui';
import type { ClientMessage, ServerMessage } from '../../shared/protocol';
import { roundMapReady, startIsolatedFakeServer } from './helpers';
import { closeLobbyDialog, openLobbyDialog, readyInLobby } from './lobby-navigation';

type Mode = 'С движением' | 'Без движения' | 'NMPZ';
type Snapshot = Extract<ServerMessage, { type: 'state' }>;
type Point = { lat: number; lng: number };

// Choose the cutoff between real pointer events instead of racing the CI runner against
// a short real-time window. Only the first guest round changes; guesses reach the server.
async function controlCutoff(page: Page) {
  let expired = false;
  let expire: (() => void) | undefined;
  let replay: (() => void) | undefined;
  const pins: Point[] = [];
  const guesses: Point[] = [];
  await page.routeWebSocket('**/*', (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      const cmd = JSON.parse(message.toString()) as ClientMessage;
      if (cmd.type === 'set_pin' || cmd.type === 'submit_guess') {
        const points = cmd.type === 'set_pin' ? pins : guesses;
        points.push({ lat: cmd.lat, lng: cmd.lng });
      }
      server.send(message);
    });
    const send = (snapshot: Snapshot) => {
      const active = snapshot.view.active;
      if (active && expired) {
        active.blinkEndsAt = snapshot.serverNow;
        delete active.panoId;
        delete active.fakeSceneIndex;
        delete active.nmpzFrame;
      }
      socket.send(JSON.stringify(snapshot));
    };
    server.onMessage((message) => {
      const msg = JSON.parse(message.toString()) as ServerMessage;
      if (msg.type !== 'state' || msg.view.roundNumber !== 1) {
        socket.send(message);
        return;
      }
      const still = msg.view.active?.nmpzFrame ?? msg.view.loading?.nmpzFrame;
      if (still) still.heading = 135;
      if (!expired && msg.view.active?.blinkEndsAt !== undefined) {
        const beforeCutoff = JSON.stringify(msg);
        replay = () => {
          socket.send(beforeCutoff);
        };
        expire = () => {
          expired = true;
          send(msg);
        };
      }
      send(msg);
    });
  });
  return {
    pins,
    guesses,
    replayCamera() {
      if (!replay) throw new Error('No camera snapshot to replay');
      replay();
    },
    expire() {
      if (!expire) throw new Error('No active Blink snapshot');
      expire();
    },
  };
}

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

export type Cutoff = Awaited<ReturnType<typeof controlCutoff>>;

export async function withBlinkRound(
  host: Page,
  browser: Browser,
  mode: Mode,
  play: (guest: Page, wire: Cutoff) => Promise<void>,
): Promise<void> {
  const server = await startIsolatedFakeServer({ rounds: 2, shortRoundIntro: true });
  const guest = await ruPage(browser, { viewport: { width: 1280, height: 720 }, hasTouch: true });
  try {
    const wire = await controlCutoff(guest);
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    const dialog = await openLobbyDialog(host, 'Настройки партии');
    const camera = dialog.getByRole('group', { name: 'Режим панорамы', exact: true });
    await camera.getByRole('checkbox', { name: 'Blink' }).check();
    await camera.getByRole('checkbox', { name: 'С движением', exact: true }).uncheck();
    await camera.getByRole('radio', { name: mode, exact: true }).check();
    const duration = camera.getByLabel('Время просмотра панорамы (с)');
    await duration.fill('30');
    await duration.press('Tab');
    await closeLobbyDialog(dialog);
    await readyInLobby(host, guest);
    await host.getByRole('button', { name: 'Начать', exact: true }).click();
    await roundMapReady(guest);
    await expect(guest.getByText(/^Панорама · /)).toBeVisible();
    await guest.evaluate(() => document.fonts.ready.then(() => true));
    await play(guest, wire);
  } finally {
    await guest.close();
    await server.stop();
  }
}

export function compass(page: Page) {
  return page.getByRole('img', { name: /^Направление: / });
}

export async function readCompass(page: Page) {
  const tape = compass(page);
  await expect(tape).toBeVisible();
  const transform = await tape
    .locator('.strip')
    .evaluate((strip) => getComputedStyle(strip).transform);
  expect(transform).not.toBe('none');
  return { transform, name: await tape.getAttribute('aria-label') };
}

export async function hudPosition(page: Page) {
  const timer = page.locator('.timer-pill');
  await expect(timer).toBeVisible();
  await expect(compass(page)).toBeVisible();
  return { compass: await compass(page).boundingBox(), timer: await timer.boundingBox() };
}

export async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<number>((resolve) => requestAnimationFrame(resolve)));
}
