import { expect, type Locator, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import type { ServerMessage } from '../../shared/protocol';
import { compass, hudPosition, nextFrame, readCompass, withBlinkRound } from './blink-camera';
import { roundMapReady, startIsolatedFakeServer } from './helpers';
import { closeLobbyDialog, openLobbyDialog, readyInLobby } from './lobby-navigation';
import { capture } from './results-screens';

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

function camera(dialog: Locator) {
  return dialog.getByRole('group', { name: 'Режим панорамы', exact: true });
}

async function captureSettings(host: Page, group: Locator, name: string): Promise<void> {
  await group.evaluate((element) => {
    element.scrollIntoView({ block: 'center' });
  });
  await expect(group).toBeInViewport({ ratio: 1 });
  await capture(host, name);
}

async function configure(host: Page, guest: Page): Promise<void> {
  const settings = await openLobbyDialog(host, 'Настройки партии');
  const rules = await openLobbyDialog(guest, 'Настройки партии');
  const edit = camera(settings);
  const read = camera(rules);
  const moving = edit.getByRole('checkbox', { name: 'С движением' });
  await expect(moving).toBeChecked();
  await expect(moving).toBeDisabled();
  await expect(edit).toHaveAccessibleDescription(/Чтобы сменить режим, сначала отметьте другой/);
  await expect(edit.getByRole('radio')).toHaveCount(0);
  for (const name of ['Blink', 'NMPZ']) {
    await edit.getByRole('checkbox', { name, exact: true }).check();
    const mirrored = read.getByRole('checkbox', { name, exact: true });
    await expect(mirrored).toBeChecked();
    await expect(mirrored).toBeDisabled();
  }
  await expect(moving).toBeEnabled();
  for (const group of [edit, read]) {
    const disclosure = group.getByText('Как работают режимы');
    const explanation = group.getByText(/Один кадр для всех, без движения, поворота и приближения/);
    await expect(explanation).toBeHidden();
    await disclosure.click();
    await expect(explanation).toBeVisible();
    await disclosure.click();
  }
  const ordered = edit.getByRole('radio', { name: 'По очереди' });
  const shuffle = { name: 'В случайном порядке' };
  const cycle = 'По очереди: С движением → NMPZ → Blink. Затем сначала.';
  await expect(ordered).toBeChecked();
  await expect(read.getByText(cycle)).toBeVisible();
  await edit.getByRole('radio', shuffle).check();
  await expect(read.getByRole('radio', shuffle)).toBeChecked();
  await expect(read.getByRole('radio', shuffle)).toBeDisabled();
  await expect(read.getByText(cycle)).toHaveCount(0);
  await expect(read.getByText(/Каждый режим по разу/)).toBeVisible();
  await ordered.check();
  await expect(read.getByText(cycle)).toBeVisible();
  const allow = { name: 'С движением', exact: true };
  const stationary = { name: 'Без движения', exact: true };
  await expect(edit.getByRole('radio', allow)).toBeChecked();
  await edit.getByRole('radio', stationary).check();
  await expect(read.getByRole('radio', allow)).not.toBeChecked();
  await expect(read.getByRole('radio', allow)).toBeDisabled();
  await expect(read.getByRole('radio', stationary)).toBeChecked();
  await expect(read.getByRole('radio', stationary)).toBeDisabled();
  const duration = 'Время просмотра панорамы (с)';
  await edit.getByLabel(duration).fill('5');
  await edit.getByLabel(duration).press('Tab');
  await expect(read.getByLabel(duration)).toHaveValue('5');
  await captureSettings(host, edit, 'camera-settings-desktop');
  await host.setViewportSize({ width: 390, height: 844 });
  await captureSettings(host, edit, 'camera-settings-mobile');
  await host.setViewportSize({ width: 1280, height: 720 });
  await closeLobbyDialog(settings);
  await closeLobbyDialog(rules);
}

async function advance(host: Page, guest: Page): Promise<void> {
  for (const player of [host, guest]) {
    await player.getByTestId('fake-guess-map').locator('canvas').click();
    await player.getByRole('button', { name: 'Угадать', exact: true }).click();
  }
  await expect(guest.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
  await guest.getByRole('button', { name: 'Готов', exact: true }).click();
  await host.getByRole('button', { name: 'Дальше', exact: true }).click();
}

async function announcement(host: Page, guest: Page, label: string): Promise<void> {
  for (const player of [host, guest]) {
    await expect(player.locator('.loading-veil').getByText(label, { exact: true })).toBeVisible();
  }
  if (label.startsWith('Blink')) {
    await capture(host, label.endsWith('NMPZ') ? 'camera-round-blink-nmpz' : 'camera-round-blink');
  }
  await Promise.all([roundMapReady(host), roundMapReady(guest)]);
}

test('both players switch from a moving panorama to NMPZ to stationary Blink', async ({
  page: host,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 3, shortRoundIntro: true });
  const guest = await ruPage(browser);
  const step = { name: 'Шаг вперёд' };
  const still = { name: 'Общий кадр панорамы NMPZ' };
  try {
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    await configure(host, guest);
    await readyInLobby(host, guest);
    await host.getByRole('button', { name: 'Начать', exact: true }).click();
    await announcement(host, guest, 'С движением');
    await host.getByRole('button', step).click();
    await expect(guest.getByRole('button', step)).toBeVisible();
    await advance(host, guest);
    await announcement(host, guest, 'NMPZ');
    for (const player of [host, guest]) {
      await expect(player.getByRole('img', still)).toBeVisible();
      await expect(player.locator('.pano-root')).toHaveCount(0);
    }
    await advance(host, guest);
    await announcement(host, guest, 'Blink · 5 с · без движения');
    for (const player of [host, guest]) {
      await expect(player.getByRole('img', still)).toHaveCount(0);
      await expect(player.locator('.pano-root')).toBeVisible();
      await expect(player.getByRole('button', step)).toHaveCount(0);
      await expect(player.getByText(/^Панорама · /)).toBeVisible();
    }
    await expect(guest.getByText('Время вышло, дальше по памяти')).toBeVisible({ timeout: 7000 });
    await expect(guest.locator('.pano-root')).toHaveCount(0);
  } finally {
    await guest.close();
    await server.stop();
  }
});

async function configureFixedBlinkCycle(host: Page, guest: Page): Promise<void> {
  const settings = await openLobbyDialog(host, 'Настройки партии');
  const rules = await openLobbyDialog(guest, 'Настройки партии');
  const edit = camera(settings);
  const read = camera(rules);
  const nmpz = { name: 'NMPZ', exact: true };
  await edit.getByRole('checkbox', { name: 'Blink', exact: true }).check();
  await edit.getByRole('radio', nmpz).check();
  await expect(read.getByRole('radio', nmpz)).toBeChecked();
  await expect(read.getByRole('radio', nmpz)).toBeDisabled();
  await expect(read.getByRole('checkbox', nmpz)).not.toBeChecked();
  await edit.getByRole('checkbox', nmpz).check();
  await edit.getByRole('checkbox', { name: 'С движением', exact: true }).uncheck();
  const duration = edit.getByLabel('Время просмотра панорамы (с)');
  await duration.fill('5');
  await duration.press('Tab');
  await expect(read.getByText('По очереди: NMPZ → Blink. Затем сначала.')).toBeVisible();
  await expect(read.getByLabel('Время просмотра панорамы (с)')).toHaveValue('5');
  await expect(read.getByRole('radio', nmpz)).toBeChecked();
  await closeLobbyDialog(settings);
  await closeLobbyDialog(rules);
}

test('only the Blink round in an NMPZ → Blink cycle hides the shared frame', async ({
  page: host,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 2, shortRoundIntro: true });
  const guest = await ruPage(browser);
  const still = (page: Page) => page.getByRole('img', { name: 'Общий кадр панорамы NMPZ' });
  const timer = (page: Page) => page.getByText(/^Панорама · /);
  const memory = guest.getByText('Время вышло, дальше по памяти');
  try {
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    await configureFixedBlinkCycle(host, guest);
    await readyInLobby(host, guest);
    await host.getByRole('button', { name: 'Начать', exact: true }).click();
    await announcement(host, guest, 'NMPZ');
    await expect(still(guest)).toBeVisible();
    await expect(timer(guest)).toHaveCount(0);
    await advance(host, guest);
    await announcement(host, guest, 'Blink · 5 с · NMPZ');
    for (const player of [host, guest]) {
      await expect(still(player)).toBeVisible();
      await expect(player.locator('.pano-root')).toHaveCount(0);
      await expect(player.getByRole('button', { name: 'Шаг вперёд' })).toHaveCount(0);
      await expect(timer(player)).toBeVisible();
    }
    await expect(still(host)).toHaveAttribute('src', /^\/thumb\//);
    await expect(still(guest)).toHaveAttribute(
      'src',
      (await still(host).getAttribute('src')) ?? 'missing',
    );
    await expect(memory).toBeVisible({ timeout: 7000 });
    await expect(still(guest)).toHaveCount(0);
    await expect(timer(guest)).toHaveCount(0);
    await guest.reload();
    await roundMapReady(guest);
    await expect(memory).toBeVisible();
    await expect(still(guest)).toHaveCount(0);
    await expect(guest.locator('.pano-root')).toHaveCount(0);
    await guest.getByTestId('fake-guess-map').locator('canvas').click();
    await expect(guest.getByRole('button', { name: 'Угадать', exact: true })).toBeEnabled();
  } finally {
    await guest.close();
    await server.stop();
  }
});

// protects=the shared non-zero NMPZ bearing; fails_when=removing the frame resets the tape or the image returns; no_claim=live imagery.
test('Blink NMPZ keeps the shared south-east direction after the still leaves the snapshot', async ({
  page: host,
  browser,
}) => {
  await withBlinkRound(host, browser, 'NMPZ', async (guest, wire) => {
    const still = guest.getByRole('img', { name: 'Общий кадр панорамы NMPZ' });
    await expect(still).toBeVisible();
    await expect(compass(guest)).toHaveAccessibleName('Направление: SE, 135°');
    await nextFrame(guest);
    const position = await hudPosition(guest);
    const fixed = await readCompass(guest);
    await guest.keyboard.press('ArrowRight');
    expect(await readCompass(guest)).toEqual(fixed);
    wire.expire();
    await expect(guest.getByText('Время вышло, дальше по памяти')).toBeVisible();
    await expect(still).toHaveCount(0);
    expect(await readCompass(guest)).toEqual(fixed);
    expect(await hudPosition(guest)).toEqual(position);
    await guest.getByTestId('fake-guess-map').locator('canvas').click();
    await expect.poll(() => wire.pins.length).toBe(1);
    wire.replayCamera();
    await guest.keyboard.press('ArrowLeft');
    await nextFrame(guest);
    await expect(guest.getByText('Время вышло, дальше по памяти')).toBeVisible();
    expect(await readCompass(guest)).toEqual(fixed);
    await expect(still).toHaveCount(0);
    await expect(guest.locator('.pano-root')).toHaveCount(0);
  });
});

// Hold both snapshots and acknowledgements in wire order, only on the host socket.
async function delayLobbyReplies(host: Page) {
  const queue: { modes?: string; send: () => void }[] = [];
  let holding = false;
  await host.routeWebSocket('**/*', (socket) => {
    const room = socket.connectToServer();
    room.onMessage((message) => {
      if (!holding || typeof message !== 'string') {
        socket.send(message);
        return;
      }
      const reply = JSON.parse(message) as ServerMessage;
      const modes = reply.type === 'state' ? reply.view.cameraModes?.join() : undefined;
      queue.push({
        modes,
        send: () => {
          socket.send(message);
        },
      });
    });
  });
  return {
    hold() {
      holding = true;
    },
    async releaseBefore(modes: string) {
      const boundary = () => queue.findIndex((item) => item.modes === modes);
      await expect.poll(boundary).toBeGreaterThan(0);
      for (const reply of queue.splice(0, boundary())) reply.send();
    },
    resume() {
      holding = false;
      for (const reply of queue.splice(0)) reply.send();
    },
  };
}

test('an older host snapshot cannot drop a newer checkbox selection', async ({
  page: host,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 3 });
  const guest = await ruPage(browser);
  try {
    const replies = await delayLobbyReplies(host);
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    const settings = await openLobbyDialog(host, 'Настройки партии');
    const edit = camera(settings);
    const read = camera(await openLobbyDialog(guest, 'Настройки партии'));
    replies.hold();
    await edit.getByRole('checkbox', { name: 'Blink' }).check();
    await edit.getByRole('checkbox', { name: 'NMPZ' }).check();
    await replies.releaseBefore('moving,nmpz,blink');
    // The first response supplies the Blink duration. The NMPZ response is still queued.
    await expect(edit.getByLabel('Время просмотра панорамы (с)')).toHaveValue('10');
    await expect(edit.getByRole('checkbox', { name: 'NMPZ' })).toBeChecked();
    await closeLobbyDialog(settings);
    await openLobbyDialog(host, 'Настройки партии');
    await edit.getByRole('checkbox', { name: 'С движением' }).uncheck();
    await expect(read.getByRole('checkbox', { name: 'С движением' })).not.toBeChecked();
    replies.resume();
    for (const group of [edit, read]) {
      await expect(group.getByText('По очереди: NMPZ → Blink. Затем сначала.')).toBeVisible();
      await expect(group.getByRole('checkbox', { name: 'NMPZ' })).toBeChecked();
      await expect(group.getByRole('checkbox', { name: 'Blink' })).toBeChecked();
    }
  } finally {
    await guest.close();
    await server.stop();
  }
});
