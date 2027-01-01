import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { watchViewReports } from './view-reports';
import {
  compass,
  hudPosition,
  nextFrame,
  readCompass,
  withBlinkRound,
  type Cutoff,
} from './blink-camera';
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

async function configure(host: Page, guest: Page) {
  const dialog = await openLobbyDialog(host, 'Настройки партии');
  await dialog.getByRole('checkbox', { name: 'Blink' }).check();
  await dialog.getByRole('checkbox', { name: 'С движением', exact: true }).uncheck();
  const duration = dialog.getByLabel('Время просмотра панорамы (с)');
  await expect(duration).toHaveValue('10');
  await duration.fill('5');
  await duration.press('Tab');
  await dialog.getByText('Дополнительные правила').click();
  await dialog.getByLabel('Пуш: сократить время после ответа').check();
  await closeLobbyDialog(dialog);
  const rules = await openLobbyDialog(guest, 'Настройки партии');
  const readOnly = rules.getByLabel('Время просмотра панорамы (с)');
  await expect(readOnly).toHaveValue('5');
  await expect(readOnly).toBeDisabled();
  await closeLobbyDialog(rules);
}

test('Blink accepts early guesses and keeps the other player’s pin editable after the panorama disappears', async ({
  page: host,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 2, shortRoundIntro: true });
  const guest = await ruPage(browser);
  try {
    const reports = watchViewReports(guest);
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    await configure(host, guest);
    await readyInLobby(host, guest);
    await host.getByRole('button', { name: 'Начать', exact: true }).click();
    await Promise.all([roundMapReady(host), roundMapReady(guest)]);
    const map = (p: Page) => p.getByTestId('fake-guess-map').locator('canvas');
    const submit = (p: Page) => p.getByRole('button', { name: 'Угадать', exact: true });
    const memory = guest.getByText('Время вышло, дальше по памяти');
    await host.getByRole('button', { name: 'Шаг вперёд' }).click();
    await Promise.all([map(host).click(), map(guest).click()]);
    await submit(host).click();
    await expect(host.getByText(/Ответ принят/)).toBeVisible();
    await expect(host.getByText(/^Панорама · /)).toBeVisible();
    await expect(submit(guest)).toBeEnabled();
    await expect(memory).toBeVisible({ timeout: 7000 });
    await expect(guest.locator('.pano-root')).toHaveCount(0);
    await expect(submit(guest)).toBeEnabled();
    // An expired Blink reconnect must not generate a second exposure.
    expect(reports).toEqual([{ phase: 'ROUND_ACTIVE', heading: 90, pitch: 0, horizontalFov: 90 }]);
    await guest.reload();
    await expect(memory).toBeVisible();
    await expect(guest.locator('.pano-root')).toHaveCount(0);
    await expect(submit(guest)).toBeEnabled();
    await map(guest).click({ position: { x: 100, y: 75 } });
    await submit(guest).click();
    await expect(host.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12000 });
    expect(reports).toHaveLength(1);
    await guest.getByRole('button', { name: 'Готов', exact: true }).click();
    await host.getByRole('button', { name: 'Дальше', exact: true }).click();
    await roundMapReady(guest);
    await expect(guest.getByRole('button', { name: 'Шаг вперёд' })).toBeVisible();
  } finally {
    await guest.close();
    await server.stop();
  }
});

async function recordFrames(page: Page) {
  return page.evaluateHandle(() => {
    const frames: { visible: boolean; memory: boolean; transform: string; name: string | null }[] =
      [];
    let id: number;
    const record = () => {
      const tape = document.querySelector('.compass-tape');
      const strip = tape?.querySelector('.strip');
      frames.push({
        visible: !!document.querySelector('.fake-pano-canvas')?.getClientRects().length,
        memory: !!document.querySelector('.memory')?.getClientRects().length,
        transform: strip ? getComputedStyle(strip).transform : '',
        name: tape?.getAttribute('aria-label') ?? null,
      });
    };
    // The tape may commit later in the same frame than our rAF callback. Keep
    // every frame sample and also record the final transform and spoken name.
    const tape = document.querySelector('.compass-tape');
    if (!tape) throw new Error('Missing live compass');
    const observer = new MutationObserver(record);
    observer.observe(tape, { subtree: true, attributeFilter: ['style', 'aria-label'] });
    const sample = () => {
      record();
      id = requestAnimationFrame(sample);
    };
    id = requestAnimationFrame(sample);
    return () => {
      cancelAnimationFrame(id);
      observer.disconnect();
      return frames;
    };
  });
}

async function dragThroughCutoff(page: Page, wire: Cutoff) {
  const start = await readCompass(page);
  const position = await hudPosition(page);
  const record = await recordFrames(page);
  await page.mouse.move(400, 320);
  await page.mouse.down();
  await page.mouse.move(510, 320, { steps: 4 });
  await nextFrame(page);
  const midDrag = await readCompass(page);
  expect(midDrag.name).not.toBe(start.name);
  expect(midDrag.transform).not.toBe(start.transform);
  await page.mouse.move(570, 320, { steps: 3 });
  await nextFrame(page);
  const crossing = page.mouse.move(670, 320, { steps: 8 });
  wire.expire();
  await crossing;
  await expect(page.getByText('Время вышло, дальше по памяти')).toBeVisible();
  await page.mouse.move(780, 320, { steps: 4 });
  await nextFrame(page);
  await page.mouse.up();
  await nextFrame(page);
  await expect(page.locator('.pano-root')).toHaveCount(0);
  expect(await hudPosition(page)).toEqual(position);
  const frames = await record.evaluate((stop) => stop());
  const firstMemory = frames.findIndex((frame) => frame.memory);
  expect(firstMemory).toBeGreaterThan(0);
  const last = frames[firstMemory - 1];
  if (!last?.visible) throw new Error('Missing final visible panorama frame');
  expect(last.transform).not.toBe(midDrag.transform);
  expect(last.name).not.toBe(midDrag.name);
  const frozen = { name: last.name, transform: last.transform };
  for (const frame of frames.slice(firstMemory)) {
    expect(frame).toEqual({ ...frozen, visible: false, memory: true });
  }
  expect(await readCompass(page)).toEqual(frozen);
  return frozen;
}

async function touchDrag(page: Page) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: 480, y: 310 }],
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: 600, y: 310 }],
    });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await session.detach();
  }
}

async function editAndConfirm(
  page: Page,
  wire: Cutoff,
  frozen: Awaited<ReturnType<typeof readCompass>>,
) {
  const map = page.getByTestId('fake-guess-map').locator('canvas');
  const guess = page.getByRole('button', { name: 'Угадать', exact: true });
  await expect(guess).toBeDisabled();
  await map.click({ position: { x: 100, y: 75 } });
  await expect(guess).toBeEnabled();
  await expect.poll(() => wire.pins.length).toBe(1);
  expect(await readCompass(page)).toEqual(frozen);
  await map.click({ position: { x: 165, y: 98 } });
  await expect.poll(() => wire.pins.length).toBe(2);
  expect(wire.pins[1]).not.toEqual(wire.pins[0]);
  expect(await readCompass(page)).toEqual(frozen);
  await guess.click();
  await expect(page.getByText(/Ответ принят/)).toBeVisible();
  expect(wire.guesses).toEqual([wire.pins[1]]);
  expect(await readCompass(page)).toEqual(frozen);
  await expect(page.locator('.pano-root')).toHaveCount(0);
}

for (const mode of ['С движением', 'Без движения'] as const) {
  // protects=the final painted bearing and editable pin; fails_when=input across or after cutoff turns the tape or the camera remains; no_claim=native Street View input.
  test(`Blink ${mode}: a held drag freezes at the last visible frame and the map still works`, async ({
    page: host,
    browser,
  }) => {
    await withBlinkRound(host, browser, mode, async (guest, wire) => {
      await expect(guest.locator('.fake-pano-canvas')).toBeVisible();
      await expect(guest.getByRole('button', { name: 'Шаг вперёд' })).toHaveCount(
        mode === 'С движением' ? 1 : 0,
      );
      const frozen = await dragThroughCutoff(guest, wire);
      const timer = guest.locator('.timer-pill .digits');
      const time = await timer.innerText();
      await guest.mouse.move(380, 290);
      await guest.mouse.down();
      await guest.mouse.move(550, 290, { steps: 3 });
      await guest.mouse.up();
      expect(await readCompass(guest)).toEqual(frozen);
      for (const key of ['ArrowRight', 'ArrowLeft']) {
        await guest.keyboard.press(key);
        expect(await readCompass(guest)).toEqual(frozen);
      }
      await touchDrag(guest);
      expect(await readCompass(guest)).toEqual(frozen);
      await expect(timer).not.toHaveText(time);
      if (mode === 'С движением') await capture(guest, 'blink-frozen-compass-desktop');
      await editAndConfirm(guest, wire, frozen);
    });
  });
}

// protects=round isolation; fails_when=reload invents a bearing or the next round inherits the lock; no_claim=restoring camera state across reloads.
test('expired Blink reload has no compass until the next round opens its own camera', async ({
  page: host,
  browser,
}) => {
  await withBlinkRound(host, browser, 'Без движения', async (guest, wire) => {
    const initial = await readCompass(guest);
    await guest.locator('.pano-focus-layer').press('ArrowLeft');
    await nextFrame(guest);
    const turned = await readCompass(guest);
    expect(turned.transform).not.toBe(initial.transform);
    wire.expire();
    const memory = guest.getByText('Время вышло, дальше по памяти');
    await expect(memory).toBeVisible();
    expect(await readCompass(guest)).toEqual(turned);
    const position = await hudPosition(guest);
    await guest.reload();
    await expect(memory).toBeVisible();
    await expect(guest.locator('.compass-tape, .pano-root')).toHaveCount(0);
    expect(await guest.locator('.timer-pill').boundingBox()).toEqual(position.timer);
    for (const player of [host, guest]) {
      await player.getByTestId('fake-guess-map').locator('canvas').click();
      await player.getByRole('button', { name: 'Угадать', exact: true }).click();
    }
    await expect(guest.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
    await guest.getByRole('button', { name: 'Готов', exact: true }).click();
    await host.getByRole('button', { name: 'Дальше', exact: true }).click();
    await roundMapReady(guest);
    await expect(memory).toHaveCount(0);
    await expect(compass(guest)).toHaveAccessibleName('Направление: E, 90°');
    expect(await readCompass(guest)).toEqual(initial);
    await guest.locator('.pano-focus-layer').press('ArrowRight');
    await expect(compass(guest)).toHaveAccessibleName('Направление: E, 105°');
    expect((await readCompass(guest)).transform).not.toBe(initial.transform);
  });
});
