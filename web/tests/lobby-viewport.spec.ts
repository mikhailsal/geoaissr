import { closeLobbyDialog } from './lobby-navigation';
import { expect, type Locator, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { startIsolatedFakeServer } from './helpers';
import manifest from '../../package.json' with { type: 'json' };

async function checkSixAvatars(page: Page): Promise<void> {
  const articles = page.getByRole('article');
  await expect(articles).toHaveCount(6);
  await expect(page.locator('article canvas[data-avatar-renderer]')).toHaveCount(6, {
    timeout: 15_000,
  });
  const targets = await articles.evaluateAll((seats) =>
    seats.map((seat) => {
      const buttons = [...seat.querySelectorAll('button')];
      return buttons.every((button) => {
        const box = button.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return (
          box.width >= 44 &&
          box.height >= 44 &&
          box.left >= -0.5 &&
          box.right <= window.innerWidth + 0.5 &&
          box.top >= 0 &&
          box.bottom <= window.innerHeight &&
          button.contains(hit)
        );
      });
    }),
  );
  expect(targets).toEqual([true, true, true, true, true, true]);
  const centered = await articles.first().evaluate((seat) => {
    const box = seat.getBoundingClientRect();
    const lineup = seat.parentElement?.getBoundingClientRect();
    if (!lineup) throw new Error('Missing lineup');
    return Math.abs(box.left + box.width / 2 - (lineup.left + lineup.width / 2));
  });
  expect(centered).toBeLessThan(1);
}

async function expectCenteredGestures(group: Locator): Promise<void> {
  const offset = await group.evaluate((element) => {
    const { left, width } = element.getBoundingClientRect();
    return Math.abs(left + width / 2 - document.documentElement.clientWidth / 2);
  });
  expect(offset).toBeLessThan(1);
}

async function checkLobbyMetadata(stage: Locator): Promise<void> {
  const count = stage.getByText(/^Игроки \d+\/8 · ИИ \d+$/u);
  await expect(count).toBeInViewport({ ratio: 1 });
  expect(
    await count.evaluate((element) => {
      const text = document.createRange();
      text.selectNodeContents(element);
      const { left, bottom } = text.getBoundingClientRect();
      return left < 40 && window.innerHeight - bottom < 24;
    }),
  ).toBe(true);
  const release = stage.getByTitle('Версия игры');
  await expect(release).toHaveText(`v${manifest.version}`);
  await expect(release).toBeInViewport({ ratio: 1 });
  expect(
    await release.evaluate((element) => {
      const { left, top, bottom } = element.getBoundingClientRect();
      const wordmark = element.previousElementSibling?.getBoundingClientRect();
      if (!wordmark) throw new Error('Missing lobby wordmark');
      return (
        left > wordmark.right &&
        left - wordmark.right < 16 &&
        top < wordmark.bottom &&
        bottom > wordmark.top
      );
    }),
  ).toBe(true);
}

async function checkStage(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  const stage = page.getByRole('region', { name: 'Сцена лобби' });
  await expect
    .poll(() =>
      stage.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return {
          left: box.left,
          top: box.top,
          right: Math.round(box.right - document.documentElement.clientWidth),
          bottom: Math.round(box.bottom - window.innerHeight),
          scrollable: document.documentElement.scrollHeight > window.innerHeight,
        };
      }),
    )
    .toEqual({ left: 0, top: 0, right: 0, bottom: 0, scrollable: false });
  for (const name of [
    'Мой персонаж: Луна',
    'Настройки звука',
    'Настройки партии',
    'Статистика',
    'Список ИИ',
    'Начать',
  ]) {
    await expect(stage.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await expect(stage.getByRole('navigation', { name: 'Страницы сцены' })).toHaveCount(0);
  await expect(stage.getByRole('button', { name: 'Комната', exact: true })).toHaveCount(0);
  await checkSixAvatars(page);
  await checkLobbyMetadata(stage);
  const gestureStrip = stage.getByRole('group', { name: 'Жесты', exact: true });
  const gestures = gestureStrip.getByRole('button');
  // A phone shows one set of gestures and the button that swaps the sets.
  const paged = height <= 480 || width <= 480;
  await expect(gestures).toHaveCount(paged ? 10 : 18);
  for (const gesture of await gestures.all()) {
    await expect(gesture).toBeInViewport({ ratio: 1 });
  }
  // Swapping the sets is checked once, in the tightest layout.
  if (paged && height < 300) {
    await gestureStrip.getByRole('button', { name: 'Показать трюки', exact: true }).click();
    await expect(gestures).toHaveCount(10);
    for (const name of ['Поворот на 360°', 'Сальто', 'Вприсядку', 'Показать эмоции']) {
      await expect(gestureStrip.getByRole('button', { name, exact: true })).toBeInViewport({
        ratio: 1,
      });
    }
    await gestureStrip.getByRole('button', { name: 'Показать эмоции', exact: true }).click();
    await expect(gestures).toHaveCount(10);
  }
  await expect(stage.getByLabel('Жесты персонажа')).toBeInViewport({ ratio: 1 });
  if (height > 480) await expectCenteredGestures(gestureStrip);

  for (const name of ['Настройки звука', 'Настройки партии', 'Статистика']) {
    const open = stage.getByRole('button', { name, exact: true });
    await open.click();
    const dialog = page.getByRole('dialog', { name, exact: true });
    await expect(dialog).toBeInViewport({ ratio: 1 });
    // Keep pointer hover on quota metrics from taking the keyboard dismissal first.
    await page.mouse.move(0, 0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();
  }
}

test('the lobby stage fills the viewport and keeps room details reachable', async ({
  page,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ seedBot: true });
  const guests = await Promise.all(
    ['Марс', 'Вега'].map(async (name) => ({
      page: await ruPage(browser, { reducedMotion: 'reduce' }),
      name,
    })),
  );
  try {
    await page.goto(server.hostUrl);
    await page.getByLabel('Ваше имя').fill('Луна');
    await page.getByTestId('diagnostics-consent').check();
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    const notice = page.getByRole('button', { name: 'Понятно' });
    await expect(page.getByRole('article', { name: 'Луна' })).toBeVisible();
    await expect(page.getByText('Профиль создан. Вы уже в игре.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Сцена лобби' })).toBeInViewport({ ratio: 1 });
    if (await notice.isVisible()) await notice.click();
    const launcher = page.getByRole('button', { name: 'Список ИИ', exact: true });
    await expect(launcher).toBeVisible();
    await expect(page.getByRole('button', { name: 'Добавить ИИ' })).toHaveCount(0);
    await expectCenteredGestures(page.getByRole('group', { name: 'Жесты', exact: true }));
    for (const count of [2, 3]) {
      await launcher.click();
      const list = page.getByRole('dialog', { name: 'Список ИИ' });
      const add = list.getByRole('button', { name: 'Добавить ИИ', exact: true });
      await add.click();
      await expect(list.getByRole('listitem')).toHaveCount(count);
      await expect(add).toBeEnabled();
      await closeLobbyDialog(list);
      await expect(launcher).toBeFocused();
      await expect(page.getByRole('button', { name: /^Настройки ИИ: /u })).toHaveCount(count);
    }
    await Promise.all(
      guests.map(async (guest) => {
        await guest.page.goto(server.guestUrl);
        await guest.page.getByLabel('Ваше имя').fill(guest.name);
        await guest.page.getByTestId('diagnostics-consent').check();
        await guest.page.getByRole('button', { name: 'Войти', exact: true }).click();
        await expect(guest.page.getByRole('article', { name: guest.name })).toBeVisible();
      }),
    );
    for (const [width, height] of [
      [1440, 900],
      [820, 620],
      [390, 740],
      [320, 568],
      [568, 320],
      [653, 280],
    ] as const) {
      await test.step(`${width} × ${height}`, () => checkStage(page, width, height));
    }
  } finally {
    await Promise.all(guests.map((guest) => guest.page.close()));
    await server.stop();
  }
});
