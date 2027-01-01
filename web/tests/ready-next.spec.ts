import { capture } from './results-screens';
import { openRoundRoster } from './round-roster';
import { readyInLobby } from './lobby-navigation';
// Protects readiness between rounds, the safe default of its confirmation dialog, and the
// rating setting that hides the between-round standings without hiding the final podium.
import { expect, type Page } from '@playwright/test';
import { test, ruContext, ruPage } from './russian-ui';
import { startIsolatedFakeServer, type StartedFakeApp } from './helpers';

let server: StartedFakeApp | undefined;

test.beforeAll(async () => {
  server = await startIsolatedFakeServer({ seedBot: true, rounds: 2 });
});

test.afterAll(async () => {
  await server?.stop();
});

async function join(page: Page, url: string, nick: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(nick);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
  const notice = page.getByRole('button', { name: 'Понятно', exact: true });
  if (await notice.isVisible()) await notice.click();
}

async function guess(page: Page): Promise<void> {
  const canvas = page.getByTestId('fake-guess-map').locator('canvas');
  await expect(canvas).toBeVisible({ timeout: 12_000 });
  // Hover expands the dock with a CSS transition; click only once its size has settled.
  await canvas.hover();
  let box = await canvas.boundingBox();
  await expect
    .poll(async () => {
      const prev = box;
      box = await canvas.boundingBox();
      return prev !== null && box !== null && prev.width === box.width;
    })
    .toBe(true);
  if (!box) throw new Error('the guess map has no box');
  await page.mouse.click(box.x + 140, box.y + 110);
  await page.getByRole('button', { name: 'Угадать' }).click();
}

/** The host switches the between-round rating off; the guest sees the option off and locked. */
async function hideMatchStandings(host: Page, guest: Page): Promise<void> {
  for (const viewer of [host, guest]) {
    await viewer.getByRole('button', { name: 'Настройки партии', exact: true }).click();
    await viewer.getByText('Дополнительные правила', { exact: true }).click();
  }
  const label = 'Показывать рейтинг между раундами';
  const hostToggle = host.getByRole('checkbox', { name: label });
  const guestToggle = guest.getByRole('checkbox', { name: label });
  await expect(hostToggle).toBeChecked();
  await expect(guestToggle).toBeChecked();
  await expect(guestToggle).toBeDisabled();
  await host.getByRole('checkbox', { name: 'Множитель за угаданную страну' }).check();
  const cap = host.getByRole('spinbutton', { name: 'Потолок умножения (очки)' });
  await cap.fill('6000');
  await cap.press('Tab');
  await expect(guest.getByRole('spinbutton', { name: 'Потолок умножения (очки)' })).toHaveValue(
    '6000',
  );
  await hostToggle.uncheck();
  await expect(guestToggle).not.toBeChecked();
  await host.keyboard.press('Escape');
  await guest.keyboard.press('Escape');
}

/** The host is asked about a guest who is still reading; «Отмена», Escape and a ready click answer. */
async function askBeforeNextRound(host: Page, guest: Page): Promise<void> {
  // The host has «Дальше» where the guest has «Готов».
  await expect(host.getByRole('button', { name: 'Готов', exact: true })).toHaveCount(0);
  await expect(guest.getByRole('button', { name: 'Дальше' })).toHaveCount(0);
  await expect(host.getByText('Готовы: 0 из 1')).toBeVisible();

  await host.getByRole('button', { name: 'Дальше' }).click();
  const question = host.getByRole('dialog', { name: 'Не все готовы' });
  await expect(question).toContainText('Дима ещё не нажал(а) «Готов». Точно запускаем?');
  const cancel = question.getByRole('button', { name: 'Отмена' });
  const proceed = question.getByRole('button', { name: 'Запускать' });
  const confirmed = question.getByRole('checkbox', { name: 'Я уверен' });
  await expect(cancel).toBeFocused();
  await expect(proceed).toBeDisabled();
  await confirmed.check();
  await expect(proceed).toBeEnabled();
  await cancel.click();
  await expect(question).toHaveCount(0);
  await expect(host.getByText(/Правильный ответ:/)).toBeVisible();
  await expect(guest.getByText(/Правильный ответ:/)).toBeVisible();

  // Escape answers the question like «Отмена».
  await host.getByRole('button', { name: 'Дальше' }).click();
  await expect(question).toBeVisible();
  await expect(confirmed).not.toBeChecked();
  await expect(proceed).toBeDisabled();
  await host.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(host.getByText(/Правильный ответ:/)).toBeVisible();

  // The guest becomes ready while the host is looking at the question: it closes by itself.
  await host.getByRole('button', { name: 'Дальше' }).click();
  await expect(question).toBeVisible();
  await guest.getByRole('button', { name: 'Готов', exact: true }).click();
  await expect(guest.getByRole('button', { name: 'Вы готовы' })).toBeDisabled();
  await expect(question).toHaveCount(0);
  await expect(host.getByText('Готовы: 1 из 1')).toBeVisible();
  // The ready guest is marked in the host's list of the round.
  const guestRow = host.getByRole('row').filter({ hasText: 'Дима' });
  await expect(guestRow.getByText('✓ готов')).toBeVisible();
  await expect(host.getByRole('row').filter({ hasText: 'Оля' }).getByText('✓ готов')).toHaveCount(
    0,
  );
  await host.getByRole('button', { name: 'Дальше' }).click();
  await expect(host.getByRole('dialog')).toHaveCount(0);
  await expect(host.locator('header').getByText('раунд 2 из 2')).toBeVisible({ timeout: 12_000 });
}

async function returnWhileGuestReads(host: Page, guest: Page): Promise<void> {
  const back = { name: 'В лобби', exact: true };
  await host.getByRole('button', back).click();
  const guestFigure = host.getByRole('article', { name: 'Дима' }).locator('.figure');
  await expect(guestFigure).toHaveCSS('opacity', '0.5');
  await expect(guest.locator('.rounds-matrix')).toBeVisible();

  const start = host.getByRole('button', { name: 'Начать', exact: true });
  await start.click();
  const question = host.getByRole('dialog', { name: 'Не все готовы' });
  await expect(question).toContainText('Дима ещё смотрит итоги партии.');
  await expect(question.getByRole('button', { name: 'Начать', exact: true })).toBeDisabled();
  await expect(question.getByRole('button', { name: 'Отмена' })).toBeFocused();
  await host.keyboard.press('Enter');
  await expect(question).toHaveCount(0);
  await expect(guest.locator('.rounds-matrix')).toBeVisible();

  await start.click();
  await expect(question).toBeVisible();
  await guest.getByRole('button', back).click();
  await expect(guest.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
  await expect(guestFigure).toHaveCSS('opacity', '1');
  await readyInLobby(host, guest);
  await expect(question).toHaveCount(0);
}

test('the host is asked before starting without a guest who is still reading', async ({
  browser,
}) => {
  if (!server) throw new Error('E2E server was not initialized');
  const hostCtx = await ruContext(browser, { viewport: { width: 1280, height: 720 } });
  const guestCtx = await ruContext(browser, { viewport: { width: 1024, height: 640 } });
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    await hideMatchStandings(host, guest);
    await readyInLobby(host, guest);
    await host.getByRole('button', { name: 'Начать' }).click();
    await guess(host);
    await guess(guest);
    await expect(host.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
    await expect(guest.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
    for (const viewer of [host, guest]) {
      await expect(viewer.getByRole('columnheader', { name: 'За раунд' })).toBeVisible();
      await expect(viewer.getByRole('tablist')).toHaveCount(0);
      await expect(viewer.getByRole('tab', { name: 'Рейтинг за игру' })).toHaveCount(0);
      await expect(viewer.getByTestId('match-standings-table')).toHaveCount(0);
    }

    const bot = host.getByRole('row').filter({ hasText: 'Клод' });
    await expect(bot.getByText(/за страну/).last()).toBeVisible();
    await expect(bot.locator('.num-col')).toHaveText('6 000');
    await capture(host, 'round-ai-bonus');
    await host.setViewportSize({ width: 920, height: 581 });
    const explanation = bot.getByRole('button', { name: 'почему?' });
    await explanation.scrollIntoViewIfNeeded();
    await expect(explanation).toBeInViewport();
    await host.setViewportSize({ width: 1280, height: 720 });
    await askBeforeNextRound(host, guest);

    // Round 2 is the last one: the ready click of round 1 is gone, the final screen starts over.
    await guess(host);
    await guess(guest);
    await expect(host.getByText('Готовы: 0 из 1')).toBeVisible({ timeout: 12_000 });
    await guest.getByRole('button', { name: 'Готов', exact: true }).click();
    await expect(host.getByText('Готовы: 1 из 1')).toBeVisible();
    await host.getByRole('button', { name: 'К итогам' }).click();
    await expect(host.getByRole('dialog')).toHaveCount(0);
    await expect(host.getByRole('button', { name: 'В лобби', exact: true })).toBeVisible({
      timeout: 10_000,
    });
    for (const viewer of [host, guest]) {
      await expect(viewer.locator('.podium-grid')).toBeVisible({ timeout: 12_000 });
      await expect(viewer.locator('.rounds-matrix')).toBeVisible();
      await expect(viewer.locator('.rounds-matrix thead')).toContainText('Итого');
    }

    for (const viewer of [host, guest]) {
      await expect(viewer.getByRole('button', { name: 'Готов', exact: true })).toHaveCount(0);
      await expect(viewer.getByText(/Готовы:/)).toHaveCount(0);
      await expect(viewer.getByRole('button', { name: 'В лобби', exact: true })).toBeEnabled();
    }
    const botRow = host.locator('.rounds-matrix tbody tr').filter({ hasText: 'Клод' });
    await expect(botRow.getByRole('cell').nth(1).locator('.bonus')).toBeVisible();
    await capture(host, 'final-ai-bonus');
    await returnWhileGuestReads(host, guest);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test('a ready guest is marked in the round list and the rating tab, and a guest who closes is not waited for', async ({
  browser,
}) => {
  const app = await startIsolatedFakeServer({ seedBot: true, rounds: 1 });
  const hostCtx = await ruContext(browser, { viewport: { width: 1280, height: 720 } });
  const guestCtx = await ruContext(browser, { viewport: { width: 1024, height: 640 } });
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await join(host, app.hostUrl, 'Оля');
    await join(guest, app.guestUrl, 'Дима');
    await readyInLobby(host, guest);
    await host.getByRole('button', { name: 'Начать' }).click();
    await guess(host);
    await guess(guest);
    await expect(host.getByText('Готовы: 0 из 1')).toBeVisible({ timeout: 12_000 });
    await guest.getByRole('button', { name: 'Готов', exact: true }).click();
    await expect(host.getByText('Готовы: 1 из 1')).toBeVisible();
    // The ready guest is marked in the host's list of the round and in the rating tab.
    const guestRow = host.getByRole('row').filter({ hasText: 'Дима' });
    await expect(guestRow.getByText('✓ готов')).toBeVisible();
    await expect(host.getByRole('row').filter({ hasText: 'Оля' }).getByText('✓ готов')).toHaveCount(
      0,
    );
    await host.setViewportSize({ width: 1000, height: 300 });
    const header = await host.locator('.round-header').boundingBox();
    const table = await host.locator('.table-pane').boundingBox();
    if (!header || !table) throw new Error('Missing round results');
    expect(table.y).toBeGreaterThanOrEqual(header.y + header.height);
    await host.getByRole('tab', { name: 'Рейтинг за игру' }).click();
    await host.setViewportSize({ width: 1280, height: 720 });
    const standingsRow = host
      .getByTestId('match-standings-table')
      .getByRole('row')
      .filter({ hasText: 'Дима' });
    await expect(standingsRow.getByText('✓ готов')).toBeVisible();

    // The guest closes the tab on the results screen. Nobody is left to wait for.
    await guestCtx.close();
    await expect(host.getByText(/Готовы:/)).toHaveCount(0);
    await host.getByRole('button', { name: 'К итогам' }).click();
    await expect(host.getByRole('dialog')).toHaveCount(0);
    await expect(host.getByRole('button', { name: 'В лобби', exact: true })).toBeVisible({
      timeout: 10_000,
    });
  } finally {
    await hostCtx.close();
    await guestCtx.close();
    await app.stop();
  }
});

// Value: protects=readers and unready guests get distinct warnings and roster-scoped consent;
// fails_when=the lobby drops host identity, conflates readers with guests, or retains stale consent;
// why_new=the existing dialog assertions did not cover a mixed roster; seam=none;
// no_claim=does not exercise a real screen reader or network timing.
// Protects the retained replay and a fresh confirmation after the named roster changes.
// fails_when=one guest leaving evicts another or confirmation stays checked for a new roster;
// why_new=the two-player flow only empties the list; seam=none; no_claim=no live-network guarantee.
test('a checked lobby prompt resets when one of two readers returns', async ({ browser }) => {
  const app = await startIsolatedFakeServer({ rounds: 1 });
  const host = await ruPage(browser);
  const first = await ruPage(browser);
  const other = await ruPage(browser);
  try {
    await join(host, app.hostUrl, 'Оля');
    await join(first, app.guestUrl, 'Дима');
    await join(other, app.guestUrl, 'Лена');
    await readyInLobby(host, first, other);
    const start = host.getByRole('button', { name: 'Начать', exact: true });
    await start.click();
    for (const page of [host, first, other]) await guess(page);
    for (const page of [first, other]) {
      await page.getByRole('button', { name: 'Готов', exact: true }).click({ timeout: 12_000 });
    }
    await expect(host.getByText('Готовы: 2 из 2')).toBeVisible();
    await host.getByRole('button', { name: 'К итогам' }).click();
    const back = { name: 'В лобби', exact: true };
    await host.getByRole('button', back).click();
    await start.click();
    const warning = host.getByRole('dialog', { name: 'Не все готовы' });
    await expect(warning).toContainText('Дима');
    await expect(warning).toContainText('Лена');
    const confirmed = warning.getByRole('checkbox', { name: 'Я уверен' });
    const proceed = warning.getByRole('button', { name: 'Начать', exact: true });
    await confirmed.check();
    await expect(proceed).toBeEnabled();

    await first.getByRole('button', back).click();
    await expect(first.getByText('Ждём хоста: Оля', { exact: true })).toBeVisible();
    await expect(warning).toContainText('Лена ещё смотрит итоги партии.');
    await expect(warning).toContainText('Дима ещё не нажал(а) «Готов».');
    await expect(confirmed).not.toBeChecked();
    await expect(proceed).toBeDisabled();
    await first.getByRole('button', { name: 'Я готов', exact: true }).click();
    await expect(warning).toContainText('Лена ещё смотрит итоги партии.');
    await expect(warning).not.toContainText('Дима');
    await expect(other.locator('.rounds-matrix')).toBeVisible();
    await expect(confirmed).not.toBeChecked();
    await expect(proceed).toBeDisabled();
  } finally {
    await Promise.all([host.close(), first.close(), other.close()]);
    await app.stop();
  }
});

// A grown round: 5,500 max instead of 5,000. The four standings totals are deliberately different.
test('mixed results keep round percentages, country verdicts and only the two aggregates', async ({
  page,
}) => {
  if (!server) throw new Error('E2E server was not initialized');
  const ready = await openRoundRoster(page, server.hostUrl, 4, 'mixed');
  const summary = page.getByRole('region', { name: 'Сводка за раунд' });
  await expect(summary.getByText('Все вместе')).toBeVisible();
  const table = page.getByRole('table');
  await expect(table.getByRole('row').filter({ hasText: 'Оля' })).toHaveClass(/leader/);
  const entries = [
    ['Оля', '0 м', '5 500', '100%', /достигнут лимит/],
    ['Клод', '123 км', '4 400', '80%', /Бонус за страну включён/],
    ['Мира', '246 км', '3 344', '60,8%', null],
    ['Ника', '369 км', '1', '<0,1%', /бонус не добавил очков/],
  ] as const;
  for (const [index, [name, distance, points, percentage, reason]] of entries.entries()) {
    const row = table
      .getByRole('row')
      .filter({ has: page.getByRole('button', { name, exact: true }) });
    await expect(row.getByRole('cell').first()).toHaveText(String(index + 1));
    await expect(row.getByText(distance, { exact: true })).toBeVisible();
    await expect(row.getByText(percentage, { exact: true })).toBeVisible();
    const score = row.locator('.num-col');
    await expect(score).toHaveText(points);
    if (reason) {
      const bonus = row.getByTitle(reason);
      await expect(bonus).toContainText(index === 1 ? '+800' : '+0');
      const amount = await score.boundingBox();
      const flag = await bonus.boundingBox();
      if (!amount || !flag) throw new Error('Missing points or country bonus');
      expect(flag.y).toBeGreaterThanOrEqual(amount.y + amount.height);
      expect(flag.x).toBeLessThan(amount.x + amount.width);
      expect(flag.x + flag.width).toBeGreaterThan(amount.x);
    } else await expect(row.getByText(/за страну/)).toHaveCount(0);
    await expect(summary).not.toContainText(name);
  }
  const teams = summary.getByRole('region', { name: 'Счёт люди против ИИ' });
  await expect(teams.getByText('5 500', { exact: true })).toBeVisible();
  await expect(teams.getByText('2 582', { exact: true })).toBeVisible();
  const scales = await teams.locator('.track').evaluateAll((tracks) =>
    tracks.map((track) => {
      const fill = track.querySelector('i')?.getBoundingClientRect().width ?? 0;
      return Math.round((5500 * fill) / track.getBoundingClientRect().width);
    }),
  );
  expect(scales).toEqual([5500, 2582]);
  await expect(summary).toContainText('13 245 из 22 000');
  await expect(summary.getByText('60,2%', { exact: true })).toBeVisible();
  await ready();
  await expect(table.getByRole('row').filter({ hasText: 'Оля' })).toContainText('✓ готов');
});
