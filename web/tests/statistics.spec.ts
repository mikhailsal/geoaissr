import { expect, test, type Page } from '@playwright/test';
import { assertAxeClean, assertNoHorizontalOverflow, startIsolatedFakeServer } from './helpers';

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Статистика', exact: true })).toBeVisible();
}

async function guess(page: Page): Promise<void> {
  const map = page.getByTestId('fake-guess-map').locator('canvas');
  await expect(map).toBeVisible({ timeout: 12_000 });
  await map.click({ position: { x: 100, y: 100 } });
  await page.getByRole('button', { name: 'Угадать' }).click();
}

async function openStatistics(page: Page) {
  await page.getByRole('button', { name: 'Статистика', exact: true }).click();
  return page.getByRole('dialog', { name: 'Статистика', exact: true });
}

async function finishMatch(host: Page, guest: Page): Promise<void> {
  await host.getByRole('button', { name: 'Начать', exact: true }).click();
  await guess(host);
  await guess(guest);
  await expect(host.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
  await guest.getByRole('button', { name: 'Готов', exact: true }).click();
  await expect(host.getByText(/Готовы: 1 из 1/)).toBeVisible();
  await host.getByRole('button', { name: 'К итогам', exact: true }).click();
  await expect(host.getByRole('button', { name: 'Ещё раз', exact: true })).toBeVisible();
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
    const empty = await openStatistics(host);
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
    await expect(statistics.getByTestId('fake-results-map')).toBeVisible();
    const replay = statistics.getByRole('region', { name: 'Разбор партии' });
    await replay.getByRole('button', { name: /Дима.*Игрок/ }).click();
    await expect(replay.getByText(/^[-\d]+\.\d{4}, [-\d]+\.\d{4}$/)).toBeVisible();
    await replay.getByRole('button', { name: /Клод.*ИИ/ }).click();
    await expect(replay.getByText(/^Я увидел/)).toBeVisible();
    await assertAxeClean(host, 'Statistics replay');
    await host.setViewportSize({ width: 320, height: 700 });
    await assertNoHorizontalOverflow(host);
    expect(await replay.evaluate((node) => node.getBoundingClientRect().right)).toBeLessThanOrEqual(
      320,
    );

    const response = await host.request.get(`${server.baseUrl}/api/statistics`);
    expect(response.status()).toBe(401);
  } finally {
    await guest.close();
    await server.stop();
  }
});
