import { expect, type Locator, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import type { ClientMessage } from '../../shared/protocol';
import { haversineDistanceKm, type LatLng } from '../../shared/score';
import { roundMapReady, startIsolatedFakeServer } from './helpers';
import {
  closeLobbyDialog,
  expectLobbyPlayers,
  openLobbyDialog,
  readyInLobby,
} from './lobby-navigation';
import { showFinal } from './results-fixture';
import { capture } from './results-screens';
import { watchViewReports } from './view-reports';

// Real matches in one server per test. Keep each participant's registered browser profile;
// observe the renderer and submitted pins, never inject history, clocks or socket replies.
const wide = { width: 1280, height: 720 };
const classic = { width: 1024, height: 768 };
const toggle = { name: 'Прошлые ответы', exact: true };
const cameraNames = {
  moving: 'С движением',
  stationary: 'Без движения',
  nmpz: 'NMPZ',
  blink: 'Blink',
};
type Mode = keyof typeof cameraNames;
type Reports = ReturnType<typeof watchViewReports>;

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function join(page: Page, url: string, name = 'Оля') {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await button(page, 'Войти').click();
  await button(page, 'Понятно').click();
}

async function numberField(field: Locator, value: string) {
  await field.fill(value);
  await field.press('Tab');
}

async function changeCamera(settings: Locator, from: Mode, to: Mode) {
  const group = settings.getByRole('group', { name: 'Режим панорамы' });
  const mode = (key: Mode) => group.getByRole('checkbox', { name: cameraNames[key], exact: true });
  await mode(to).check();
  await mode(from).uncheck();
  await expect(mode(to)).toBeDisabled(); // sole remaining rule, not a mixed draw
  if (to === 'blink') {
    await group.getByRole('radio', { name: 'Без движения', exact: true }).check();
    await numberField(group.getByRole('spinbutton', { name: 'Время просмотра панорамы (с)' }), '3');
  }
}

async function revisit(page: Page, count = 1) {
  const settings = await openLobbyDialog(page, 'Настройки партии');
  await settings.getByTestId('map-select').selectOption('dejavu');
  await expect(settings.getByTestId('dejavu-count')).toHaveText(`Общих панорам: ${count}`);
  return settings;
}

async function noHints(page: Page) {
  await expect(page.getByRole('checkbox', toggle)).toHaveCount(0);
  await expect(page.getByTestId('previous-marker')).toHaveCount(0);
  await expect(page.getByTestId('previous-answer')).toHaveCount(0);
}

async function opening(
  page: Page,
  reports: Reports,
  index: number,
  controls: Exclude<Mode, 'blink'>,
) {
  await roundMapReady(page);
  await expect.poll(() => reports.length).toBe(index + 1);
  const first = reports[0];
  if (!first) throw new Error('No visible opening');
  expect(first).toMatchObject({ phase: 'ROUND_ACTIVE', pitch: 0, horizontalFov: 90 });
  expect(reports[index]).toEqual(first);
  const root = page.locator(`[data-controls=${controls}]`);
  await expect(root).toHaveAttribute('data-heading', String(first.heading));
  await expect(root).toHaveAttribute('data-pitch', '0');
  await expect(root).toHaveAttribute('data-horizontal-fov', '90');
  if (controls === 'nmpz') {
    await expect(page.getByRole('img', { name: 'Общий кадр панорамы NMPZ' })).toBeVisible();
    await expect(page.locator('.pano-focus-layer')).toHaveCount(0);
  } else {
    await expect(page.locator('.fake-pano-canvas')).toBeVisible();
    await expect(button(page, 'Шаг вперёд')).toHaveCount(controls === 'moving' ? 1 : 0);
  }
  await noHints(page);
  return root;
}

async function turnAndZoom(root: Locator) {
  const layer = root.locator('.pano-focus-layer');
  const initial = await root.getAttribute('data-heading');
  if (initial === null) throw new Error('No initial heading');
  await layer.press('ArrowRight');
  await expect(root).not.toHaveAttribute('data-heading', initial);
  await layer.press('=');
  await expect(root).not.toHaveAttribute('data-horizontal-fov', '90');
}

async function guess(page: Page, x: number) {
  await roundMapReady(page);
  await page
    .getByTestId('fake-guess-map')
    .locator('canvas')
    .click({ position: { x, y: 80 } });
  await button(page, 'Угадать').click();
}

async function returnToLobby(page: Page) {
  await button(page, 'К итогам').click();
  await button(page, 'В лобби').click();
}

function submittedPins(page: Page) {
  const pins: LatLng[] = [];
  page.on('websocket', (socket) => {
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString()) as ClientMessage;
      if (message.type === 'submit_guess') pins.push(message);
    });
  });
  return pins;
}

function expectedComparison(pins: LatLng[]) {
  const [prior, current] = pins;
  if (!prior || !current) throw new Error('Expected both confirmed guesses');
  // The first standard fake scene is Moscow. Compare to actual clicks, not rounded score labels.
  const target = { lat: 55.7558, lng: 37.6173 };
  const before = haversineDistanceKm(prior, target);
  const after = haversineDistanceKm(current, target);
  const km = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
  expect(after).toBeLessThan(before);
  const priorKm = `${km.format(before)} км`;
  return {
    priorKm,
    distances: `${priorKm} → ${km.format(after)} км`,
    delta: `(−${km.format(before - after)} км)`,
  };
}

async function frozenText(row: Locator) {
  const text = await row.textContent();
  if (!text) throw new Error('Missing comparison');
  return text;
}

async function comparePins(page: Page, pins: LatLng[]) {
  const row = page.getByTestId('previous-answer');
  const marker = page.getByTestId('previous-marker');
  const link = page.getByTestId('previous-link');
  const enabled = page.getByRole('checkbox', toggle);
  await expect(enabled).toBeChecked();
  await expect(row).toContainText(/NMPZ · ответ на \d+-й секунде/);
  const comparison = expectedComparison(pins);
  await expect(row).toContainText(comparison.distances);
  await expect(row).toContainText(comparison.delta);
  await expect(marker).toBeVisible();
  const opacity = await marker.evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(opacity).toBeGreaterThan(0);
  expect(opacity).toBeLessThan(1);
  await expect(link).toHaveAttribute('stroke-dasharray', '0 7');
  await marker.hover();
  const tooltip = page.getByTestId('previous-tooltip');
  await expect(tooltip).toContainText(/\d{2}\.\d{2}\.\d{4}/);
  await expect(tooltip).toContainText(comparison.priorKm);
  await expect(tooltip).toContainText(/NMPZ · ответ на \d+-й секунде/);
  const frozen = await frozenText(row);
  await enabled.uncheck();
  await expect(marker).toHaveCount(0);
  await expect(link).toHaveCount(0);
  await expect(tooltip).toHaveCount(0);
  await expect(row).toHaveText(frozen);
  await expect(page.getByText(/Правильный ответ:/)).toBeVisible();
  await expect(page.getByTestId('offline-results-map').locator('canvas')).toBeVisible();
  await enabled.check();
  await expect(marker).toBeVisible();
  return frozen;
}

async function expectReplay(replay: Locator, frozen: string) {
  await expect(replay.getByTestId('previous-answer')).toHaveText(frozen);
  await expect(replay.getByRole('checkbox', toggle)).toBeChecked();
  await replay.getByTestId('previous-marker').click();
  await expect(replay.getByTestId('previous-tooltip')).toContainText(
    /NMPZ · ответ на \d+-й секунде/,
  );
}

test('NMPZ → stationary: preserve scale, compare actual pins and freeze history through another game', async ({
  page,
}, testInfo) => {
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  try {
    const reports = watchViewReports(page);
    const pins = submittedPins(page);
    await page.setViewportSize(wide);
    await join(page, app.hostUrl);
    const seed = await openLobbyDialog(page, 'Настройки партии');
    await changeCamera(seed, 'moving', 'nmpz');
    await closeLobbyDialog(seed);
    await button(page, 'Начать').click();
    await opening(page, reports, 0, 'nmpz');
    await guess(page, 60);
    await returnToLobby(page);

    await page.setViewportSize(classic);
    const settings = await revisit(page);
    await changeCamera(settings, 'nmpz', 'stationary');
    await closeLobbyDialog(settings);
    await button(page, 'Начать').click();
    const pano = await opening(page, reports, 1, 'stationary');
    await page.setViewportSize(wide);
    await expect(pano).toHaveAttribute('data-horizontal-fov', '90');
    await turnAndZoom(pano);
    await guess(page, 185);
    const frozen = await comparePins(page, pins);
    await capture(page, 'dejavu-comparison');
    await testInfo.attach('desktop comparison', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
    await button(page, 'К итогам').click();
    await expectReplay(page.getByRole('region', { name: 'Разбор партии' }), frozen);
    await button(page, 'В лобби').click();

    const later = await openLobbyDialog(page, 'Настройки партии');
    await changeCamera(later, 'stationary', 'moving');
    await closeLobbyDialog(later);
    await button(page, 'Начать').click();
    await opening(page, reports, 2, 'moving');
    await guess(page, 110);
    await expect(page.getByTestId('previous-answer')).toContainText('Без движения');
    await returnToLobby(page);
    await button(page, 'Статистика').click();
    const stats = page.getByRole('dialog', { name: 'Статистика', exact: true });
    await stats.getByRole('button', { name: 'Прошлые игры', exact: true }).click();
    await stats.getByRole('button', { name: /Дежавю · без перемещения/ }).click();
    await expectReplay(stats.getByRole('region', { name: 'Разбор партии' }), frozen);
  } finally {
    await app.stop();
  }
});

test('stationary → NMPZ freezes the opening, not the last turn; Blink uses its new timer', async ({
  page,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  try {
    const reports = watchViewReports(page);
    await page.setViewportSize(classic);
    await join(page, app.hostUrl);
    const seed = await openLobbyDialog(page, 'Настройки партии');
    await changeCamera(seed, 'moving', 'stationary');
    await closeLobbyDialog(seed);
    await button(page, 'Начать').click();
    const original = await opening(page, reports, 0, 'stationary');
    await expect(original).toHaveAttribute('data-heading', '90');
    await turnAndZoom(original);
    await guess(page, 135);
    await returnToLobby(page);

    await page.setViewportSize(wide);
    const fixed = await revisit(page);
    await changeCamera(fixed, 'stationary', 'nmpz');
    await closeLobbyDialog(fixed);
    await button(page, 'Начать').click();
    await opening(page, reports, 1, 'nmpz');
    await guess(page, 110);
    await expect(page.getByTestId('previous-answer')).toContainText(
      /Без движения · ответ на \d+-й секунде/,
    );
    await returnToLobby(page);

    const timed = await openLobbyDialog(page, 'Настройки партии');
    await changeCamera(timed, 'nmpz', 'blink');
    await closeLobbyDialog(timed);
    await button(page, 'Начать').click();
    await opening(page, reports, 2, 'stationary');
    await expect(page.getByText('Время вышло, дальше по памяти')).toBeVisible();
    await noHints(page);
    await guess(page, 95);
    await expect(page.getByTestId('previous-answer')).toContainText('NMPZ');
    await returnToLobby(page);

    const repeat = await openLobbyDialog(page, 'Настройки партии');
    await changeCamera(repeat, 'blink', 'stationary');
    await closeLobbyDialog(repeat);
    await button(page, 'Начать').click();
    await opening(page, reports, 3, 'stationary');
    await guess(page, 170);
    const context = /Blink · 3 с · Без движения · ответ на \d+-й секунде/;
    await expect(page.getByTestId('previous-answer')).toContainText(context);
    await page.getByTestId('previous-marker').click();
    await expect(page.getByTestId('previous-tooltip')).toContainText(context);
  } finally {
    await app.stop();
  }
});

async function seedTwoRounds(page: Page, reports: Reports) {
  await button(page, 'Начать').click();
  await opening(page, reports, 0, 'moving');
  await guess(page, 85);
  await button(page, 'Дальше').click();
  await opening(page, reports, 1, 'moving');
  await guess(page, 110);
  await returnToLobby(page);
}

async function preview(page: Page) {
  await expect(page.getByText('Скоро начнётся следующий раунд')).toBeVisible();
  await noHints(page);
}

test('two distinct views block a three-round start and reveal both comparisons only at the block', async ({
  page,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 2, shortRoundIntro: true });
  try {
    const reports = watchViewReports(page);
    await join(page, app.hostUrl);
    await seedTwoRounds(page, reports);
    const settings = await revisit(page, 2);
    await numberField(settings.getByTestId('rounds'), '3');
    await expect(settings.getByTestId('dejavu-shortage')).toContainText('доступно 2, нужно 3');
    await closeLobbyDialog(settings);
    await expect(button(page, 'Начать')).toBeDisabled();

    const block = await openLobbyDialog(page, 'Настройки партии');
    await numberField(block.getByTestId('rounds'), '2');
    await expect(block.getByTestId('dejavu-shortage')).toHaveCount(0);
    await block.getByLabel('Пауза между раундами').selectOption('2');
    await closeLobbyDialog(block);
    await button(page, 'Начать').click();
    await opening(page, reports, 2, 'moving');
    await guess(page, 160);
    await preview(page);
    await opening(page, reports, 3, 'moving');
    await guess(page, 175);
    const replay = page.getByRole('region', { name: 'Разбор блока' });
    await expect(replay).toBeVisible();
    const rounds = replay.getByRole('group', { name: 'Раунд', exact: true });
    for (const country of ['Россия', 'Франция']) {
      await rounds.getByRole('button', { name: new RegExp(`^Раунд [12] · ${country}$`) }).click();
      await expect(replay.getByTestId('previous-answer')).toContainText(
        /С движением · ответ на \d+-й секунде/,
      );
      await expect(replay.getByTestId('previous-marker')).toBeVisible();
      await expect(replay.getByTestId('previous-link')).toHaveCount(1);
    }
  } finally {
    await app.stop();
  }
});

test('exhaustion in a partial block reveals only the played round in final and history', async ({
  page,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  try {
    const reports = watchViewReports(page);
    await join(page, app.hostUrl);
    await button(page, 'Начать').click();
    await opening(page, reports, 0, 'moving');
    await guess(page, 85);
    await returnToLobby(page);
    const settings = await revisit(page);
    await settings.getByTestId('win-condition').selectOption('score');
    await expect(settings.getByTestId('score-target')).toHaveValue('25000');
    await settings.getByLabel('Пауза между раундами').selectOption('2');
    await closeLobbyDialog(settings);
    await button(page, 'Начать').click();
    await opening(page, reports, 1, 'moving');
    await guess(page, 175);
    await preview(page);
    const stopped = /Общие панорамы «Дежавю» закончились/;
    await expect(page.getByText(stopped)).toBeVisible({ timeout: 12_000 });
    const final = page.getByRole('region', { name: 'Разбор партии' });
    await expect(final.getByRole('button', { name: /^Раунд \d+ ·/ })).toHaveCount(1);
    await expect(final.getByTestId('previous-marker')).toBeVisible();
    await expect(final.getByTestId('previous-answer')).toContainText('С движением');
    const frozen = await frozenText(final.getByTestId('previous-answer'));
    await button(page, 'В лобби').click();
    await button(page, 'Статистика').click();
    const stats = page.getByRole('dialog', { name: 'Статистика', exact: true });
    await stats.getByRole('button', { name: 'Прошлые игры' }).click();
    await stats.getByRole('button', { name: 'Незавершённые', exact: true }).click();
    await stats.getByRole('button', { name: /Дежавю/ }).click();
    await expect(stats.getByText(stopped)).toBeVisible();
    const replay = stats.getByRole('region', { name: 'Разбор партии' });
    await expect(replay.getByRole('button', { name: /^Раунд \d+ ·/ })).toHaveCount(1);
    await expect(replay.getByTestId('previous-answer')).toHaveText(frozen);
  } finally {
    await app.stop();
  }
});

test('a human who saw the view but timed out without a pin counts, without a marker or delta', async ({
  page: host,
  browser,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  const guest = await ruPage(browser);
  try {
    const hostReports = watchViewReports(host);
    const guestReports = watchViewReports(guest);
    await join(host, app.hostUrl);
    await join(guest, app.guestUrl, 'Дима');
    await expectLobbyPlayers(host, 2);
    const settings = await openLobbyDialog(host, 'Настройки партии');
    await settings.getByText('Дополнительные правила', { exact: true }).click();
    await settings.getByRole('checkbox', { name: 'Пуш: сократить время после ответа' }).check();
    await numberField(settings.getByRole('spinbutton', { name: 'Оставить после пуша (с)' }), '1');
    await closeLobbyDialog(settings);
    await readyInLobby(host, guest);
    await button(host, 'Начать').click();
    await Promise.all([
      opening(host, hostReports, 0, 'moving'),
      opening(guest, guestReports, 0, 'moving'),
    ]);
    await guess(host, 70);
    await showFinal(host, guest);
    await button(host, 'В лобби').click();
    await button(guest, 'В лобби').click();
    await expectLobbyPlayers(host, 2);
    await closeLobbyDialog(await revisit(host));
    await readyInLobby(host, guest);
    await button(host, 'Начать').click();
    await Promise.all([
      opening(host, hostReports, 1, 'moving'),
      opening(guest, guestReports, 1, 'moving'),
    ]);
    // Reverse who times out. The host's old pin still has to be shown without a connector.
    await guess(guest, 165);
    const thenMissing = host
      .getByRole('row')
      .filter({ hasText: 'Дима' })
      .getByTestId('previous-answer');
    const nowMissing = host
      .getByRole('row')
      .filter({ hasText: 'Оля' })
      .getByTestId('previous-answer');
    await expect(thenMissing).toContainText(/Без ответа → [\d\s,]+ км/);
    await expect(thenMissing).not.toContainText('ответ на');
    await expect(nowMissing).toContainText('км → Без ответа');
    for (const row of [thenMissing, nowMissing]) await expect(row).not.toContainText('(');
    await expect(host.getByTestId('previous-marker')).toHaveCount(1);
    await expect(host.getByTestId('previous-link')).toHaveCount(0);
    await host.getByTestId('previous-marker').hover();
    await expect(host.getByTestId('previous-tooltip')).toContainText('Оля');
  } finally {
    await guest.close();
    await app.stop();
  }
});

async function expandHistory(settings: Locator) {
  const filters = settings.getByTestId('dejavu-filters');
  if ((await filters.getAttribute('open')) === null)
    await filters.getByText('Фильтры истории', { exact: true }).click();
  return filters;
}

// Value: protects=preset replacement and editable solo rules; fails_when=invalid edits persist or rules leak into Ghost;
// why_new=history controls; seam=host browser with a scored attempt; no_claim=live availability
test('solo practice replaces, edits and resets filters without changing other settings', async ({
  page,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  try {
    const reports = watchViewReports(page);
    await join(page, app.hostUrl);
    await button(page, 'Начать').click();
    await opening(page, reports, 0, 'moving');
    await guess(page, 85);
    await returnToLobby(page);
    const settings = await revisit(page);
    const filters = await expandHistory(settings);
    const filtered = settings.getByTestId('dejavu-filtered-count');
    await expect(filters.getByRole('combobox')).toHaveCount(0);
    await expect(filtered).toHaveCount(0);
    await filters.getByRole('button', { name: 'Хорошо забытое старое' }).click();
    await expect(filtered).toHaveText('После фильтрации: 0');
    const days = filters.getByLabel(/Не встречались/);
    await expect(days).toHaveValue('30');
    await numberField(days, '-1');
    await expect(filters.getByRole('alert')).toBeVisible();
    await expect(days).toHaveValue('30');
    await numberField(days, '');
    await expect(settings.getByTestId('dejavu-count')).toHaveText('Общих панорам: 1');
    await expect(filtered).toHaveCount(0);
    await filters.getByRole('button', { name: 'Хорошо забытое старое' }).click();
    await expect(filtered).toHaveText('После фильтрации: 0');
    await filters.getByRole('button', { name: 'Работа над ошибками' }).click();
    await expect(days).toHaveValue('');
    await expect(filters.getByLabel(/Ошибка больше/)).toHaveValue('500');
    await filters.getByRole('button', { name: 'Урок географии' }).click();
    await expect(filters.getByLabel('Страна не угадана')).toBeChecked();
    await filters.getByRole('button', { name: 'Второй шанс' }).click();
    await expect(filtered).toHaveText('После фильтрации: 1');
    await expect(filters.getByLabel('Страна не угадана')).not.toBeChecked();
    await numberField(filters.getByLabel('Количество встреч'), '2');
    await expect(filtered).toHaveText('После фильтрации: 0');
    await filters.getByRole('button', { name: 'Сбросить' }).click();
    await expect(settings.getByTestId('dejavu-count')).toHaveText('Общих панорам: 1');
    await expect(filtered).toHaveCount(0);
    await expect(settings.getByTestId('rounds')).toHaveValue('1');
    await expect(settings.getByTestId('dejavu-shortage')).toHaveCount(0);
    await filters.getByLabel('Blink', { exact: true }).check();
    await expect(filtered).toHaveText('После фильтрации: 0');
    const map = settings.getByTestId('map-select');
    await map.selectOption('ghost');
    await expect(filters).toHaveCount(0);
    await map.selectOption('standard');
    await expect(filters).toHaveCount(0);
    await map.selectOption('dejavu');
    await expect(filters).toHaveCount(1);
    await expect(filtered).toHaveCount(0);
  } finally {
    await app.stop();
  }
});

// Value: protects=shared aggregate counts and read-only rules; fails_when=the guest can edit or sees stale selections;
// why_new=group history settings; seam=two registered profiles; no_claim=provider availability
test('host and guest see both counts and the same group rules', async ({ page: host, browser }) => {
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  const guest = await ruPage(browser);
  try {
    const first = watchViewReports(host);
    const second = watchViewReports(guest);
    await join(host, app.hostUrl);
    await join(guest, app.guestUrl, 'Дима');
    await expectLobbyPlayers(host, 2);
    await readyInLobby(host, guest);
    await button(host, 'Начать').click();
    await Promise.all([opening(host, first, 0, 'moving'), opening(guest, second, 0, 'moving')]);
    await guess(host, 90);
    await guess(guest, 120);
    await showFinal(host, guest);
    await button(host, 'В лобби').click();
    await button(guest, 'В лобби').click();
    await expectLobbyPlayers(host, 2);
    const settings = await revisit(host);
    const rules = await openLobbyDialog(guest, 'Настройки партии');
    const editor = await expandHistory(settings);
    const reader = await expandHistory(rules);
    await editor.getByRole('combobox').selectOption('majority');
    await expect(reader.getByRole('combobox')).toHaveValue('majority');
    await expect(reader.getByRole('combobox')).toBeDisabled();
    await expect(rules.getByTestId('dejavu-filtered-count')).toHaveCount(0);
    await editor.getByRole('button', { name: 'Все облажались' }).click();
    await expect(reader.getByRole('combobox')).toHaveValue('all');
    await expect(reader.getByLabel(/Ошибка больше/)).toHaveValue('1000');
    await expect(reader.getByLabel(/Ошибка больше/)).toBeDisabled();
    await editor.getByRole('button', { name: 'Второй шанс' }).click();
    await expect(reader.getByRole('combobox')).toHaveValue('any');
    await expect(rules.getByTestId('dejavu-filtered-count')).toHaveText('После фильтрации: 1');
    await editor.getByLabel('Города', { exact: true }).check();
    for (const dialog of [settings, rules]) {
      await expect(dialog.getByTestId('dejavu-count')).toHaveText('Общих панорам: 1');
      await expect(dialog.getByTestId('dejavu-filtered-count')).toHaveText('После фильтрации: 0');
    }
    await expect(reader.getByLabel('Города', { exact: true })).toBeChecked();
    await expect(reader.getByLabel('Города', { exact: true })).toBeDisabled();
    await editor.getByRole('button', { name: 'Сбросить' }).click();
    await expect(rules.getByTestId('dejavu-filtered-count')).toHaveCount(0);
  } finally {
    await guest.close();
    await app.stop();
  }
});

// Value: protects=filtered shortage and recovery; fails_when=start uses the unfiltered pool or ignores relaxed settings;
// why_new=two availability counts; seam=real start with fake panoramas; no_claim=provider availability
test('a filtered shortage blocks start until the host relaxes it and reduces the round count', async ({
  page,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 2, shortRoundIntro: true });
  try {
    const reports = watchViewReports(page);
    await join(page, app.hostUrl);
    await seedTwoRounds(page, reports);
    const settings = await revisit(page, 2);
    const filters = await expandHistory(settings);
    await numberField(filters.getByLabel(/Ответ позже/), '9999');
    await expect(settings.getByTestId('dejavu-shortage')).toContainText('доступно 0, нужно 2');
    await closeLobbyDialog(settings);
    await expect(button(page, 'Начать')).toBeDisabled();
    const again = await openLobbyDialog(page, 'Настройки партии');
    const editor = await expandHistory(again);
    await expect(editor.getByLabel(/Ответ позже/)).toHaveValue('9999');
    await editor.getByRole('button', { name: 'Второй шанс' }).click();
    await numberField(again.getByTestId('rounds'), '5');
    await expect(again.getByTestId('dejavu-shortage')).toContainText('доступно 2, нужно 5');
    await expect(again.getByTestId('dejavu-shortage')).toContainText('Ослабьте фильтры');
    await numberField(again.getByTestId('rounds'), '2');
    await expect(again.getByTestId('dejavu-shortage')).toHaveCount(0);
    await closeLobbyDialog(again);
    await button(page, 'Начать').click();
    await opening(page, reports, 2, 'moving');
  } finally {
    await app.stop();
  }
});
