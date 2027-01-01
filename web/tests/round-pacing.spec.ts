import { expect, type Locator, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { russianFormat } from '../src/i18n/format';
import { submitAt } from './results-fixture';
import { startIsolatedFakeServer } from './helpers';
import {
  closeLobbyDialog,
  expectLobbyPlayers,
  openLobbyDialog,
  readyInLobby,
} from './lobby-navigation';

const { formatNumber } = russianFormat;

async function join(page: Page, url: string, nick: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(nick);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

async function guess(page: Page): Promise<void> {
  const map = page.getByTestId('fake-guess-map').locator('canvas');
  await expect(map).toBeVisible({ timeout: 12_000 });
  await map.click({ position: { x: 80, y: 80 } });
  await page.getByRole('button', { name: 'Угадать', exact: true }).click();
}

// Value: protects=the visible block table renders block totals and places;
// fails_when=the table omits, swaps or shows per-round scores instead of block scores;
// why_new=the original assertion checked the player's name only; seam=none;
// no_claim=does not exercise displayed overall movement in later blocks.
test('block mode previews a round, pauses for replay, and finishes a short last block automatically', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 3 });
  try {
    await submitAt(page, [
      { lat: 55.7558, lng: 37.6173 },
      { lat: 48.8566, lng: 2.3522 },
    ]);
    await join(page, server.hostUrl, 'Оля');
    const settings = await openLobbyDialog(page, 'Настройки партии');
    const pause = settings.getByLabel('Пауза между раундами');
    const labels = ['До продолжения ведущим', 'На 5 секунд', 'После блока раундов'];
    await expect(pause.locator('option')).toHaveText(labels);
    await expect(pause).toHaveValue('1');
    await expect(pause.locator('option:checked')).toHaveText('До продолжения ведущим');
    await pause.selectOption('0');
    await expect(pause.locator('option:checked')).toHaveText('На 5 секунд');
    await pause.selectOption('2');
    await expect(pause.locator('option:checked')).toHaveText('После блока раундов');
    await expect(settings.getByLabel('Раундов в блоке')).toHaveValue('2');
    await closeLobbyDialog(settings);
    await page.getByRole('button', { name: 'Начать', exact: true }).click();
    await guess(page);
    const preview = page.getByText('Скоро начнётся следующий раунд');
    await expect(preview).toBeVisible();
    await expect(page.getByRole('button', { name: 'Дальше', exact: true })).toHaveCount(0);
    await expect(preview).toBeHidden({ timeout: 8_000 });
    await guess(page);
    await expect(page.getByRole('heading', { name: 'Итоги блока' })).toBeVisible();
    const table = page.getByRole('table', { name: 'Места и очки за блок' });
    await expect(table).toContainText('Оля');
    await expect(table.getByRole('cell')).toHaveText([
      '1',
      formatNumber(10_000),
      '1 (первый блок или новый участник)',
    ]);
    const menu = page.getByRole('button', { name: 'Меню хоста' });
    await menu.click();
    await page.getByRole('menuitem', { name: 'Завершить партию' }).click();
    await expect(page.getByRole('button', { name: 'Отмена', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Отмена', exact: true }).click();
    await menu.click();
    const replay = page.getByRole('region', { name: 'Разбор блока' });
    const first = replay.getByRole('button', { name: /^Раунд 1 ·/ });
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    const perRound = replay.getByRole('table', { name: 'Результаты раунда 1', exact: true });
    await expect(perRound.getByRole('cell')).toHaveText([formatNumber(5000), '0 м', '—']);
    await page.getByRole('button', { name: 'Дальше', exact: true }).click();
    await guess(page);
    await expect(page.getByText('Скоро — итоги партии')).toBeVisible();
    await expect(page.locator('.rounds-matrix')).toBeVisible({ timeout: 12_000 });
  } finally {
    await server.stop();
  }
});

test('a connected guest can cancel the host start question by marking ready', async ({
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 1 });
  const host = await ruPage(browser);
  const guest = await ruPage(browser);
  try {
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    await expectLobbyPlayers(host, 2);
    const start = host.getByRole('button', { name: 'Начать', exact: true });
    await start.click();
    const question = host.getByRole('dialog', { name: 'Не все готовы' });
    await expect(question).toContainText('Дима');
    await expect(question.getByRole('button', { name: 'Начать', exact: true })).toBeDisabled();
    await guest.getByRole('button', { name: 'Я готов', exact: true }).click();
    await expect(question).toHaveCount(0);
    await expect(host.getByRole('article', { name: 'Дима' }).locator('.ready-mark')).toBeVisible();
    await start.click();
    await guess(host);
    await guess(guest);
    await expect(host.getByText(/Правильный ответ:/)).toBeVisible();
  } finally {
    await Promise.all([host.close(), guest.close()]);
    await server.stop();
  }
});

async function inspectAutomaticPreview(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'почему?' }).click();
  const reader = page.getByRole('dialog', { name: 'Рассуждения ИИ' });
  await expect(reader.getByRole('article', { name: 'Мысли Клод' })).toBeVisible();
}

async function expectContained(child: Locator, parent: Locator): Promise<void> {
  const [panelBox, cardBox] = await child.evaluate(
    (card, panel) => {
      const bounds = (node: Element) => {
        const { x, width, height } = node.getBoundingClientRect();
        if (!node.isConnected || !node.checkVisibility() || width <= 0 || height <= 0) return null;
        return { x, width };
      };
      if (!panel.contains(card)) throw new Error('Content outside its panel');
      return [bounds(panel), bounds(card)];
    },
    await parent.elementHandle(),
  );
  if (!panelBox || !cardBox) throw new Error('Missing panel or content');
  expect(cardBox.x).toBeGreaterThanOrEqual(panelBox.x);
  expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);
}

async function inspectBlockJournal(page: Page, replay: Locator): Promise<void> {
  const results = replay.getByRole('table', { name: 'Результаты раунда 1', exact: true });
  const why = results.getByRole('button', { name: 'почему?', exact: true });
  await why.scrollIntoViewIfNeeded();
  await expectContained(results, replay);
  const before = await results.boundingBox();
  const panelBefore = await replay.boundingBox();
  await why.click();
  const reader = page.getByRole('dialog', { name: 'Рассуждения ИИ' });
  const journal = reader.getByRole('article', { name: 'Мысли Клод' });
  await expect(journal).toContainText('Раунд 1 · Россия');
  await expect(journal.locator('.bot-story')).toContainText('Russia');
  await journal.getByRole('button', { name: /^Ход за ходом/ }).click();
  await expect(journal.getByRole('heading', { name: 'Первый взгляд' })).toBeVisible();
  const close = journal.getByRole('button', { name: 'свернуть', exact: true });
  // The sticky button must stay fully visible as the journal thumbnails load.
  await close.evaluate((button) => {
    button.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  });
  await expect(journal.getByRole('heading', { name: 'Первый взгляд' })).toBeVisible();
  await expectContained(journal, reader);
  await expect(close).toBeInViewport({ ratio: 1 });
  const background = page.locator('section.replay');
  expect(await background.boundingBox()).toEqual(panelBefore);
  expect(await background.locator('table').boundingBox()).toEqual(before);
  await close.click();
  await expect(journal).toHaveCount(0);
  await expect(why).toBeFocused();
  await why.click();
  await expect(journal).toBeVisible();
  await expect(journal.getByRole('button', { name: /^Ход за ходом/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await page.keyboard.press('Escape');
  await expect(journal).toHaveCount(0);
  await expect(why).toBeFocused();

  // Claude's guess is halfway between the target and the human guess. Zoom to
  // separate all three hit areas while keeping the bot at the canvas centre.
  const zoom = replay.getByRole('button', { name: 'Приблизить карту' });
  for (let i = 0; i < 6; i++) await zoom.click();
  await replay.getByTestId('offline-results-map').locator('canvas').click();
  await expect(journal).toContainText('Раунд 1 · Россия');
  await expect(journal.locator('.bot-story')).toContainText('Russia');
  await close.click();
  await expect(journal).toHaveCount(0);
  await expect(why).toBeFocused();
  await expect(replay.getByRole('button', { name: /^Раунд 1 ·/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
}

// Value: protects=standings scroll and focus during bot pin inspection;
// fails_when=opening a journal replaces the standings or closing loses the reading position;
// why_new=block replay has no standings tab; seam=constrain the two-player table to force overflow;
// no_claim=offline pins only, not Google Maps.
test('a bot pin keeps the scrolled standings open behind the journal', async ({ page }) => {
  const server = await startIsolatedFakeServer({ rounds: 2, seedBot: true });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await submitAt(page, [{ lat: 55.7558 + 0.8, lng: 37.6173 + 0.8 }]);
    await join(page, server.hostUrl, 'Оля');
    await page.getByRole('button', { name: 'Начать', exact: true }).click();
    await guess(page);
    const standings = page.getByRole('tab', { name: 'Рейтинг за игру' });
    await standings.click();
    const scroll = page.locator('#match-standings-panel .table-scroll');
    const offset = await scroll.evaluate((panel) => {
      panel.style.maxHeight = '60px';
      panel.scrollTop = panel.scrollHeight;
      return panel.scrollTop;
    });
    expect(offset).toBeGreaterThan(0);
    const zoom = page.getByRole('button', { name: 'Приблизить карту' });
    for (let i = 0; i < 6; i++) await zoom.click();
    await page.getByTestId('offline-results-map').locator('canvas').click();
    const reader = page.getByRole('dialog', { name: 'Рассуждения ИИ' });
    await expect(reader.getByRole('article', { name: 'Мысли Клод' })).toBeVisible();
    await expect(scroll).toHaveJSProperty('scrollTop', offset);
    await page.keyboard.press('Escape');
    await expect(reader).toHaveCount(0);
    await expect(standings).toHaveAttribute('aria-selected', 'true');
    await expect(standings).toBeFocused();
    await expect(scroll).toHaveJSProperty('scrollTop', offset);
  } finally {
    await server.stop();
  }
});

// Value: protects=block replays keep per-round bot explanations available without revealing hidden standings;
// fails_when=aggregate scores appear mid-match, round one's bot journal cannot be opened, or closing loses focus;
// why_new=the existing block fixture has no bot and keeps standings enabled; seam=none;
// no_claim=exercises fake bot observations, not a live model or map provider.
test('a block without standings still lets players read and close an earlier bot journal', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 2, seedBot: true });
  try {
    await submitAt(page, [{ lat: 55.7558 + 0.8, lng: 37.6173 + 0.8 }]);
    await join(page, server.hostUrl, 'Оля');
    const settings = await openLobbyDialog(page, 'Настройки партии');
    await settings.getByLabel('Пауза между раундами').selectOption('2');
    await settings.getByText('Дополнительные правила', { exact: true }).click();
    const showStandings = settings.getByRole('checkbox', {
      name: 'Показывать рейтинг между раундами',
    });
    await showStandings.uncheck();
    await expect(showStandings).not.toBeChecked();
    await closeLobbyDialog(settings);
    await page.getByRole('button', { name: 'Начать', exact: true }).click();
    await guess(page);
    const preview = page.getByText('Скоро начнётся следующий раунд');
    await expect(preview).toBeVisible({ timeout: 12_000 });
    // Start the same deadline before inspecting: reading must not buy extra time.
    await Promise.all([
      expect(preview).toBeHidden({ timeout: 8_000 }),
      inspectAutomaticPreview(page),
    ]);
    await expect(page.locator('.journal-reader')).toHaveCount(0);
    await guess(page);
    const replay = page.getByRole('region', { name: 'Разбор блока' });
    await expect(replay).toBeVisible({ timeout: 12_000 });
    await expect(page.getByRole('table', { name: 'Места и очки за блок' })).toHaveCount(0);
    await page.setViewportSize({ width: 850, height: 800 });
    await replay.getByRole('button', { name: /^Раунд 1 ·/ }).click();
    await inspectBlockJournal(page, replay);
    await page.getByRole('button', { name: 'К итогам', exact: true }).click();
    await expect(page.locator('.rounds-matrix')).toBeVisible({ timeout: 12_000 });
  } finally {
    await server.stop();
  }
});

test('block replay shows +0 for a capped hit and a dash for the earlier miss', async ({ page }) => {
  const server = await startIsolatedFakeServer({ rounds: 2 });
  try {
    // Paris misses Moscow in round one, then hits the target in round two.
    const paris = { lat: 48.8566, lng: 2.3522 };
    await submitAt(page, [paris, paris]);
    await join(page, server.hostUrl, 'Оля');
    const settings = await openLobbyDialog(page, 'Настройки партии');
    await settings.getByLabel('Пауза между раундами').selectOption('2');
    await settings.getByText('Дополнительные правила', { exact: true }).click();
    await settings.getByRole('checkbox', { name: 'Множитель за угаданную страну' }).check();
    await closeLobbyDialog(settings);
    await page.getByRole('button', { name: 'Начать', exact: true }).click();
    await guess(page);
    const preview = page.getByText('Скоро начнётся следующий раунд');
    await expect(preview).toBeVisible();
    await expect(preview).toBeHidden({ timeout: 8_000 });
    await guess(page);
    const replay = page.getByRole('region', { name: 'Разбор блока' });
    const capped = replay.getByRole('table', { name: 'Результаты раунда 2', exact: true });
    const bonus = capped.getByRole('cell').nth(2).locator('.bonus-zero.compact');
    const reason = 'Страна угадана, но достигнут лимит очков для бонуса.';
    await expect(bonus).toHaveAttribute('title', reason);
    await expect(bonus).toContainText(reason);
    await expect(bonus.getByText('+0 за страну', { exact: true })).toBeAttached();
    await replay.getByRole('button', { name: /^Раунд 1 ·/ }).click();
    const table = replay.getByRole('table', { name: 'Результаты раунда 1', exact: true });
    const miss = table.getByRole('cell').nth(2);
    await expect(miss).toHaveText('—');
    await expect(miss).not.toHaveAttribute('title');
    await expect(miss.locator('.bonus, .bonus-zero, [title]')).toHaveCount(0);
  } finally {
    await server.stop();
  }
});

test('the automatic deadline resets scrolled results and defers winner focus for an open profile', async ({
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  const host = await ruPage(browser, { reducedMotion: 'reduce' });
  const guest = await ruPage(browser, { reducedMotion: 'reduce' });
  try {
    await submitAt(host, [{ lat: 55.7558, lng: 37.6173 }]);
    await join(host, server.hostUrl, 'Оля');
    const settings = await openLobbyDialog(host, 'Настройки партии');
    await settings.getByLabel('Пауза между раундами').selectOption('0');
    await closeLobbyDialog(settings);
    await join(guest, server.guestUrl, 'Дима');
    await expectLobbyPlayers(host, 2);
    await readyInLobby(host, guest);
    await host.getByRole('button', { name: 'Начать', exact: true }).click();
    await guess(host);
    await host.setViewportSize({ width: 375, height: 480 });
    await guess(guest);

    const preview = 'Скоро — итоги партии';
    await expect(host.getByText(preview)).toBeVisible();
    await expect(guest.getByText(preview)).toBeVisible();
    const offset = await host.evaluate(() => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      return window.scrollY;
    });
    expect(offset).toBeGreaterThan(0);
    await guest.getByRole('button', { name: 'Профиль', exact: true }).click();
    const profile = guest.getByRole('dialog', { name: 'Профиль' });
    const close = profile.getByRole('button', { name: 'Закрыть' });
    await close.focus();
    await expect(close).toBeFocused();
    await expect(guest.getByText(preview)).toBeVisible();

    // Neither player advances. The server deadline changes both views to FINAL.
    const heading = { name: 'Победил: Оля', exact: true };
    const winner = host.getByRole('heading', heading);
    await expect(winner).toBeInViewport({ ratio: 1, timeout: 8_000 });
    await expect(winner).toBeFocused();
    expect(await host.evaluate(() => window.scrollY)).toBe(0);
    await expect(profile.getByRole('button', { name: 'Сохранить' })).toBeVisible();
    await expect(close).toBeFocused();
    await guest.keyboard.press('Escape');
    await expect(profile).toBeHidden();
    await expect(guest.getByRole('heading', heading)).toBeFocused();
  } finally {
    await Promise.all([host.close(), guest.close()]);
    await server.stop();
  }
});
