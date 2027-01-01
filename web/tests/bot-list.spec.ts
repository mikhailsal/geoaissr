import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import type { ClientMessage, ServerMessage } from '../../shared/protocol';
import { createDefaultSettings, type BotSlotConfig } from '../../shared/storage-schemas';
import { enroll, startRooms } from './account-rooms-helpers';
import { roomBots } from './full-room';
import { assertAxeClean, assertNoHorizontalOverflow, startIsolatedFakeServer } from './helpers';
import { closeLobbyDialog, expectLobbyPlayers, openLobbyDialog } from './lobby-navigation';
import { capture } from './results-screens';

const check = {
  passed: true,
  elapsedMs: 4000,
  checkedAt: '2026-01-01T00:00:00Z',
  model: 'claude-haiku-5-5',
  effort: 'low',
  imageSize: 400,
} as const;

const detective: BotSlotConfig = {
  id: 'north',
  name: 'Север',
  color: 'p-4',
  enabled: true,
  harness: 'claude',
  model: 'claude-sonnet-5-5',
  effort: 'medium',
  moveLimit: 4,
  imageSize: 400,
  budgetSec: 120,
  difficultyPreset: 'custom',
  personalityPreset: 'neutral',
  personalityText: '',
  playStyle: 'detective',
  eyes: { harness: 'claude', model: check.model },
  lastVisionCheck: check,
};

function button(scope: Page | Locator, name: string): Locator {
  return scope.getByRole('button', { name, exact: true });
}

async function enter(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await button(page, 'Войти').click();
  await button(page, 'Понятно').click();
}

async function openList(page: Page): Promise<Locator> {
  await button(page, 'Список ИИ').click();
  const list = page.getByRole('dialog', { name: 'Список ИИ', exact: true });
  await expect(button(list, 'Закрыть')).toBeFocused();
  return list;
}

async function expectFull(list: Locator): Promise<void> {
  const reason =
    'Сохранено максимум ИИ: 12. Чтобы добавить или скопировать ИИ, удалите одного из списка.';
  await expect(list.getByText(reason)).toBeVisible();
  const copies = list.getByRole('button', { name: /^Копировать: /u });
  await expect(copies).toHaveCount(12);
  for (const action of [button(list, 'Добавить ИИ'), ...(await copies.all())]) {
    await expect(action).toBeVisible();
    await expect(action).toBeDisabled();
    await expect(action).toHaveAccessibleDescription(reason);
  }
}

async function remove(list: Locator, label: string): Promise<void> {
  await button(list, `Удалить: ${label}`).click();
  await expect(button(list, 'Отмена')).toBeFocused();
  for (const name of ['Отмена', 'Удалить']) {
    await expect(button(list, name)).toHaveAccessibleDescription(`Удалить ИИ „${label}“?`);
  }
  await button(list, 'Удалить').click();
  await expect(button(list, `Участвует: ${label}`)).toHaveCount(0);
}

test('a copy starts off without vision history, saves without a playing seat and stays independently editable', async ({
  page,
}) => {
  const room = await startIsolatedFakeServer({ bots: [detective], roundDurationSec: 120 });
  try {
    await enter(page, room.hostUrl, 'Луна');
    await expect(button(page, 'Список ИИ')).toBeVisible();
    await expect(button(page, 'Добавить ИИ')).toHaveCount(0);
    await capture(page, 'bot-list-deck');
    const list = await openList(page);
    const rows = list.getByRole('listitem');
    const add = button(list, 'Добавить ИИ');
    const source = button(list, 'Участвует: Север');
    const copy = button(list, 'Участвует: Север 2');
    await expect(source).toHaveAttribute('aria-pressed', 'true');
    await button(list, 'Копировать: Север').click();
    await expect(copy).toBeFocused();
    await expect(copy).toHaveAttribute('aria-pressed', 'false');
    await expect(list.getByText('Копия создана. ИИ выключен.')).toBeVisible();
    await expect(rows).toHaveCount(2);
    for (const row of await rows.all()) {
      await expect(row).toContainText(detective.model);
      await expect(row).toContainText('Детектив');
      await expect(row).toContainText(check.model);
    }
    await expect(rows.first()).toContainText('Зрение: проверено за 4 с');
    await expect(rows.last()).toContainText('Зрение: не проверено');
    await copy.press('Space');
    await expect(copy).toHaveAttribute('aria-pressed', 'true');
    await expect(source).toHaveAttribute('aria-pressed', 'true');
    await copy.click();
    await expect(copy).toHaveAttribute('aria-pressed', 'false');
    await add.click();
    await expect(list).toContainText('Играют: 2 · Сохранено: 3 из 12');
    await expect(list).toContainText('Места в партии: 3 из 12');
    await expect(add).toBeEnabled();
    await expect(button(list, 'Копировать: Север')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(button(page, 'Список ИИ')).toBeFocused();
    await expect(button(page, 'Добавить ИИ')).toHaveCount(0);
    const stage = page.getByRole('region', { name: 'Сцена лобби' });
    await expect(stage.locator('article canvas[data-avatar-renderer]:visible')).toHaveCount(3);
    await expect(stage.locator('article .nameplate').filter({ hasText: 'Север 2' })).toHaveCount(0);
    await capture(page, 'bot-list-deck-three');
    await openList(page);
    await expect(copy).toHaveAttribute('aria-pressed', 'false');
    const settings = button(list, 'Настройки: Север 2');
    await settings.click();
    await expect(page.getByLabel('Имя бота')).toHaveValue('Север 2');
    await page.keyboard.press('Escape');
    await expect(settings).toBeFocused();
    await remove(list, 'Север 2');
    await expect(rows.last().getByRole('button', { name: /^Участвует: /u })).toBeFocused();
    await expect(add).toBeEnabled();
    await expect(button(list, 'Копировать: Север')).toBeEnabled();
    await expect(source).toHaveAttribute('aria-pressed', 'true');
    await expect(rows.first()).toContainText('Зрение: проверено за 4 с');
  } finally {
    await room.stop();
  }
});

test('only participating bots have stage slots, nametags and gesture choices', async ({ page }) => {
  const bots = roomBots().slice(0, 5);
  const room = await startIsolatedFakeServer({ bots });
  try {
    await enter(page, room.hostUrl, 'Луна');
    const stage = page.getByRole('region', { name: 'Сцена лобби' });
    const picker = stage.getByLabel('Жесты персонажа');
    const pager = stage.getByRole('navigation', { name: 'Страницы сцены' });
    const names = bots.map((bot) => bot.name);
    async function expectCast(active: string[]): Promise<void> {
      await expect(stage.locator('article')).toHaveCount(active.length + 1);
      await expect(stage.locator('article canvas[data-avatar-renderer]:visible')).toHaveCount(
        active.length + 1,
      );
      await expect(stage.locator('article .nameplate')).toHaveText([
        'Луна · Вы',
        ...active.map((name) => `${name} · ИИ`),
      ]);
      await expect(picker.getByRole('option')).toHaveText([
        'Мой персонаж',
        ...active.map((name) => `ИИ · ${name}`),
      ]);
      await expect(pager).toHaveCount(0);
    }
    await expectCast(names);
    await picker.selectOption({ label: 'ИИ · Север' });
    const list = await openList(page);
    const source = button(list, 'Участвует: Север');
    await button(list, 'Копировать: Север').click();
    await expect(button(list, 'Участвует: Север 2')).toHaveAttribute('aria-pressed', 'false');
    await expect(list).toContainText('Играют: 5 · Сохранено: 6 из 12');
    await closeLobbyDialog(list);
    await expectCast(names);
    await openList(page);
    await source.click();
    await expect(list).toContainText('Играют: 4 · Сохранено: 6 из 12');
    await closeLobbyDialog(list);
    await expectCast(names.slice(1));
    await expect(picker).toHaveValue('');
    await openList(page);
    await expect(source).toHaveAttribute('aria-pressed', 'false');
    await source.click();
    await expect(list).toContainText('Играют: 5 · Сохранено: 6 из 12');
    await closeLobbyDialog(list);
    await expectCast(names);
    await expect(picker).toHaveValue('');
    const copy = button(list, 'Участвует: Север 2');
    await openList(page);
    await source.click();
    await expect(source).toHaveAttribute('aria-pressed', 'false');
    await copy.click();
    await expect(copy).toHaveAttribute('aria-pressed', 'true');
    await closeLobbyDialog(list);
    await expectCast([...names.slice(1), 'Север 2']);
    await openList(page);
    await copy.click();
    await expect(copy).toHaveAttribute('aria-pressed', 'false');
    await closeLobbyDialog(list);
    await expectCast(names.slice(1));
  } finally {
    await room.stop();
  }
});

test('disabling the only bot on page two returns to a full first page that stays selected on re-enable', async ({
  page,
}) => {
  const bots = roomBots().slice(0, 7);
  const room = await startIsolatedFakeServer({ bots });
  try {
    await enter(page, room.hostUrl, 'Луна');
    const stage = page.getByRole('region', { name: 'Сцена лобби' });
    const pager = stage.getByRole('navigation', { name: 'Страницы сцены' });
    const plates = stage.locator('article .nameplate');
    const firstPage = ['Луна · Вы', ...bots.slice(0, 6).map(({ name }) => `${name} · ИИ`)];
    async function visitLastPage(): Promise<void> {
      await expect(pager).toContainText('1 / 2');
      await expect(plates).toHaveText(firstPage);
      await button(pager, 'Следующие участники').click();
      await expect(pager).toContainText('2 / 2');
      await expect(plates).toHaveText(['Луна · Вы', 'Поиск 6 · ИИ']);
    }
    await visitLastPage();
    const list = await openList(page);
    const toggle = button(list, 'Участвует: Поиск 6');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await closeLobbyDialog(list);
    await expect(pager).toHaveCount(0);
    await expect(stage.locator('article canvas[data-avatar-renderer]:visible')).toHaveCount(7);
    await expect(plates).toHaveText(firstPage);
    await openList(page);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await closeLobbyDialog(list);
    await visitLastPage();
  } finally {
    await room.stop();
  }
});

test('the empty list supports keyboard add, inline cancellation and removing the final bot', async ({
  page,
}) => {
  const room = await startIsolatedFakeServer({ bots: [] });
  try {
    await enter(page, room.hostUrl, 'Луна');
    const list = await openList(page);
    const empty = list.getByText('В списке пока нет ИИ.');
    await expect(empty).toBeVisible();
    await page.keyboard.press('Tab');
    const add = button(list, 'Добавить ИИ');
    await expect(add).toBeFocused();
    await page.keyboard.press('Enter');
    const row = list.getByRole('listitem');
    await expect(row.getByRole('button', { name: /^Участвует: /u })).toBeFocused();
    const destroy = row.getByRole('button', { name: /^Удалить: /u });
    await destroy.click();
    await expect(button(row, 'Отмена')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(destroy).toBeFocused();
    await destroy.press('Enter');
    await button(row, 'Удалить').click();
    await expect(empty).toBeVisible();
    await expect(add).toBeFocused();
    await closeLobbyDialog(list);
    await expect(button(page, 'Список ИИ')).toBeFocused();
  } finally {
    await room.stop();
  }
});

async function expectPhoneFit(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  const launcher = button(page, 'Список ИИ');
  await expect(launcher).toBeInViewport({ ratio: 1 });
  const list = await openList(page);
  await assertNoHorizontalOverflow(page);
  await expect
    .poll(() =>
      list.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          Array.from(el.children).every((child) => child.scrollWidth <= child.clientWidth),
      ),
    )
    .toBe(true);
  await capture(page, `bot-list-${width}x${height}`);
  const destroy = button(list, 'Удалить: Восток');
  await destroy.scrollIntoViewIfNeeded();
  await expect(destroy).toBeInViewport({ ratio: 1 });
  await destroy.click();
  const cancel = button(list, 'Отмена');
  await expect(cancel).toBeFocused();
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await cancel.click();
  await expect(destroy).toBeFocused();
  await closeLobbyDialog(list);
  await expect(launcher).toBeFocused();
  await expect(launcher).toBeInViewport({ ratio: 1 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
}

test('only the host can manage all saved bots across stage pages, including on phones', async ({
  browser,
  page,
}) => {
  const room = await startIsolatedFakeServer({
    roundDurationSec: 120,
    bots: [
      detective,
      { ...detective, id: 'second', color: 'p-5', lastVisionCheck: { ...check, imageSize: 256 } },
      {
        ...detective,
        id: 'east',
        name: 'Восток',
        color: 'p-6',
        lastVisionCheck: { ...check, passed: false },
      },
    ],
  });
  const guests = await Promise.all(
    ['Земля', 'Марс', 'Венера', 'Сатурн'].map(async (name) => ({
      name,
      guest: await ruPage(browser, { reducedMotion: 'reduce' }),
    })),
  );
  try {
    await enter(page, room.hostUrl, 'Луна');
    await Promise.all(
      guests.map(async ({ guest, name }) => {
        await enter(guest, room.guestUrl, name);
        await expectLobbyPlayers(guest, 5);
        await expect(button(guest, 'Список ИИ')).toHaveCount(0);
        await expect(button(guest, 'Добавить ИИ')).toHaveCount(0);
        await expect(
          guest.getByRole('button', { name: /^(Копировать|Участвует|Удалить): /u }),
        ).toHaveCount(0);
      }),
    );
    await expect(page.getByRole('navigation', { name: 'Страницы сцены' })).toContainText('1 / 2');
    await expect(page.getByRole('button', { name: /^Настройки ИИ: /u })).toHaveCount(2);
    const list = await openList(page);
    const rows = list.getByRole('listitem');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('Зрение: проверено за 4 с');
    await expect(rows.nth(1)).toContainText('Зрение: не проверено');
    await expect(rows.nth(2)).toContainText('Зрение: ошибка');
    await closeLobbyDialog(list);
    await expectPhoneFit(page, 320, 568);
    await expectPhoneFit(page, 568, 320);
    await openList(page);
    await remove(list, 'ИИ №2 · Север');
    await expect(button(list, 'Участвует: Восток')).toBeFocused();
    await expect(rows).toHaveCount(2);
    await expect(button(list, 'Участвует: Север')).toBeVisible();
    await expect(rows.first()).toContainText('Зрение: проверено за 4 с');
  } finally {
    await Promise.all(guests.map(({ guest }) => guest.close()));
    await room.stop();
  }
});

// Hold only the first copy and all vision requests. Retry against the isolated room.
async function interceptBotActions(page: Page) {
  const replies = new Map<string, () => void>();
  let interceptCopy = true;
  await page.routeWebSocket('**/*', (socket) => {
    const room = socket.connectToServer();
    function send(reply: ServerMessage): void {
      socket.send(JSON.stringify(reply));
    }
    socket.onMessage((message) => {
      if (typeof message === 'string') {
        const command = JSON.parse(message) as ClientMessage;
        if (command.type === 'copy_bot' && interceptCopy) {
          interceptCopy = false;
          replies.set('copy', () => {
            send({
              type: 'ack',
              seq: command.seq,
              serverNow: Date.now(),
              result: 'invalid',
              message: 'Копирование отклонено.',
            });
          });
          return;
        }
        if (command.type === 'check_bot_vision') {
          send({ type: 'ack', seq: command.seq, serverNow: Date.now(), result: 'ok' });
          replies.set(command.botId, () => {
            send({
              type: 'vision_check_result',
              botId: command.botId,
              serverNow: Date.now(),
              passed: true,
              elapsedMs: 4000,
              message: 'ОК',
            });
          });
          return;
        }
      }
      room.send(message);
    });
  });
  return async (key: string): Promise<void> => {
    await expect.poll(() => replies.has(key)).toBe(true);
    replies.get(key)?.();
    replies.delete(key);
  };
}

test('a pending copy locks mutations and a rejected copy leaves the original ready to retry', async ({
  page,
}) => {
  const room = await startIsolatedFakeServer({ bots: [detective], roundDurationSec: 120 });
  try {
    const reply = await interceptBotActions(page);
    await enter(page, room.hostUrl, 'Луна');
    const list = await openList(page);
    const copy = button(list, 'Копировать: Север');
    const source = button(list, 'Участвует: Север');
    await copy.click();
    for (const action of [
      copy,
      source,
      button(list, 'Добавить ИИ'),
      button(list, 'Удалить: Север'),
    ]) {
      await expect(action).toBeDisabled();
    }
    await reply('copy');
    const error = list.getByRole('alert');
    await expect(error).toHaveText('Копирование отклонено.');
    await expect(error).toBeVisible();
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(source).toHaveAttribute('aria-pressed', 'true');
    await expect(copy).toBeFocused();
    await copy.press('Enter');
    await expect(button(list, 'Участвует: Север 2')).toBeFocused();
    await expect(error).toHaveCount(0);
    await button(list, 'Настройки: Север 2').click();
    await expect(page.getByLabel('Имя бота')).toHaveValue('Север 2');
    await button(page, 'Удалить').click();
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(source).toBeFocused();
  } finally {
    await room.stop();
  }
});

test('concurrent vision checks stay visible until each bot receives its own result', async ({
  page,
}) => {
  const room = await startIsolatedFakeServer({
    roundDurationSec: 120,
    bots: [detective, { ...detective, id: 'east', name: 'Восток', color: 'p-5' }],
  });
  try {
    const reply = await interceptBotActions(page);
    await enter(page, room.hostUrl, 'Луна');
    const list = await openList(page);
    const running = 'Проверяем зрение…';
    for (const name of ['Север', 'Восток']) {
      const settings = button(list, `Настройки: ${name}`);
      await settings.click();
      await button(page, 'Проверить зрение').click();
      await expect(button(page, running)).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(settings).toBeFocused();
    }
    const rows = list.getByRole('listitem');
    await expect(rows).toHaveText([/Проверяем зрение…/u, /Проверяем зрение…/u]);
    await reply('east');
    await expect(rows.last()).toContainText('Зрение: проверено за 4 с');
    await expect(rows.first()).toContainText(running);
    await reply('north');
    await expect(rows.first()).toContainText('Зрение: проверено за 4 с');
    await expect(list.getByText(running)).toHaveCount(0);
  } finally {
    await room.stop();
  }
});

const seatsFull = 'Все 12 мест в партии заняты. Чтобы включить ИИ, выключите другого.';

test('a full match can save a disabled copy; only a full list blocks Add and Copy', async ({
  page,
}) => {
  const room = await startIsolatedFakeServer({ bots: roomBots() });
  try {
    await enter(page, room.hostUrl, 'Луна');
    const list = await openList(page);
    const add = button(list, 'Добавить ИИ');
    const copy = button(list, 'Копировать: Север');
    const saved = button(list, 'Участвует: Север 2');
    const settings = button(list, 'Настройки: Север 2');
    await expect(list).toContainText('Играют: 11 · Сохранено: 11 из 12');
    await expect(list).toContainText('Места в партии: 12 из 12');
    await expect(add).toBeEnabled();
    await copy.click();
    await expect(settings).toBeFocused();
    await expect(saved).toHaveAttribute('aria-pressed', 'false');
    await expect(saved).toBeDisabled();
    await expect(saved).toHaveAccessibleDescription(seatsFull);
    await expect(list).toContainText('Играют: 11 · Сохранено: 12 из 12');
    await expect(list).toContainText('Места в партии: 12 из 12');
    await expect(list.getByText(seatsFull)).toBeVisible();
    await expectFull(list);
    await add.evaluate((el) => {
      el.scrollIntoView({ block: 'start' });
    });
    await assertAxeClean(page, 'Full bot list');
    await capture(page, 'bot-list-full');
    await page.keyboard.press('Escape');
    const launcher = button(page, 'Список ИИ');
    await expect(launcher).toBeFocused();
    await expect(launcher).toContainText(/12\s*\/\s*12/u);
    await expect(button(page, 'Добавить ИИ')).toHaveCount(0);
    const stage = page.getByRole('region', { name: 'Сцена лобби' });
    await expect(stage.locator('article canvas[data-avatar-renderer]:visible')).toHaveCount(7);
    await expect(stage.getByRole('navigation', { name: 'Страницы сцены' })).toContainText('1 / 2');
    await expect(stage.getByLabel('Жесты персонажа').getByRole('option')).toHaveCount(12);
    await capture(page, 'bot-list-deck-full');
    await page.setViewportSize({ width: 375, height: 812 });
    await openList(page);
    await settings.scrollIntoViewIfNeeded();
    await expect(settings).toBeInViewport({ ratio: 1 });
    await assertNoHorizontalOverflow(page);
    await capture(page, 'bot-list-full-phone');
    await settings.click();
    await expect(page.getByLabel('Имя бота')).toHaveValue('Север 2');
    const editor = page.locator('.bot-editor');
    await expect(editor.getByText(seatsFull)).toBeVisible();
    await expect(editor.locator('.toggle-field button')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(settings).toBeFocused();
    await remove(list, 'Север 2');
    await expect(button(list, 'Участвует: Поиск 10')).toBeFocused();
    await expect(add).toBeEnabled();
    await expect(copy).toBeEnabled();
    await expect(list).toContainText('Играют: 11 · Сохранено: 11 из 12');
  } finally {
    await room.stop();
  }
});

test('list Add saves the last preset off and a joining human takes priority over the selection', async ({
  page,
  browser,
}) => {
  const room = await startIsolatedFakeServer({ bots: roomBots() });
  const guest = await ruPage(browser, { reducedMotion: 'reduce' });
  try {
    await enter(page, room.hostUrl, 'Луна');
    await expect(button(page, 'Добавить ИИ')).toHaveCount(0);
    const start = button(page, 'Начать');
    const pager = page.getByRole('navigation', { name: 'Страницы сцены' });
    await expect(start).toBeEnabled();
    await expect(pager).toContainText('1 / 2');
    const list = await openList(page);
    const add = button(list, 'Добавить ИИ');
    await expect(add).toHaveAccessibleDescription('Новый ИИ будет выключен.');
    await add.click();
    await expect(add).toBeDisabled();
    await expect(list.getByRole('button', { name: /^Настройки: /u }).last()).toBeFocused();
    await expect(list.getByText('ИИ добавлен и выключен.')).toHaveCount(1);
    const toggles = list.getByRole('button', { name: /^Участвует: /u });
    await expect(toggles).toHaveCount(12);
    await expect(toggles.last()).toHaveAttribute('aria-pressed', 'false');
    await expect(toggles.last()).toBeDisabled();
    await closeLobbyDialog(list);
    await expect(button(page, 'Список ИИ')).toBeFocused();
    await expect(button(page, 'Добавить ИИ')).toHaveCount(0);
    await expect(pager).toContainText('1 / 2');
    await expect(start).toBeEnabled();
    await enter(guest, room.guestUrl, 'Марс');
    await expectLobbyPlayers(page, 2);
    await expectLobbyPlayers(guest, 2);
    const shortage = 'Не хватает мест: 1. Выключите лишних ИИ в списке.';
    await expect(page.getByText(shortage, { exact: true })).toBeVisible();
    await expect(start).toBeDisabled();
    await capture(page, 'bot-list-overfull');
    await openList(page);
    await expect(list.getByText(shortage)).toBeVisible();
    await expect(list).toContainText('Играют: 11 · Сохранено: 12 из 12');
    await expect(toggles.last()).toBeDisabled();
    await toggles.first().click();
    await expect(toggles.first()).toHaveAttribute('aria-pressed', 'false');
    await expect(toggles.first()).toBeDisabled();
    await expect(list.getByText(seatsFull)).toBeVisible();
    await expect(list).toContainText('Играют: 10 · Сохранено: 12 из 12');
    await toggles.nth(1).click();
    await expect(toggles.last()).toBeEnabled();
    await expect(button(list, 'Добавить ИИ')).toBeDisabled();
    await expect(button(list, 'Копировать: Север')).toBeDisabled();
    await toggles.last().click();
    await expect(toggles.last()).toHaveAttribute('aria-pressed', 'true');
    await expect(list).toContainText('Места в партии: 12 из 12');
    await closeLobbyDialog(list);
    await expect(page.getByText(shortage, { exact: true })).toHaveCount(0);
    await expect(start).toBeEnabled();
  } finally {
    await guest.close();
    await room.stop();
  }
});

async function createRoomAndOpenList(page: Page): Promise<Locator> {
  await page.getByLabel('Название комнаты').fill('Атлас');
  await button(page, 'Создать комнату').click();
  return openList(page);
}

async function expectSavedBots(
  list: Locator,
  expected: Pick<BotSlotConfig, 'id' | 'name' | 'enabled'>[],
): Promise<void> {
  const rows = list.getByRole('listitem');
  await expect(rows).toHaveCount(expected.length);
  for (const [index, { id, name, enabled }] of expected.entries()) {
    const row = rows.nth(index);
    await expect(row).toHaveAttribute('data-bot-id', id);
    await expect(button(row, `Участвует: ${name}`)).toHaveAttribute(
      'aria-pressed',
      String(enabled),
    );
  }
}

async function lastBotId(rows: Locator): Promise<string> {
  const id = await rows.last().getAttribute('data-bot-id');
  if (!id) throw new Error('Missing saved bot ID');
  return id;
}

// Value: protects=add, edit, copy and remove in an authenticated host's full list;
// fails_when=room recreation changes IDs, names, order or participation;
// why_new=single-room tests never dispose the room; seam=fake services; no_claim=backup restore.
test('the host keeps the full saved AI list after closing and recreating a room', async ({
  page,
}) => {
  const bots = roomBots()
    .slice(0, 3)
    .map((bot, index) => ({
      ...bot,
      name: `Old${index + 1}`,
      enabled: index !== 1,
    }));
  const server = await startRooms(undefined, [], (dataDir) => {
    const config = path.join(dataDir, '..', 'config');
    mkdirSync(config, { recursive: true });
    writeFileSync(
      path.join(config, 'settings.json'),
      JSON.stringify({ ...createDefaultSettings(), bots }),
      { mode: 0o600 },
    );
  });
  try {
    await enroll(page, server.url, 'owner');
    const list = await createRoomAndOpenList(page);
    await expectSavedBots(list, bots);
    const rows = list.getByRole('listitem');
    await button(list, 'Добавить ИИ').click();
    await expect(rows).toHaveCount(4);
    const added = { id: await lastBotId(rows), name: 'New4', enabled: true };
    await rows
      .last()
      .getByRole('button', { name: /^Настройки: /u })
      .click();
    const name = page.getByLabel('Имя бота');
    await name.fill(added.name);
    await name.press('Enter');
    await page.keyboard.press('Escape');
    await expectSavedBots(list, [...bots, added]);
    await button(list, 'Копировать: New4').click();
    await expect(rows).toHaveCount(5);
    const copy = { id: await lastBotId(rows), name: 'New4 2', enabled: false };
    expect(new Set([...bots, added, copy].map((bot) => bot.id)).size).toBe(5);
    await remove(list, 'Old1');
    const saved = [...bots.slice(1), added, copy];
    await expectSavedBots(list, saved);
    await closeLobbyDialog(list);
    const menu = await openLobbyDialog(page, 'Комната');
    page.once('dialog', (prompt) => {
      void prompt.accept();
    });
    await button(menu, 'Закрыть комнату').click();
    await expect(page.getByText('Пока нет открытых комнат')).toBeVisible();
    await expectSavedBots(await createRoomAndOpenList(page), saved);
  } finally {
    await server.stop();
  }
});
