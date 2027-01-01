import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { roomBots } from './full-room';
import { assertNoHorizontalOverflow, roundMapReady, startIsolatedFakeServer } from './helpers';
import { capture } from './results-screens';

const desktop = { width: 1280, height: 720 };
const phone = { width: 375, height: 812 };
const bots = roomBots({ includeReserve: true });
const host = 'Луна';
const participants = [host, ...bots.filter((bot) => bot.enabled).map((bot) => bot.name)].sort();

async function expectEveryone(names: Locator): Promise<void> {
  await expect(names).toHaveCount(12);
  const displayed = (await names.allTextContents()).map((name) => name.trim()).sort();
  expect(displayed).toEqual(participants);
}

async function expectDistinctColors(avatars: Locator): Promise<void> {
  await expect(avatars).toHaveCount(12);
  const colors = await avatars.evaluateAll((items) =>
    items.map((item) => getComputedStyle(item).backgroundColor),
  );
  expect(new Set(colors).size).toBe(12);
}

async function captureBoth(page: Page, label: string, target: Locator): Promise<void> {
  for (const [device, viewport] of [
    ['desktop', desktop],
    ['phone', phone],
  ] as const) {
    await page.setViewportSize(viewport);
    await target.scrollIntoViewIfNeeded();
    await expect(target).toBeInViewport();
    await assertNoHorizontalOverflow(page);
    await capture(page, `full-room-${label}-${device}`);
  }
  await page.setViewportSize(desktop);
}

async function enterFullLobby(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(host);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
  const stage = page.getByRole('region', { name: 'Сцена лобби' });
  await expect(stage).toContainText('Игроки 1/8 · ИИ 11');
  await expect(stage).toContainText('Места в партии: 12 из 12');
  const pager = stage.getByRole('navigation', { name: 'Страницы сцены' });
  const next = pager.getByRole('button', { name: 'Следующие участники' });
  const settings = stage.getByRole('button', { name: /^Настройки ИИ: /u });
  for (const current of [1, 2]) {
    await expect(pager).toContainText(`${current} / 2`);
    await expect(settings).toHaveCount(current === 2 ? 5 : 6);
    await expect(stage.getByRole('article')).toHaveCount(current === 2 ? 6 : 7);
    await expect(stage.getByRole('button', { name: 'Настройки ИИ: Поиск 11' })).toHaveCount(0);
    const start = (current - 1) * 6;
    await expect(stage.locator('article .nameplate')).toHaveText([
      `${host} · Вы`,
      ...bots.slice(start, Math.min(start + 6, 11)).map(({ name }) => `${name} · ИИ`),
    ]);
    if (current !== 2) await next.click();
  }
  await expect(next).toBeDisabled();
  await expect(settings.last()).toHaveAccessibleName('Настройки ИИ: Поиск 10');
  for (const name of [host, 'Поиск 10']) {
    const card = stage.getByRole('article', { name, exact: true });
    await expect(card.locator('[data-avatar-base] canvas[data-avatar-renderer]')).toBeVisible();
  }
  await captureBoth(page, 'lobby', settings.last());
  await page.getByRole('button', { name: 'Начать', exact: true }).click();
}

async function playFullRound(page: Page): Promise<void> {
  await roundMapReady(page);
  const list = page.getByRole('complementary', { name: 'Участники раунда' });
  await expectEveryone(list.locator('li .name'));
  const avatars = list.locator('li .avatar');
  await expectDistinctColors(avatars);
  await captureBoth(page, 'round', avatars.last());
  const map = page.getByTestId('fake-guess-map').locator('canvas');
  await map.click({ position: { x: 100, y: 80 } });
  await page.getByRole('button', { name: 'Угадать', exact: true }).click();
  await expect(page.getByText(/Правильный ответ:/u)).toBeVisible({ timeout: 12_000 });
  const names = page.locator('#round-results-panel .results-table .select-player');
  await expectEveryone(names);
  await captureBoth(page, 'results', names.last());
  await page.getByRole('tab', { name: 'Рейтинг за игру' }).click();
  await expectEveryone(page.getByTestId('match-standings-table').locator('.p-name'));
  await page.getByRole('button', { name: 'К итогам', exact: true }).click();
}

async function inspectReplay(page: Page, scope: Page | Locator, label: string): Promise<void> {
  const matrix = scope.locator('.rounds-matrix tbody tr');
  await expect(matrix).toHaveCount(12);
  await expectDistinctColors(matrix.locator('.avatar'));
  await captureBoth(page, label, matrix.last());
  const replay = scope.getByRole('region', { name: 'Разбор партии' });
  await expectEveryone(replay.locator('.answer .who strong'));
  const bot = replay.getByRole('button', { name: /^Поиск 10.*ИИ/u });
  await bot.click();
  const reader = page.getByRole('dialog', { name: 'Рассуждения ИИ' });
  await expect(page.locator('.replay .answer').filter({ hasText: 'Поиск 10' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(reader.getByRole('tab', { name: 'Поиск 10', selected: true })).toBeVisible();
  await expect(reader.getByText(/^I saw/u)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(reader).toHaveCount(0);
  await expect(bot).toBeFocused();
}

// Exercise the real protocol and persisted statistics with only the fake map and bot harness.
test('all twelve participants survive paging, round standings, final and archived replay', async ({
  page,
}) => {
  const room = await startIsolatedFakeServer({
    rounds: 1,
    roundDurationSec: 60,
    shortRoundIntro: true,
    bots,
  });
  try {
    await enterFullLobby(page, room.hostUrl);
    await playFullRound(page);
    await inspectReplay(page, page, 'final');
    await page.getByRole('button', { name: 'В лобби', exact: true }).click();
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const stats = page.getByRole('dialog', { name: 'Статистика', exact: true });
    await stats.getByRole('button', { name: 'Прошлые игры' }).click();
    await stats.getByRole('button', { name: /Стандартная.*с перемещением/u }).click();
    await inspectReplay(page, stats, 'statistics');
  } finally {
    await room.stop();
  }
});
