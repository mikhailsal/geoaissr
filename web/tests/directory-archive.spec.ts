import { statisticsViewerHeader } from '../../shared/statistics';
import { capture } from './results-screens';
import { historicalWin } from '../../test/fixtures/returning-profile';
import { expect, test, type Page, type Locator } from '@playwright/test';
import { enroll, startRooms, submitLegacyClaim } from './account-rooms-helpers';

// /ship: Value: protects=opening and exiting statistics from an empty directory;
// fails_when=statistics require a seat or closing the archive loses the directory;
// why_new=in-room statistics do not exercise this entry; seam=none; no_claim=historical frame rendering.
test('directory statistics open and return without creating a room', async ({ page }) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'archive-owner');
    const version = await page.getByTitle('Версия игры').innerText();
    await page.getByTitle('Версия игры').click();
    await expect(page.getByTitle(/^Кадров в секунду/)).toHaveText(/[1-9]\d* к\/с/);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика' });
    await expect(dialog.getByText('geoaissr', { exact: true })).toBeVisible();
    await expect(dialog.getByTitle('Версия игры')).toHaveText(version);
    await expect(dialog.getByTitle(/^Кадров в секунду/)).toBeVisible();
    await dialog.getByTitle('Версия игры').click();
    await expect(page.getByTitle(/^Кадров в секунду/)).toHaveCount(0);
    await expect(dialog.getByText(/Сыграйте первую партию/)).toBeVisible();
    await dialog.getByRole('button', { name: 'К комнатам' }).first().click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Пока нет открытых комнат')).toBeVisible();
  } finally {
    await server.stop();
  }
});

// Value: the suggested name survives a successful creation but never replaces an edit on refresh.
test('the panorama offers a profile default, then the last room name on this device', async ({
  page,
}) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'explorer');
    const field = page.getByLabel('Название комнаты');
    await expect(field).toHaveValue('Комната · explorer');
    await expect(page.getByText('geoaissr', { exact: true })).toBeVisible();
    await expect(page.getByTitle('Версия игры')).toHaveText(/^v\d+\.\d+\.\d+$/);
    const art = page.locator('img.landscape');
    await expect
      .poll(() => art.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await field.fill('  Перевал  ');
    const refresh = page.waitForResponse((r) => r.url().endsWith('/api/rooms'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await refresh;
    await expect(field).toHaveValue('  Перевал  ');
    await page.getByRole('button', { name: 'Создать комнату' }).click();
    await expect(page.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    await page.goto(new URL('/', server.url).href);
    await expect(page.getByRole('heading', { name: 'Перевал' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Закрыть комнату' })).toBeInViewport({
      ratio: 1,
    });
    await capture(page, 'rooms-seated');
    await page.setViewportSize({ width: 360, height: 740 });
    await capture(page, 'rooms-seated-phone');
    await expect(page.getByRole('link', { name: 'Вернуться в комнату' })).toBeInViewport({
      ratio: 1,
    });
    await expect(page.getByRole('button', { name: /^Аккаунт ·/ })).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: 'Новая комната' }).click();
    await expect(field).toHaveValue('Перевал');
    await page.getByRole('button', { name: 'По умолчанию' }).click();
    await expect(field).toHaveValue('Комната · explorer');
    await page.getByRole('button', { name: 'Последнее' }).click();
    await expect(field).toHaveValue('Перевал');
    await field.fill('Дальняя дорога');
    page.once('dialog', (d) => {
      void d.dismiss();
    });
    await page
      .getByRole('dialog', { name: 'Новая комната' })
      .getByRole('button', { name: 'Закрыть комнату' })
      .click();
    await expect(page.getByRole('dialog', { name: 'Новая комната' })).toBeVisible();
    await expect(field).toHaveValue('Дальняя дорога');
    page.once('dialog', (d) => {
      void d.accept();
    });
    await page
      .getByRole('dialog', { name: 'Новая комната' })
      .getByRole('button', { name: 'Закрыть комнату' })
      .click();
    await expect(page.getByText('Пока нет открытых комнат')).toBeVisible();
    await expect(field).toHaveValue('Дальняя дорога');
    await page.reload();
    await expect(field).toHaveValue('Перевал');
    await expect(page.getByRole('button', { name: 'Создать комнату' })).toBeEnabled();
  } finally {
    await server.stop();
  }
});

const viewer = {
  // The claimed ID must survive HTTP header normalization on both reads and writes.
  profileId: ' игрок %20 ',
  profileToken: '0123456789abcdef0123456789abcdef',
  role: 'guest',
  color: 'p-3',
  nick: 'Север',
} as const;

function loss() {
  const record = historicalWin(viewer);
  const self = record.participants[0];
  const round = record.rounds[0];
  if (!self || !round) throw new Error('Missing player or round');
  self.rank = 2;
  self.name = viewer.nick;
  record.participants.push({
    ...self,
    profileId: 'other',
    id: 'other-seat',
    name: 'Ирина',
    color: 'p-4',
    totalScore: 500,
    rank: 1,
  });
  round.answers = record.participants.map((player) => ({
    id: player.id,
    lat: 55.1,
    lng: 37,
    distanceKm: 12,
    roundScore: player.totalScore,
  }));
  return record;
}

async function claimArchive(page: Page, url: string) {
  await page.setViewportSize({ width: 1536, height: 960 });
  await page.goto(new URL('/', url).href);
  await page.getByRole('button', { name: 'У меня есть код профиля' }).click();
  await page.getByLabel('Логин', { exact: true }).fill('archive-player');
  await page.getByLabel('Новый пароль', { exact: true }).fill('synthetic-archive-password');
  await page.getByLabel('Код профиля', { exact: true }).fill(viewer.profileToken);
  await submitLegacyClaim(page);
  await page.getByRole('button', { name: 'Статистика', exact: true }).click();
  return page.getByRole('dialog', { name: 'Статистика' });
}

async function expectLoss(dialog: Locator) {
  await dialog.getByRole('button', { name: 'Таблица побед' }).click();
  const table = dialog.getByRole('table', { name: 'Таблица побед' });
  await expect(table.getByRole('row', { name: /Север/ }).getByRole('cell')).toHaveText([
    '0',
    '1',
    '0%',
  ]);
}

async function openMenu(page: Page, dialog: Locator) {
  const trigger = dialog
    .getByRole('region', { name: 'Прошлые игры' })
    .getByRole('button', { name: /Действия с партией/ });
  const item = dialog.getByRole('menuitem', { name: 'Исключить из статистики' });
  await trigger.press('Enter');
  await expect(item).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.press('ArrowDown');
  await expect(item).toBeFocused();
  await capture(page, 'statistics-match-menu');
  await item.press('Enter');
}

// Value: protects=viewer-only exclusions and replay access with no included matches;
// fails_when=the last exclusion is unreachable or erases a loss; no_claim=live games.
test('excluding and restoring the only loss leaves standings and replay intact', async ({
  page,
}) => {
  const server = await startRooms(viewer, [loss()]);
  try {
    const dialog = await claimArchive(page, server.url);
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    await expectLoss(dialog);
    await button('Обзор').click();
    const players = dialog.getByRole('complementary', { name: 'Выбор игрока' });
    await players.getByRole('button', { name: /Ирина/ }).click();
    await expect(dialog.getByRole('region', { name: 'Сводка' })).toContainText(
      'Совместные партии: 1',
    );
    await button('Прошлые игры').click();
    await openMenu(page, dialog);
    const empty = dialog.getByText(/Нет партий по этому фильтру/);
    await expect(empty).toBeVisible();
    await button('Обзор').click();
    await expect(players.getByRole('button', { name: /Север/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectLoss(dialog);
    await button('Прошлые игры').click();
    await button('Все партии').click();
    await expect(button('Все партии')).toHaveAttribute('aria-pressed', 'true');
    await expect(empty).toBeVisible();
    await button('Исключённые').click();
    const list = dialog.getByRole('region', { name: 'Исключённые' });
    await expect(dialog.getByRole('region', { name: 'Результаты партий' })).toContainText('321');
    await capture(page, 'statistics-exclusions');
    await list.getByRole('button', { name: /Стандартная/ }).click();
    await expect(dialog.getByRole('region', { name: 'Разбор партии' })).toBeVisible();
    await list.getByRole('button', { name: /Действия с партией/ }).click();
    await dialog.getByRole('menuitem', { name: 'Вернуть в статистику' }).click();
    await expect(dialog.getByText('Исключённых партий пока нет.')).toBeVisible();
    await expect(dialog.getByRole('region', { name: 'Разбор партии' })).toHaveCount(0);
    await button('К прошлым играм').click();
    await expect(button('Все партии')).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByRole('region', { name: 'Результаты партий' })).toContainText('321');
    await expectLoss(dialog);
  } finally {
    await server.stop();
  }
});

// Value: protects=confirmed state across interrupted writes; fails_when=retry toggles or
// duplicates a committed change; seam=network interruption; no_claim=storage faults.
test('a failed save retries from the server and a lost refresh never repeats a committed save', async ({
  page,
}) => {
  const game = loss();
  game.plannedRounds = 10;
  const server = await startRooms(viewer, [game]);
  try {
    const dialog = await claimArchive(page, server.url);
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    await expect(dialog.getByText(/Нет партий по этому фильтру/)).toBeVisible();
    const requests: string[] = [];
    await page.route('**/api/statistics**', async (route) => {
      const method = route.request().method();
      requests.push(method);
      if (requests.length === 1 || requests.length === 4) await route.fulfill({ status: 503 });
      else await route.continue();
    });
    await button('Незавершённые').click();
    await expect(dialog.getByRole('alert')).toContainText('Не удалось подтвердить');
    await expect(button('Завершённые')).toHaveAttribute('aria-pressed', 'true');
    await button('Повторить').click();
    await expect.poll(() => requests.length).toBe(4);
    await expect(button('Повторить')).toBeVisible();
    await expect(button('Завершённые')).toHaveAttribute('aria-pressed', 'true');
    await button('Повторить').click();
    await expect(button('Незавершённые')).toHaveAttribute('aria-pressed', 'true');
    expect(requests).toEqual(['POST', 'GET', 'POST', 'GET', 'GET']);
    await page.unroute('**/api/statistics**');
    await button('Прошлые игры').click();
    await dialog
      .getByRole('region', { name: 'Результаты партий' })
      .getByRole('button', { name: /Действия с партией/ })
      .click();
    await dialog.getByRole('menuitem', { name: 'Исключить из статистики' }).click();
    await expect(dialog.getByText(/Нет партий по этому фильтру/)).toBeVisible();
    await button('Завершённые').click();
    await expect(button('Завершённые')).toHaveAttribute('aria-pressed', 'true');
    await button('Исключённые').click();
    const list = dialog.getByRole('region', { name: 'Исключённые' });
    await list.getByRole('button', { name: /Действия с партией/ }).click();
    await dialog.getByRole('menuitem', { name: 'Вернуть в статистику' }).click();
    await button('К прошлым играм').click();
    await expect(dialog.getByText(/Нет партий по этому фильтру/)).toBeVisible();
    await button('Незавершённые').click();
    await expect(dialog.getByRole('region', { name: 'Результаты партий' })).toContainText('321');
  } finally {
    await server.stop();
  }
});

// Value: a second click on the original control must reconcile just like the retry button.
test('reselecting a filter after losing its refresh reads before writing again', async ({
  page,
}) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'repeat-filter');
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика' });
    const all = dialog.getByRole('button', { name: 'Все партии', exact: true });
    await expect(all).toHaveAttribute('aria-pressed', 'false');
    const requests: string[] = [];
    await page.route('**/api/statistics**', async (route) => {
      requests.push(route.request().method());
      if (requests.length === 2) await route.fulfill({ status: 503 });
      else await route.continue();
    });
    await all.click();
    await expect(dialog.getByRole('alert')).toContainText('Не удалось подтвердить');
    await expect(all).toHaveAttribute('aria-pressed', 'false');
    await all.click();
    await expect(all).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    expect(requests).toEqual(['POST', 'GET', 'GET']);
  } finally {
    await server.stop();
  }
});

// Value: switching accounts in a second tab must not edit the new viewer through an old dialog.
for (const entry of ['directory', 'room']) {
  test(`stale ${entry} statistics reject a write and refresh the account`, async ({
    page,
    browser,
  }) => {
    const server = await startRooms();
    // Shared-cookie enrollment revokes the room socket (4009) and redirects before the click.
    // Prepare that replacement separately so we can switch cookies at the write boundary.
    const other = entry === 'room' ? await browser.newPage() : await page.context().newPage();
    try {
      await enroll(page, server.url, 'owner');
      await page.getByRole('button', { name: 'Пригласить игрока' }).click();
      const invite = await page.getByLabel('Одноразовая ссылка').inputValue();
      await page.keyboard.press('Escape');
      if (entry === 'room') {
        await page.getByRole('button', { name: 'Создать комнату' }).click();
        await expect(page.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
      }
      const overview = page.waitForResponse('**/api/statistics?*');
      await page.getByRole('button', { name: 'Статистика', exact: true }).click();
      const originalViewer = (await overview).request().headers()[statisticsViewerHeader];
      expect(originalViewer).toBeTruthy();
      const dialog = page.getByRole('dialog', { name: 'Статистика' });
      const all = dialog.getByRole('button', { name: 'Все партии', exact: true });
      await expect(all).toHaveAttribute('aria-pressed', 'false');
      // Hold the original identity until the stale tab tries its write, even on slow runners.
      let polling = false;
      await page.route('**/api/account/me', (route) =>
        polling ? route.continue() : route.fulfill({ status: 503, json: {} }),
      );
      await enroll(other, invite, 'guest');
      const write = page.waitForResponse('**/api/statistics/preferences');
      await page.route('**/api/statistics/preferences', async (route) => {
        if (entry === 'directory') {
          polling = true;
          return route.continue();
        }
        const cookies = await other.context().cookies(route.request().url());
        const cookie = cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
        const response = await route.fetch({
          headers: { ...(await route.request().allHeaders()), cookie },
        });
        await page.context().addCookies(cookies);
        polling = true;
        await route.fulfill({ response });
      });
      await all.click();
      const rejected = await write;
      expect(rejected.request().method()).toBe('POST');
      expect(rejected.request().headers()[statisticsViewerHeader]).toBe(originalViewer);
      expect(rejected.status()).toBe(412);
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Аккаунт · .*@guest$/ })).toBeVisible();
      await other.getByRole('button', { name: 'Статистика', exact: true }).click();
      await expect(other.getByRole('button', { name: 'Завершённые', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    } finally {
      await other.close();
      await server.stop();
    }
  });
}
