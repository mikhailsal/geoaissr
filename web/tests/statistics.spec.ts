import { expect, test, type Locator, type Page } from '@playwright/test';
import { assertAxeClean, assertNoHorizontalOverflow, startIsolatedFakeServer } from './helpers';
import { clickArchivedPin } from './statistics-map';

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  if (name === 'Дима') await page.getByRole('radio', { name: 'малиновый' }).click();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Статистика', exact: true })).toBeVisible();
}

async function guess(page: Page, x: number, y: number): Promise<void> {
  const map = page.getByTestId('fake-guess-map').locator('canvas');
  await expect(map).toBeVisible({ timeout: 12_000 });
  await map.click({ position: { x, y } });
  await page.getByRole('button', { name: 'Угадать' }).click();
}

async function openStatistics(page: Page) {
  await page.getByRole('button', { name: 'Статистика', exact: true }).click();
  return page.getByRole('dialog', { name: 'Статистика', exact: true });
}

async function finishMatch(host: Page, guest: Page): Promise<void> {
  await host.getByRole('button', { name: 'Начать', exact: true }).click();
  await guess(host, 100, 100);
  await guess(guest, 180, 125);
  await expect(host.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
  await guest.getByRole('button', { name: 'Готов', exact: true }).click();
  await expect(host.getByText(/Готовы: 1 из 1/)).toBeVisible();
  await host.getByRole('button', { name: 'К итогам', exact: true }).click();
  await expect(host.getByRole('button', { name: 'Ещё раз', exact: true })).toBeVisible();
}

async function inspectArchiveJournal(page: Page, replay: Locator): Promise<void> {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/frames/')) requests.push(request.url());
  });
  const journal = replay.getByRole('article', { name: 'Мысли Клод' });
  await journal.getByRole('button', { name: /^Ход за ходом/ }).click();
  await expect(journal.getByRole('heading', { name: 'Первый взгляд' })).toBeVisible();
  await expect(journal.getByText('Вывод:', { exact: true }).first()).toBeVisible();
  expect(requests).toHaveLength(0);

  const frame = journal.getByRole('button', { name: /^Кадр шага 0:/ }).first();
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
}

// Protects the path from a real completed round through disk reload to the shared replay.
test('lobby statistics reopen a played round with human guesses and the bot explanation', async ({
  page: host,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 1, seedBot: true });
  const guest = await browser.newPage();
  try {
    await join(host, server.hostUrl, 'Оля');
    await host.route('**/api/statistics?*', (route) => route.abort(), { times: 1 });
    const empty = await openStatistics(host);
    await expect(empty.getByText('Не удалось загрузить статистику.')).toBeVisible();
    await empty.getByRole('button', { name: 'Повторить' }).click();
    await expect(empty.getByText(/Сыграйте первую партию/)).toBeVisible();
    await host.keyboard.press('Escape');
    await expect(host.getByRole('button', { name: 'Статистика', exact: true })).toBeFocused();

    await join(guest, server.guestUrl, 'Дима');
    await finishMatch(host, guest);
    await server.restart();
    await host.goto(server.hostUrl);

    const statistics = await openStatistics(host);
    await expect(statistics.getByRole('heading', { name: 'По режимам' })).toBeVisible();
    await statistics.getByRole('button', { name: /Дима/ }).click();
    await expect(statistics.getByRole('heading', { name: 'Дима', exact: true })).toBeVisible();
    await statistics.getByRole('button', { name: 'Прошлые игры' }).click();
    await statistics.getByRole('button', { name: /Стандартная.*с перемещением/ }).click();
    const map = statistics.getByTestId('offline-results-map').locator('canvas');
    await expect(map).toBeVisible();
    const replay = statistics.getByRole('region', { name: 'Разбор партии' });
    const humanAnswer = replay.getByRole('button', { name: /Дима.*Игрок/ });
    await clickArchivedPin(map, 'p-2');
    await expect(humanAnswer).toHaveAttribute('aria-pressed', 'true');
    await expect(replay.getByText(/^[-\d]+\.\d{4}, [-\d]+\.\d{4}$/)).toBeVisible();
    const botAnswer = replay.getByRole('button', { name: /Клод.*ИИ/ });
    await botAnswer.click();
    await expect(botAnswer).toHaveAttribute('aria-pressed', 'true');
    await expect(replay.getByText(/^Я увидел/)).toBeVisible();
    await inspectArchiveJournal(host, replay);
    await assertAxeClean(host, 'Statistics replay');
    await host.setViewportSize({ width: 320, height: 700 });
    await assertNoHorizontalOverflow(host);
    expect(await replay.evaluate((node) => node.getBoundingClientRect().right)).toBeLessThanOrEqual(
      320,
    );
    await statistics
      .getByRole('combobox', { name: 'Чьи результаты' })
      .selectOption({ label: 'Клод · ИИ' });
    await expect(statistics.getByRole('heading', { name: 'Клод', exact: true })).toBeVisible();
    await statistics.getByRole('button', { name: 'Обзор', exact: true }).click();
    await expect(statistics.getByRole('heading', { name: 'По режимам' })).toBeVisible();

    const response = await host.request.get(`${server.baseUrl}/api/statistics`);
    expect(response.status()).toBe(401);
  } finally {
    await guest.close();
    await server.stop();
  }
});
