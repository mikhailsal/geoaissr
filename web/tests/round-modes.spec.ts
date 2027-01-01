import { expect, type Locator, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { roundMapReady, startIsolatedFakeServer } from './helpers';
import { closeLobbyDialog, openLobbyDialog, readyInLobby } from './lobby-navigation';
import { reachResults, showFinal } from './results-fixture';
import { capture } from './results-screens';

async function join(page: Page, url: string, name: string) {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

async function shuffleAllModes(host: Page, guest: Page) {
  const settings = await openLobbyDialog(host, 'Настройки партии');
  const rules = await openLobbyDialog(guest, 'Настройки партии');
  const group = { name: 'Режим панорамы', exact: true };
  const edit = settings.getByRole('group', group);
  const mirror = rules.getByRole('group', group);
  for (const name of ['Без движения', 'NMPZ', 'Blink']) {
    await edit.getByRole('checkbox', { name, exact: true }).check();
    await expect(mirror.getByRole('checkbox', { name, exact: true })).toBeChecked();
  }
  for (const name of ['В случайном порядке', 'Без движения']) {
    await edit.getByRole('radio', { name, exact: true }).check();
    await expect(mirror.getByRole('radio', { name, exact: true })).toBeChecked();
  }
  const duration = 'Время просмотра панорамы (с)';
  await edit.getByLabel(duration).fill('3');
  await edit.getByLabel(duration).press('Tab');
  await expect(mirror.getByLabel(duration)).toHaveValue('3');
  await closeLobbyDialog(settings);
  await closeLobbyDialog(rules);
  await readyInLobby(host, guest);
  await host.getByRole('button', { name: 'Начать', exact: true }).click();
}

async function recordDraws(host: Page, guest: Page) {
  const labels: string[] = [];
  for (let i = 0; i < 4; i++) {
    labels.push(await host.locator('.loading-veil .mixed').innerText());
    await Promise.all(
      [host, guest].map(async (page) => {
        await roundMapReady(page);
        await page.getByTestId('fake-guess-map').locator('canvas').click();
        await page.getByRole('button', { name: 'Угадать', exact: true }).click();
      }),
    );
    await expect(guest.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
    if (i === 3) await showFinal(host, guest);
    else {
      await guest.getByRole('button', { name: 'Готов', exact: true }).click();
      await expect(host.getByText('Готовы: 1 из 1', { exact: true })).toBeVisible();
      await host.getByRole('button', { name: 'Дальше', exact: true }).click();
    }
  }
  expect([...labels].sort()).toEqual(
    ['С движением', 'Без движения', 'NMPZ', 'Blink · 3 с · без движения'].sort(),
  );
  return labels;
}

async function reopen(host: Page) {
  await host.getByRole('button', { name: 'В лобби', exact: true }).click();
  // The final screen still has its own Statistics button until the server returns us to the lobby.
  const lobby = host.getByRole('region', { name: 'Сцена лобби', exact: true });
  await lobby.getByRole('button', { name: 'Статистика', exact: true }).click();
  const stats = host.getByRole('dialog', { name: 'Статистика', exact: true });
  await stats.getByRole('button', { name: 'Прошлые игры' }).click();
  await stats.getByRole('button', { name: /Стандартная/ }).click();
  return stats;
}

async function compareReplay(scope: Locator, labels: string[]) {
  const matrix = scope.getByRole('region', { name: 'Очки по раундам' });
  const replay = scope.getByRole('region', { name: 'Разбор партии' });
  const buttons = replay.getByRole('group', { name: 'Раунд', exact: true }).getByRole('button');
  await expect(matrix.locator('th .camera')).toHaveText(labels);
  await expect(buttons).toHaveCount(labels.length);
  for (const [i, label] of labels.entries()) {
    const column = matrix.getByRole('columnheader', {
      name: `Раунд ${i + 1} · ${label}`,
      exact: true,
    });
    await expect(column.locator('.camera')).toBeVisible();
    const link = column.getByRole('button');
    const country = await link.getAttribute('title');
    if (!country) throw new Error('Missing round country');
    await buttons.nth(i).click();
    await expect(replay.locator('.countries strong:visible')).toContainText(country);
    await expect(replay.locator('.cameras span:visible')).toHaveText(label);
  }
  const blink = labels.findIndex((label) => label.startsWith('Blink'));
  await matrix.locator('thead button').nth(blink).click();
  await expect(buttons.nth(blink)).toHaveAttribute('aria-pressed', 'true');
  await expect(replay.locator('.cameras span:visible')).toHaveText('Blink · 3 с · без движения');
  return matrix;
}

test('mixed results and statistics identify the draw announced at each round start', async ({
  page: host,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 4, shortRoundIntro: true });
  const guest = await ruPage(browser);
  try {
    await join(host, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    await shuffleAllModes(host, guest);
    const labels = await recordDraws(host, guest);
    const matrix = await compareReplay(host.locator('body'), labels);
    await host.setViewportSize({ width: 1440, height: 1000 });
    await matrix.evaluate((node) => {
      node.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
    await expect(matrix.locator('thead')).toBeInViewport({ ratio: 1 });
    await expect(host.locator('.cameras span:visible')).toBeInViewport({ ratio: 1 });
    await capture(host, 'mixed-round-modes-desktop');
    await compareReplay(await reopen(host), labels);
  } finally {
    await guest.close();
    await server.stop();
  }
});

async function expectSingleMode(scope: Locator) {
  const matrix = scope.getByRole('region', { name: 'Очки по раундам' });
  const replay = scope.getByRole('region', { name: 'Разбор партии' });
  await expect(matrix.getByRole('columnheader', { name: 'Раунд 1', exact: true })).toBeVisible();
  await expect(replay.locator('.countries strong:visible')).toBeVisible();
  await expect(matrix.locator('thead')).not.toContainText('С движением');
  await expect(replay.locator('.answer-location')).not.toContainText('С движением');
}

test('single-mode results and statistics do not repeat the camera', async ({
  page: host,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  const guest = await ruPage(browser);
  try {
    await reachResults(server, host, guest);
    await showFinal(host, guest);
    await expectSingleMode(host.locator('body'));
    await expectSingleMode(await reopen(host));
  } finally {
    await guest.close();
    await server.stop();
  }
});
