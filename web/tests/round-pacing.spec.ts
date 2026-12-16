import { expect, test, type Page } from '@playwright/test';
import { formatNumberRu } from '../src/i18n/format';
import { submitAt } from './results-fixture';
import { startIsolatedFakeServer } from './helpers';
import { closeLobbyDialog, expectLobbyPlayers, openLobbyDialog } from './lobby-navigation';

async function join(page: Page, url: string, nick: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(nick);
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
    await settings.getByLabel('Пауза между раундами').selectOption('2');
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
      formatNumberRu(10_000),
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
    await expect(perRound.getByRole('cell')).toHaveText([formatNumberRu(5000), '0 м', '—']);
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
  const host = await browser.newPage();
  const guest = await browser.newPage();
  try {
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    await expectLobbyPlayers(host, 2);
    const start = host.getByRole('button', { name: 'Начать', exact: true });
    await start.click();
    const question = host.getByRole('dialog', { name: 'Не все готовы' });
    await expect(question).toContainText('Дима');
    await expect(question.getByRole('button', { name: 'Начать', exact: true })).toBeDisabled();
    await guest.getByRole('button', { name: 'Готов', exact: true }).click();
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
