import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { roundMapReady, startIsolatedFakeServer } from './helpers';
import {
  closeLobbyDialog,
  expectLobbyPlayers,
  openLobbyDialog,
  readyInLobby,
} from './lobby-navigation';
import { showFinal } from './results-fixture';
import { watchViewReports } from './view-reports';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function join(page: Page, url: string, name: string) {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await button(page, 'Войти').click();
  await button(page, 'Понятно').click();
}

async function waitForOpening(
  page: Page,
  reports: ReturnType<typeof watchViewReports>,
  count: number,
) {
  await roundMapReady(page);
  await expect.poll(() => reports.length).toBe(count);
}

async function guess(page: Page) {
  await page
    .getByTestId('fake-guess-map')
    .locator('canvas')
    .click({ position: { x: 80, y: 80 } });
  await button(page, 'Угадать').click();
}

// Value: protects=manual readiness for the starting roster only;
// fails_when=a spectator can ready up or forces a host override; no_claim=real SDK charges.
test('late Déjà Vu viewers wait while the reconnected guest can play and ready up', async ({
  page: host,
  browser,
}) => {
  const app = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  const original = await ruPage(browser);
  const late = await ruPage(browser);
  try {
    const hostReports = watchViewReports(host);
    const originalReports = watchViewReports(original);
    const lateReports = watchViewReports(late);
    await join(host, app.hostUrl, 'Оля');
    await join(original, app.guestUrl, 'Дима');
    await expectLobbyPlayers(host, 2);
    await readyInLobby(host, original);
    await button(host, 'Начать').click();
    await waitForOpening(host, hostReports, 1);
    await waitForOpening(original, originalReports, 1);
    await Promise.all([guess(host), guess(original)]);
    await showFinal(host, original);
    await button(host, 'В лобби').click();
    await button(original, 'В лобби').click();
    await expectLobbyPlayers(host, 2);
    const settings = await openLobbyDialog(host, 'Настройки партии');
    await settings.getByTestId('map-select').selectOption('dejavu');
    await expect(settings.getByTestId('dejavu-count')).toHaveText('Общих панорам: 1');
    await closeLobbyDialog(settings);
    await readyInLobby(host, original);
    await button(host, 'Начать').click();
    await waitForOpening(host, hostReports, 2);
    await waitForOpening(original, originalReports, 2);
    await join(late, app.guestUrl, 'Лена');
    await expect(late.getByText('Вы зритель до конца партии', { exact: true })).toBeVisible();
    await expect(late.locator('[data-controls]')).toHaveCount(0);
    await original.reload();
    await waitForOpening(original, originalReports, 3);
    expect(originalReports[2]).toEqual(originalReports[0]);
    await Promise.all([guess(host), guess(original)]);
    await expect(late.getByText('Хост покажет итоги', { exact: true })).toBeVisible();
    await expect(button(late, 'Готов')).toHaveCount(0);
    await expect(host.getByText('Готовы: 0 из 1', { exact: true })).toBeVisible();
    await showFinal(host, original);
    await expect(button(host, 'В лобби')).toBeVisible();
    expect(lateReports).toHaveLength(0);
  } finally {
    await original.close();
    await late.close();
    await app.stop();
  }
});
