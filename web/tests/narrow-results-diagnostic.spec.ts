import { expect, test, type Page } from '@playwright/test';
import { roundMapReady, startIsolatedFakeServer, type StartedFakeApp } from './helpers';
import { expectLobbyPlayers, readyInLobby } from './lobby-navigation';
import { submitAt } from './results-fixture';
import { capture } from './results-screens';

const viewport = { width: 375, height: 812 };
const phone = { viewport, hasTouch: true, reducedMotion: 'reduce' } as const;
type Scenario = 'standings' | 'journal';

async function join(page: Page, url: string, name: string) {
  page.setDefaultTimeout(15_000);
  await page.goto(url);
  await page.getByRole('button', { name: 'Всё равно войти', exact: true }).tap();
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

async function guess(page: Page, x: number) {
  await roundMapReady(page);
  await page.getByRole('button', { name: 'Карта', exact: true }).click();
  const canvas = page.getByTestId('fake-guess-map').locator('canvas');
  await canvas.click({ position: { x, y: 80 } });
  await page.getByRole('button', { name: 'Угадать', exact: true }).click();
}

async function play(app: StartedFakeApp, host: Page, guest: Page) {
  // Match the original winner fixture while placing both pins through the narrow map.
  await submitAt(host, [{ lat: 55.7558, lng: 37.6173 }]);
  await join(host, app.hostUrl, 'Оля');
  await join(guest, app.guestUrl, 'Дима');
  await expectLobbyPlayers(host, 2);
  await readyInLobby(host, guest);
  await host.getByRole('button', { name: 'Начать', exact: true }).click();
  await Promise.all([guess(host, 65), guess(guest, 185)]);
  for (const page of [host, guest]) {
    await page.getByText(/Правильный ответ:/).waitFor();
  }
  await guest.getByRole('button', { name: 'Готов', exact: true }).click();
  await host.getByText('Готовы: 1 из 1', { exact: true }).waitFor();
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    });
  });
}

async function position(page: Page) {
  await settle(page);
  return page.evaluate(() => ({
    innerWidth,
    innerHeight,
    scrollY,
    maxScroll: document.documentElement.scrollHeight - innerHeight,
  }));
}

async function scrollHost(host: Page, scenario: Scenario) {
  if (scenario === 'journal') {
    await host.getByRole('button', { name: 'почему?' }).click();
    await host.getByRole('button', { name: 'Ход за ходом (3 шага)' }).click();
    await host.getByRole('heading', { name: 'Первый взгляд' }).waitFor();
  }
  const { maxScroll } = await position(host);
  const target = scenario === 'journal' ? 530 : maxScroll;
  await host.evaluate((top) => {
    window.scrollTo({ top, behavior: 'instant' });
  }, target);
  await settle(host);
}

async function snapshot(page: Page, name: string) {
  // The shared helper only writes artifacts for pull_request events.
  if (process.env.GITHUB_EVENT_NAME === 'pull_request') return capture(page, name);
  await settle(page);
  await page.screenshot({ path: `test-results/room-screens/${name}.png`, animations: 'disabled' });
}

async function finalMetrics(page: Page) {
  await page.getByRole('heading', { name: 'Итоги матча' }).waitFor();
  const winner = page.getByRole('heading', { name: 'Победил: Оля', exact: true });
  await winner.waitFor({ state: 'attached' });
  const after = await position(page);
  const bounds = await winner.evaluate((heading) => {
    const { top, bottom, left, right, width, height } = heading.getBoundingClientRect();
    const rendered = heading.checkVisibility() && width > 0 && height > 0;
    const fits = left >= 0 && right <= innerWidth;
    return {
      top,
      bottom,
      visible: rendered && bottom > 0 && top < innerHeight && right > 0 && left < innerWidth,
      fullyVisible: rendered && fits && top >= 0 && bottom <= innerHeight,
    };
  });
  return { ...after, winner: bounds };
}

async function diagnose(host: Page, guest: Page, scenario: Scenario) {
  const players = [host, guest];
  const initial = await Promise.all([position(host), position(guest)]);
  await scrollHost(host, scenario);
  await snapshot(host, `narrow-${scenario}-host-before`);
  const before = await Promise.all([position(host), position(guest)]);
  await host.getByRole('button', { name: 'К итогам', exact: true }).click();
  await Promise.all(
    players.map(async (page, index) => {
      const role = page === host ? 'host' : 'guest';
      const after = await finalMetrics(page);
      const metric = {
        case: scenario,
        role,
        initial: initial[index],
        before: before[index],
        after,
      };
      console.log('NARROW_METRIC ' + JSON.stringify(metric));
      await snapshot(page, `narrow-${scenario}-${role}-after`);
      expect(after.innerWidth).toBe(viewport.width);
      expect(after.innerHeight).toBe(viewport.height);
      expect(after.winner.bottom).toBeGreaterThan(after.winner.top);
    }),
  );
  const [scrolled, control] = before;
  expect(scrolled.scrollY).toBeGreaterThan(0);
  if (scenario === 'standings') expect(scrolled.scrollY).toBeCloseTo(scrolled.maxScroll, 0);
  expect(control.scrollY).toBe(initial[1].scrollY);
}

for (const scenario of ['standings', 'journal'] as const) {
  test(`narrow from first navigation: enter final from ${scenario}`, async ({ browser }) => {
    test.setTimeout(90_000);
    const app = await startIsolatedFakeServer({ rounds: 1, seedBot: true });
    const host = await browser.newPage(phone);
    const guest = await browser.newPage(phone);
    try {
      await play(app, host, guest);
      await diagnose(host, guest, scenario);
    } catch (error) {
      await Promise.allSettled(
        [host, guest].map((page) => {
          const role = page === host ? 'host' : 'guest';
          return page.screenshot({
            path: `test-results/room-screens/narrow-${scenario}-${role}-failure.png`,
            timeout: 5000,
          });
        }),
      );
      throw error;
    } finally {
      await Promise.all([host.close(), guest.close()]);
      await app.stop();
    }
  });
}
