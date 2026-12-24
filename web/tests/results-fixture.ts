import { expect, type Page } from '@playwright/test';
import type { StartedFakeApp } from './helpers';
import { readyInLobby, expectLobbyPlayers } from './lobby-navigation';

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

export async function reachResults(app: StartedFakeApp, host: Page, guest: Page): Promise<void> {
  await join(host, app.hostUrl, 'Оля');
  await join(guest, app.guestUrl, 'Дима');
  await expectLobbyPlayers(host, 2);
  await readyInLobby(host, guest);
  await host.getByRole('button', { name: 'Начать', exact: true }).click();
  for (const [page, x] of [
    [host, 65],
    [guest, 185],
  ] as const) {
    const canvas = page.getByTestId('fake-guess-map').locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 12_000 });
    await canvas.click({ position: { x, y: 80 } });
    await page.getByRole('button', { name: 'Угадать', exact: true }).click();
  }
  await expect(host.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
  await expect(guest.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
}

export async function showFinal(host: Page, guest: Page): Promise<void> {
  await guest.getByRole('button', { name: 'Готов', exact: true }).click();
  await expect(host.getByText('Готовы: 1 из 1', { exact: true })).toBeVisible();
  await host.getByRole('button', { name: 'К итогам', exact: true }).click();
}

export async function submitAt(
  page: Page,
  points: readonly { lat: number; lng: number }[],
  firstPin?: { lat: number; lng: number },
): Promise<void> {
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (socket) => {
      let first = true;
      const server = socket.connectToServer();
      socket.onMessage((message) => {
        const command = JSON.parse(message.toString()) as { type: string; roundNumber: number };
        const point =
          first && command.type === 'set_pin' && firstPin
            ? firstPin
            : points[command.roundNumber - 1];
        if (command.type === 'set_pin') first = false;
        server.send(
          (command.type === 'set_pin' || command.type === 'submit_guess') && point
            ? JSON.stringify({ ...command, ...point })
            : message,
        );
      });
    },
  );
}
