import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { profilesFileSchema } from '../../shared/storage-schemas';
import { historicalWin } from '../../test/fixtures/returning-profile';
import { capture } from './results-screens';
import { readyInLobby } from './lobby-navigation';
import { expect, type Locator, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { calculateRoundScore, haversineDistanceKm, WORLD_DIAGONAL_KM } from '../../shared/score';
import type { StatisticsMatchDetail } from '../../shared/statistics';
import { russianFormat } from '../src/i18n/format';
import { assertAxeClean, assertNoHorizontalOverflow, startIsolatedFakeServer } from './helpers';
import { assertLocationLinks } from './location-links';
import {
  assertReplayColumns,
  assertReplayDesktopHeader,
  assertReplayMobileControls,
} from './replay-layout';
import { submitAt } from './results-fixture';
import { clickArchivedPin } from './statistics-map';

const { formatNumber, formatPoints } = russianFormat;

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  if (name === 'Дима') await page.getByRole('radio', { name: 'малиновый' }).click();
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Статистика', exact: true })).toBeVisible();
}

async function guess(page: Page, x: number, y: number, move = false): Promise<void> {
  const map = page.getByTestId('fake-guess-map').locator('canvas');
  await expect(map).toBeVisible({ timeout: 12_000 });
  if (move) await map.click({ position: { x: 205, y: 65 } });
  await map.click({ position: { x, y } });
  await page.getByRole('button', { name: 'Угадать' }).click();
}

async function openStatistics(page: Page) {
  await page.getByRole('button', { name: 'Статистика', exact: true }).click();
  return page.getByRole('dialog', { name: 'Статистика', exact: true });
}

async function finishMatch(host: Page, guest: Page, rounds = 1, checkPin = false): Promise<void> {
  await readyInLobby(host, guest);
  await host.getByRole('button', { name: 'Начать', exact: true }).click();
  for (let round = 1; round <= rounds; round++) {
    await guess(host, 100, 100, round === 1);
    await guess(guest, 180, 125);
    await expect(host.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
    if (checkPin) await expectPrivatePinFeedback(host, guest);
    if (rounds === 2 && round === 1) {
      await expect(
        host.getByRole('region', { name: 'Очки за раунд' }).locator('.track'),
      ).toHaveCount(2);
      await expect(host.getByRole('region', { name: 'Очки за раунд' }).locator('.bar')).toHaveCount(
        1,
      );
      const scores = host.getByRole('region', { name: 'Очки за раунд' });
      await expect(scores.locator('.legend strong')).toHaveText(['100%', '52%']);
      await expect(scores.locator('.combined strong')).toHaveText('76%');
      await capture(host, 'round-bonus');
    }
    await guest.getByRole('button', { name: 'Готов', exact: true }).click();
    await expect(host.getByText(/Готовы: 1 из 1/)).toBeVisible();
    await host
      .getByRole('button', { name: round < rounds ? 'Дальше' : 'К итогам', exact: true })
      .click();
  }
  await expect(host.getByRole('button', { name: 'В лобби', exact: true })).toBeVisible();
}

function replayLayout(replay: Locator) {
  return replay.evaluate((node) => {
    const top = node.getBoundingClientRect().top;
    const parts = node.querySelectorAll('.replay-header, .rounds button, .replay-header + .map');
    return Array.from(parts, (el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y: y - top, width, height };
    });
  });
}

// Value: protects=stable replay controls on mobile and desktop; fails_when=the trail toggle
// moves the round buttons or map; why_new=single-round checks miss reflow; seam=none;
// no_claim=only the two replay widths exercised here.
async function switchToRoundWithoutTrails(replay: Locator): Promise<void> {
  const toggle = replay.getByRole('button', { name: 'Показать ход догадок' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const before = await replayLayout(replay);
  expect(before).toHaveLength(4);
  await replay.getByRole('button', { name: /^Раунд 2/ }).click();
  await expect(toggle).toBeDisabled();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(replay.getByText('Нет перемещений')).toBeVisible();
  await expect(replay.getByRole('list', { name: 'Ход догадок' })).toHaveCount(0);
  await expect.poll(() => replayLayout(replay)).toEqual(before);
}

async function checkPlayerBars(scope: Locator, score: number) {
  const bars = scope.getByRole('region', { name: 'Очки за партию', exact: true });
  await expect(bars.locator('.track')).toHaveCount(2);
  const bar = bars.getByRole('img', { name: /Всего набрано/ });
  await expect(bar).toHaveCount(1);
  const player = bars.locator('.legend > div').filter({ hasText: 'Дима' });
  await expect(player).toContainText(formatNumber(score));
  await expect(player.locator('strong')).toHaveText('76%');
  await expect(bars.locator('.combined')).toContainText(/12\s766 из 20\s000/);
  await expect(bars.locator('.combined strong')).toHaveText('63,8%');
  const fill = bar.getByTitle(/^Дима ·/);
  await expect(fill).toHaveCSS('background-color', 'rgb(194, 37, 92)');
  const [first, second] = await bar.locator('.track').evaluateAll((segments) =>
    segments.map((el) => {
      const { x, y, right } = el.getBoundingClientRect();
      return { x, y, right };
    }),
  );
  if (!first || !second) throw new Error('Missing player segments');
  expect(second.x).toBeCloseTo(first.right);
  expect(second.y).toEqual(first.y);
  const track = await bar.boundingBox();
  if (!track) throw new Error('Missing score bar');
  expect(first.x).toBeCloseTo(track.x);
  expect(second.right).toBeLessThan(track.x + track.width);
  // The personal maximum occupies half of the shared two-player capacity.
  const ratio =
    (await fill.evaluate((node) => node.getBoundingClientRect().width)) / (track.width / 2);
  expect(ratio).toBeCloseTo(score / 10000, 3);
}

async function assertArchiveRunningScores(
  host: Page,
  first: number,
  second: number,
): Promise<void> {
  const statistics = await openStatistics(host);
  await statistics.getByRole('button', { name: 'Прошлые игры' }).click();
  await statistics.getByRole('button', { name: /Стандартная.*с перемещением/ }).click();
  const replay = statistics.getByRole('region', { name: 'Разбор партии' });
  const summary = statistics.getByRole('region', { name: 'Итоги матча', exact: true });
  await expect(summary.getByRole('region', { name: 'Места после раундов' })).toContainText(
    formatNumber(first + second),
  );
  await expect(
    summary
      .getByRole('region', { name: 'Очки по раундам' })
      .getByText('+600 за страну', { exact: true })
      .first(),
  ).toBeVisible();
  await verifyMatrixZeros(summary.getByRole('region', { name: 'Очки по раундам' }));
  await checkPlayerBars(summary, first + second);
  await capture(host, 'archive-bonus');
  await assertLocationLinks(replay, 55.7558, 37.6173);
  const answer = replay.getByRole('button', { name: /Дима.*Игрок/ });
  await expect(answer.locator('.total')).toContainText(formatNumber(first));
  await expect(replay.locator('.answer').first()).toHaveAccessibleName(/Оля/);
  await expect(answer.getByText('+600 за страну', { exact: true })).toBeVisible();
  await switchToRoundWithoutTrails(replay);
  await assertLocationLinks(replay, 48.8566, 2.3522);
  await expectCappedBonus(answer);
  await expect(replay.locator('.answer').first()).toHaveAccessibleName(/Дима/);
  await expect(answer.locator('.earned')).toContainText(`+${formatNumber(second)}`);
  await expect(answer.locator('.total')).toContainText(formatNumber(first + second));
  await expect(answer).toHaveAccessibleName(/Место 1.*Подъём на 1 место с прошлого раунда/);
  await expectCountryMiss(replay.getByRole('button', { name: /Оля.*Игрок/ }));
  await summary.getByRole('button', { name: /Открыть разбор.*Р1/ }).click();
  await assertLocationLinks(replay, 55.7558, 37.6173);
  await expect(statistics.getByText('geoaissr', { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(
    statistics.getByRole('button', { name: 'Прошлые игры', exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await statistics.getByRole('button', { name: 'К списку игр' }).click();
  await expect(summary).toBeHidden();
}

async function omitSavedArchiveBonus(page: Page): Promise<void> {
  await page.route(
    /\/api\/statistics\/matches\/[^/]+$/,
    async (route) => {
      const response = await route.fetch();
      const detail = (await response.json()) as StatisticsMatchDetail;
      const boosted = detail.rounds[0]?.answers.find((entry) => entry.countryBonusPoints === 600);
      if (!boosted) throw new Error('Expected a saved country bonus in the first round');
      // The old replay response stored the same round score but omitted the bonus breakdown.
      delete boosted.countryBonusPoints;
      await route.fulfill({ response, json: detail });
    },
    { times: 1 },
  );
}

const moscow = { lat: 55.7558, lng: 37.6173 };
const wrongPin = { lat: 0, lng: 0 };
const lostPoints =
  5000 - calculateRoundScore(haversineDistanceKm(moscow, wrongPin), WORLD_DIAGONAL_KM);
const pinFeedbackText = `Одна из ваших прежних меток принесла бы на ${formatPoints(lostPoints)} больше.`;

async function expectPrivatePinFeedback(self: Page, peer: Page): Promise<void> {
  await expect(self.getByTestId('pin-feedback')).toHaveText(pinFeedbackText);
  await expect(peer.getByText(/Правильный ответ:/)).toBeVisible();
  await expect(peer.getByTestId('pin-feedback')).toHaveCount(0);
}

async function expectPeerArchiveWithoutFeedback(guest: Page, guestUrl: string): Promise<void> {
  await guest.goto(guestUrl);
  const statistics = await openStatistics(guest);
  await expect(statistics.getByRole('region', { name: 'Перемещения метки' })).toContainText(
    'Пока нет раундов',
  );
  await statistics.getByRole('button', { name: 'Прошлые игры' }).click();
  await statistics.getByRole('button', { name: /Стандартная.*с перемещением/ }).click();
  const replay = statistics.getByRole('region', { name: 'Разбор партии' });
  await expect(replay.getByRole('button', { name: /Оля.*Игрок/ })).toBeVisible();
  await expect(replay.getByTestId('pin-feedback')).toHaveCount(0);
}

async function inspectArchiveJournal(page: Page, replay: Locator): Promise<void> {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/frames/')) requests.push(request.url());
  });
  const botAnswer = replay.getByRole('button', { name: /Клод.*ИИ/ });
  await botAnswer.click();
  const reader = page.getByRole('dialog', { name: 'Рассуждения ИИ' });
  await expect(page.locator('.replay .answer').filter({ hasText: 'Клод' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const journal = reader.getByRole('article', { name: 'Мысли Клод' });
  await expect(journal.getByText(/^I saw/)).toBeVisible();
  await journal.getByRole('button', { name: /^Ход за ходом/ }).click();
  await expect(journal.getByRole('heading', { name: 'Первый взгляд' })).toBeVisible();
  await expect(journal.getByText('Вывод:', { exact: true }).first()).toBeVisible();
  expect(requests).toHaveLength(0);

  const frame = journal.getByRole('button', { name: /^Кадр шага 0:/ }).first();
  await expect(frame).toContainText('Открыть снимок');
  await frame.click();
  const preview = page.getByRole('dialog', { name: 'Снимок бота' });
  const image = preview.getByRole('img');
  await expect(image).toBeVisible();
  await expect(image).toHaveJSProperty('naturalWidth', 400);
  expect(requests).toHaveLength(1);
  const imageRequest = requests[0];
  if (!imageRequest) throw new Error('The archived frame was not requested');
  expect((await page.request.get(imageRequest)).status()).toBe(401);
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await expect(frame).toBeFocused();
  await expect(reader).toBeVisible();
  await assertAxeClean(page, 'Statistics journal reader');
  const desktop = page.viewportSize();
  if (!desktop) throw new Error('Missing desktop viewport');
  await page.setViewportSize({ width: 320, height: 700 });
  await frame.scrollIntoViewIfNeeded();
  await expect(frame).toBeInViewport({ ratio: 1 });
  await expect(reader).toBeInViewport({ ratio: 1 });
  for (const panel of [reader, reader.locator('.journal-scroll')]) {
    expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  await assertNoHorizontalOverflow(page);
  await page.setViewportSize(desktop);
  await page.keyboard.press('Escape');
  await expect(reader).toHaveCount(0);
  await expect(botAnswer).toBeFocused();
  await expect(page.getByRole('dialog', { name: 'Статистика', exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
}

async function showOwnTrail(replay: Locator, screen: string): Promise<void> {
  const toggle = replay.getByRole('button', { name: 'Показать ход догадок' });
  const legend = replay.getByRole('list', { name: 'Ход догадок' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(legend).toHaveCount(0);
  await replay.page().emulateMedia({ reducedMotion: 'reduce' });
  await toggle.hover();
  const hoverColor = await toggle.evaluate((node) => getComputedStyle(node).backgroundColor);
  await toggle.click();
  await expect(toggle).not.toHaveCSS('background-color', hoverColor);
  await replay.page().emulateMedia({ reducedMotion: null });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(legend.getByRole('listitem')).toHaveText([/Клод: .+ → .+/, /Вы: .+ → .+/]);
  await assertReplayColumns(replay);
  await capture(replay.page(), screen);
  await toggle.click();
  await expect(legend).toHaveCount(0);
}

async function expectBotOverview(statistics: Locator): Promise<void> {
  await statistics
    .getByRole('combobox', { name: 'Чьи результаты' })
    .selectOption({ label: 'Клод · ИИ' });
  await expect(statistics.getByRole('heading', { name: 'Клод', exact: true })).toBeVisible();
  await statistics.getByRole('button', { name: 'Обзор', exact: true }).click();
  await expect(statistics.getByRole('heading', { name: 'По режимам' })).toBeVisible();
  await expect(statistics.locator('[data-avatar-base]')).toHaveAttribute(
    'data-avatar-base',
    'robot',
  );
}

// Value: protects=real pin feedback persists across restart and is visible only to its owner;
// fails_when=the match writer drops feedback, replay or stats ignore it, or the peer sees it;
// why_new=existing archive assertions only covered geometry and injected metadata; seam=none;
// no_claim=uses fake panoramas and map UI rather than the live map provider.
// protects=archived replay row alignment, touch targets and distinct trail toggle; fails_when=the header spreads out or the pressed style matches hover; why_new=the existing replay checks only exercised trail data; seam=none; no_claim=no live map provider checks
test('lobby statistics reopen a played round with human guesses and the bot explanation', async ({
  page: host,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 1, seedBot: true, shortRoundIntro: true });
  const guest = await ruPage(browser);
  try {
    await submitAt(host, [wrongPin], moscow);
    await join(host, server.hostUrl, 'Оля');
    await host.route('**/api/statistics?*', (route) => route.abort(), { times: 1 });
    const empty = await openStatistics(host);
    await expect(empty.getByText('Не удалось загрузить статистику.')).toBeVisible();
    await empty.getByRole('button', { name: 'Повторить' }).click();
    await expect(empty.getByText(/Сыграйте первую партию/)).toBeVisible();
    await host.keyboard.press('Escape');
    await expect(host.getByRole('button', { name: 'Статистика', exact: true })).toBeFocused();

    await join(guest, server.guestUrl, 'Дима');
    await finishMatch(host, guest, 1, true);
    const final = host.getByRole('region', { name: 'Разбор партии' });
    await expect(final.getByTestId('pin-feedback')).toHaveText(pinFeedbackText);
    await test.step('Inspect the live final trail', () => showOwnTrail(final, 'match-columns'));
    // This checks cold archive reads. Disconnect both live matches before the server
    // releases its port so a reconnect cannot replace the newly opened archive.
    await Promise.all([host.goto('about:blank'), guest.goto('about:blank')]);
    await server.restart();
    await host.goto(server.hostUrl);

    const statistics = await openStatistics(host);
    await expect(statistics.getByRole('heading', { name: 'По режимам' })).toBeVisible();
    const pinStats = statistics.getByRole('region', { name: 'Перемещения метки' });
    await expect(pinStats).toContainText(`Очки по правилам партии: ${formatNumber(-lostPoints)}`);
    await expect(pinStats).toContainText('Очков стало больше: 0% (0 из 1)');
    await statistics.getByRole('button', { name: /Дима/ }).click();
    await expect(pinStats).toHaveCount(0);
    await expect(statistics.getByRole('heading', { name: 'Дима', exact: true })).toBeVisible();
    await statistics.getByRole('button', { name: 'Прошлые игры' }).click();
    await statistics.getByRole('button', { name: /Стандартная.*с перемещением/ }).click();
    const map = statistics.getByTestId('offline-results-map').locator('canvas');
    await expect(map).toBeVisible();
    const replay = statistics.getByRole('region', { name: 'Разбор партии' });
    await expect(replay.getByTestId('pin-feedback')).toHaveText(pinFeedbackText);
    await expect(
      replay.getByRole('group', { name: 'Раунд', exact: true }).getByRole('button'),
    ).toHaveAccessibleName('Раунд 1 · Россия');
    await assertReplayDesktopHeader(replay);
    await test.step('Inspect the archived trail', () => showOwnTrail(replay, 'archive-columns'));
    const humanAnswer = replay.getByRole('button', { name: /Дима.*Игрок/ });
    await clickArchivedPin(map, 'p-2');
    await expect(humanAnswer).toHaveAttribute('aria-pressed', 'true');
    await expect(replay.locator('.explanation')).toHaveCount(0);
    await expect(host.getByRole('dialog', { name: 'Рассуждения ИИ' })).toHaveCount(0);
    await expect(humanAnswer.getByText(/за страну/)).toHaveCount(0);
    await inspectArchiveJournal(host, replay);
    await assertAxeClean(host, 'Statistics replay');
    await host.setViewportSize({ width: 320, height: 700 });
    await assertReplayMobileControls(replay, 320);
    await assertNoHorizontalOverflow(host);
    expect(await replay.evaluate((node) => node.getBoundingClientRect().right)).toBeLessThanOrEqual(
      320,
    );
    await expectBotOverview(statistics);
    await expectPeerArchiveWithoutFeedback(guest, server.guestUrl);
    const response = await host.request.get(`${server.baseUrl}/api/statistics`);
    expect(response.status()).toBe(401);
  } finally {
    await guest.close();
    await server.stop();
  }
});

// Value: protects=round location links in the final and archived replays;
// fails_when=a link is missing, uses the wrong coordinates or zoom, or stays on the first round;
// why_new=the score checks did not exercise external links; seam=none;
// no_claim=the browser checks local links, not the external map services.
async function returnToLobby(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'В лобби', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
}

test('the final screen shows the country bonus and the replay recovers it from older records', async ({
  page: host,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 2 });
  const guest = await ruPage(browser);
  try {
    await submitAt(host, [moscow, { lat: 15, lng: 40 }], wrongPin);
    await submitAt(guest, [
      { lat: 55.75, lng: 59.545 },
      { lat: 48.8566, lng: 2.3522 },
    ]);
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    await host.getByRole('button', { name: 'Настройки партии', exact: true }).click();
    const settings = host.getByRole('dialog', { name: 'Настройки партии' });
    await settings.getByText('Дополнительные правила', { exact: true }).click();
    await settings.getByRole('checkbox', { name: 'Множитель за угаданную страну' }).check();
    await expect(
      settings.getByRole('spinbutton', { name: 'Множитель', exact: true }),
    ).toBeVisible();
    await settings.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await finishMatch(host, guest, 2);

    const matrix = host.getByRole('region', { name: 'Очки по раундам' });
    const row = matrix.getByRole('row').filter({ has: host.getByRole('cell', { name: /Дима/ }) });
    const first = row.getByRole('cell').nth(1);
    const second = row.getByRole('cell').nth(2);
    const firstScore = Number((await first.locator('.earned').innerText()).replace(/\D/g, ''));
    const secondScore = Number((await second.locator('.earned').innerText()).replace(/\D/g, ''));
    expect(firstScore).toBe(2601);
    await verifyMatrixBonus(matrix, first, second);
    await checkPlayerBars(host.locator('.final-page'), firstScore + secondScore);
    await capture(host, 'final-bonus');
    const total = firstScore + secondScore;

    await verifyNarrowBonus(host, matrix, first);
    await host.setViewportSize({ width: 320, height: 700 });
    await expect(first.locator('.total')).toContainText(formatNumber(firstScore));
    await expect(first).not.toContainText(/Подъём|Снижение/);
    await expect(second.locator('.total')).toContainText(formatNumber(total));
    await expect(second).toContainText('↑1');
    await expect(row.getByRole('cell').nth(3)).toHaveText(formatNumber(total));
    await assertNoHorizontalOverflow(host);

    const replay = host.getByRole('region', { name: 'Разбор партии' });
    await assertLocationLinks(replay, 55.7558, 37.6173);
    await expect(replay.locator('.answer').first()).toHaveAccessibleName(/Оля/);
    const answer = replay.getByRole('button', { name: /Дима/ });
    await expect(answer.getByText('+600 за страну', { exact: true })).toBeVisible();
    await answer.click();
    await expect(answer).toHaveAttribute('aria-pressed', 'true');
    await expect(replay.locator('.explanation')).toHaveCount(0);
    await switchToRoundWithoutTrails(replay);
    await assertLocationLinks(replay, 48.8566, 2.3522);
    await expectCappedBonus(answer);
    await expectCountryMiss(replay.getByRole('button', { name: /Оля.*Игрок/ }));
    await expect(replay.locator('.answer').first()).toHaveAccessibleName(/Дима/);
    await expect(replay.getByRole('button', { name: /Оля/ })).toHaveAccessibleName(
      /Место 2.*Снижение на 1 место с прошлого раунда/,
    );
    await expect(replay.getByRole('button', { name: /Дима/ }).locator('.total')).toContainText(
      formatNumber(total),
    );

    await returnToLobby(guest);
    await returnToLobby(host);
    await omitSavedArchiveBonus(host);
    await host.setViewportSize({ width: 1280, height: 800 });
    await assertArchiveRunningScores(host, firstScore, secondScore);
  } finally {
    await guest.close();
    await server.stop();
  }
});

async function verifyNarrowBonus(host: Page, matrix: Locator, first: Locator) {
  await host.setViewportSize({ width: 375, height: 812 });
  await expect
    .poll(() =>
      matrix.locator('.table-scroll').evaluate((node) => node.scrollWidth <= node.clientWidth),
    )
    .toBe(true);
  await expect(first.getByText('+600 за страну', { exact: true })).toBeVisible();
}

async function verifyMatrixBonus(matrix: Locator, first: Locator, second: Locator): Promise<void> {
  await expect(first.getByText('+600 за страну', { exact: true })).toBeVisible();
  await verifyMatrixZeros(matrix);
  await expect(matrix.getByRole('group', { name: 'Основной счёт' })).toHaveCount(0);
  await expect(second.locator('.earned')).toBeVisible();
  await expect(second.locator('.total')).toBeVisible();
  await expect(second.locator('.placement')).toBeVisible();
}

async function verifyMatrixZeros(matrix: Locator): Promise<void> {
  const host = matrix.getByRole('row').filter({ hasText: 'Оля' }).getByRole('cell');
  const guest = matrix.getByRole('row').filter({ hasText: 'Дима' }).getByRole('cell');
  await expectCappedBonus(host.nth(1));
  await expectCountryMiss(host.nth(2));
  await expectCappedBonus(guest.nth(2));
}

async function expectCappedBonus(scope: Locator): Promise<void> {
  const reason = 'Страна угадана, но достигнут лимит очков для бонуса.';
  const badge = scope.locator('.bonus-zero');
  await expect(badge).toHaveAttribute('title', reason);
  await expect(badge.locator('.sr-only').first()).toHaveText(reason);
  await expect(badge.getByText('+0 за страну', { exact: true })).toBeVisible();
}

async function expectCountryMiss(scope: Locator): Promise<void> {
  await expect(scope).toBeVisible();
  await expect(scope.getByText(/за страну|Страна угадана/)).toHaveCount(0);
  await expect(scope.locator('.bonus, .bonus-zero')).toHaveCount(0);
  await expect(scope.getByTitle(/стран/i)).toHaveCount(0);
}

function seedFilteredHistory(dataDir: string) {
  const raw: unknown = JSON.parse(readFileSync(path.join(dataDir, 'profiles.json'), 'utf8'));
  const host = profilesFileSchema.parse(raw).profiles[0];
  if (!host) throw new Error('Missing viewer');
  const scores = Array.from({ length: 26 }, (_, i) => 526 - i);
  for (const score of scores.toReversed()) {
    const record = historicalWin(host);
    const date = new Date(Date.UTC(2025, 6, score - 500, 16));
    record.matchId = `sample-${score}`;
    record.endedAt = date.toISOString();
    record.startedAt = new Date(date.getTime() - 60_000).toISOString();
    record.plannedRounds = score % 2 ? 10 : 1;
    const player = record.participants[0];
    const round = record.rounds[0];
    if (!player || !round) throw new Error('Missing historical round');
    player.totalScore = score;
    player.name = host.nick;
    round.answers = [{ id: player.id, roundScore: score, lat: 55.1, lng: 37, distanceKm: 12 }];
    if (score === 526) {
      record.participants.push({
        ...player,
        profileId: 'other',
        id: 'visitor',
        name: 'Ирина',
        color: 'p-5',
        rank: 2,
        totalScore: 300,
      });
    }
    appendFileSync(path.join(dataDir, 'matches.jsonl'), JSON.stringify(record) + '\n');
  }
  return scores;
}

async function expectPages(dialog: Locator, scores: number[]) {
  const rows = dialog.getByRole('region', { name: 'Результаты партий' }).locator('td strong');
  const more = dialog.getByRole('button', { name: 'Показать ещё' });
  for (let count = 12; count < scores.length; count += 12) {
    await expect(rows).toHaveText(scores.slice(0, count).map(String));
    await more.click();
  }
  await expect(rows).toHaveText(scores.map(String));
  await expect(more).toHaveCount(0);
}

// Value: protects=one sample across chart, pagination and replay; fails_when=a page skips,
// repeats or retains stale data; seam=real archive; no_claim=live game services.
test('completion changes reset the selected replay, player, chart and history pages', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 1 });
  try {
    await page.setViewportSize({ width: 1536, height: 960 });
    await join(page, server.hostUrl, 'Марина');
    const scores = seedFilteredHistory(server.dataDir);
    await server.restart();
    await page.goto(server.hostUrl);
    const dialog = await openStatistics(page);
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const summary = dialog.getByRole('region', { name: 'Сводка' });
    await expect(button('Завершённые')).toHaveAttribute('aria-pressed', 'true');
    await expect(summary).toContainText('Все партии: 13');
    const range = dialog.getByRole('combobox', { name: 'Количество игр на графике' });
    await range.selectOption('5');
    await button('Прошлые игры').click();
    await expectPages(
      dialog,
      scores.filter((n) => n % 2 === 0),
    );
    await button('Незавершённые').click();
    await expect(button('Незавершённые')).toHaveAttribute('aria-pressed', 'true');
    await capture(page, 'statistics-filtered-history');
    await expectPages(
      dialog,
      scores.filter((n) => n % 2 === 1),
    );
    await button('Обзор').click();
    await expect(range).toHaveValue('12');
    const points = dialog.getByRole('button', { name: /Открыть игру.*Очков за раунд/ });
    await expect(points).toHaveCount(12);
    await expect(points.last()).toHaveAccessibleName(/525$/);
    await points.last().click();
    const replay = dialog.getByRole('region', { name: 'Разбор партии' });
    await expect(replay).toBeVisible();
    await button('Все партии').click();
    await expect(replay).toHaveCount(0);
    await expectPages(dialog, scores);
    await button('В лобби').click();
    await openStatistics(page);
    await expect(button('Все партии')).toHaveAttribute('aria-pressed', 'true');
    await expect(summary).toContainText('Все партии: 26');
    const players = dialog.getByRole('complementary', { name: 'Выбор игрока' });
    await players.getByRole('button', { name: /Ирина/ }).click();
    await expect(summary).toContainText('Совместные партии: 1');
    await button('Незавершённые').click();
    await expect(summary).toContainText('Все партии: 13');
    await expect(players.getByRole('button', { name: /Марина/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(players.getByRole('button', { name: /Ирина/ })).toHaveCount(0);
  } finally {
    await server.stop();
  }
});
