import { expect, test, type Page } from '@playwright/test';
import { roundMapReady, startIsolatedFakeServer } from './helpers';
import { closeLobbyDialog, openLobbyDialog, readyInLobby } from './lobby-navigation';

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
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
  const guest = await browser.newPage();
  try {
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
    await guest.reload();
    await expect(memory).toBeVisible();
    await expect(guest.locator('.pano-root')).toHaveCount(0);
    await expect(submit(guest)).toBeEnabled();
    await map(guest).click({ position: { x: 100, y: 75 } });
    await submit(guest).click();
    await expect(host.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12000 });
    await guest.getByRole('button', { name: 'Готов', exact: true }).click();
    await host.getByRole('button', { name: 'Дальше', exact: true }).click();
    await roundMapReady(guest);
    await expect(guest.getByRole('button', { name: 'Шаг вперёд' })).toBeVisible();
  } finally {
    await guest.close();
    await server.stop();
  }
});
