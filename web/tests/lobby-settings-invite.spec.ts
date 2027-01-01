import { expect, type Locator, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import type { ClientMessage, ServerMessage } from '../../shared/protocol';
import { capture } from './results-screens';
import { assertNoHorizontalOverflow, startIsolatedFakeServer } from './helpers';

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

async function commit(field: Locator, draft: string): Promise<void> {
  await field.fill(draft);
  await field.press('Tab');
}

test('host numeric settings show the accepted value after invalid or empty edits', async ({
  page,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ seedBot: true, rounds: 2 });
  const guest = await ruPage(browser);
  try {
    await join(page, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    await expect(page.getByRole('button', { name: 'Повернуть на 360°: Оля' })).toHaveCSS(
      'cursor',
      'pointer',
    );
    for (const viewer of [page, guest]) {
      await viewer.getByRole('button', { name: 'Настройки партии', exact: true }).click();
      const advanced = viewer.getByText('Дополнительные правила', { exact: true });
      await expect(advanced).toHaveCSS('cursor', 'pointer');
      await advanced.click();
    }
    const push = page.getByRole('checkbox', { name: 'Пуш: сократить время после ответа' });
    await expect(push).toHaveCSS('cursor', 'pointer');
    await push.check();
    await expect(page.getByTestId('map-select')).toHaveCSS('cursor', 'pointer');
    await expect(guest.getByTestId('map-select')).not.toHaveCSS('cursor', 'pointer');
    await expect(page.getByRole('spinbutton', { name: 'Раунды' })).not.toHaveCSS(
      'cursor',
      'pointer',
    );
    await expect(guest.getByRole('spinbutton', { name: 'Раунды' })).toBeDisabled();
    for (const [label, bound, outside] of [
      ['Раунды', '20', '21'],
      ['Время раунда (с)', '60', '59'],
      ['Ожидание ИИ (с)', '0', '-1'],
      ['Оставить после пуша (с)', '1', '0'],
    ] as const) {
      const field = page.getByRole('spinbutton', { name: label });
      const guestField = guest.getByRole('spinbutton', { name: label });
      await commit(field, bound);
      await expect(guestField).toHaveValue(bound);
      await commit(field, outside);
      await expect(field).toHaveValue(bound);
      await commit(field, '');
      await expect(field).toHaveValue(bound);
      await expect(guestField).toHaveValue(bound);
    }
    const rounds = page.getByRole('spinbutton', { name: 'Раунды' });
    await rounds.fill('8');
    await page.keyboard.press('Escape');
    await expect(guest.getByRole('spinbutton', { name: 'Раунды' })).toHaveValue('8');
    await expect(page.getByRole('button', { name: 'Настройки партии' })).toContainText('8 раундов');
  } finally {
    await guest.close();
    await server.stop();
  }
});

test('the host can enable and tune the country bonus for the lobby', async ({ page, browser }) => {
  const server = await startIsolatedFakeServer();
  const guest = await ruPage(browser);
  try {
    await join(page, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    for (const viewer of [page, guest]) {
      await viewer.getByRole('button', { name: 'Настройки партии', exact: true }).click();
      await viewer.getByText('Дополнительные правила', { exact: true }).click();
    }
    const bonus = page.getByRole('checkbox', { name: 'Множитель за угаданную страну' });
    const guestBonus = guest.getByRole('checkbox', { name: 'Множитель за угаданную страну' });
    await expect(bonus).not.toBeChecked();
    await expect(guestBonus).toBeDisabled();
    await bonus.check();

    const multiplier = page.getByRole('spinbutton', { name: 'Множитель', exact: true });
    const cap = page.getByRole('spinbutton', { name: 'Потолок умножения (очки)' });
    const guestMultiplier = guest.getByRole('spinbutton', { name: 'Множитель', exact: true });
    const guestCap = guest.getByRole('spinbutton', { name: 'Потолок умножения (очки)' });
    await expect(multiplier).toHaveValue('1.3');
    await expect(cap).toHaveValue('4000');
    await expect(guestMultiplier).toBeDisabled();
    await expect(guestCap).toBeDisabled();
    await commit(multiplier, '1.45');
    await commit(cap, '3200');
    await expect(guestMultiplier).toHaveValue('1.45');
    await expect(guestCap).toHaveValue('3200');

    await bonus.uncheck();
    await expect(guestMultiplier).toBeHidden();
    await bonus.check();
    await expect(multiplier).toHaveValue('1.45');
    await expect(cap).toHaveValue('3200');
  } finally {
    await guest.close();
    await server.stop();
  }
});

// Value: protects=the host turns round growth on and tunes it, a start past the last round moves to
// the last round with a warning (typed, or after fewer rounds), and the guest sees the same values
// and the hint with the last round's maximum; fails_when=the setting does not reach the guest, the
// start round leaves 2..last silently, or the hint counts the wrong maximum; why_new=round growth is
// a new setting; seam=lobby → server → guest lobby; no_claim=the grown scores (round-growth.test.ts)
test('the host can enable and tune round growth for the lobby', async ({ page, browser }) => {
  const server = await startIsolatedFakeServer({ rounds: 2 });
  const guest = await ruPage(browser);
  try {
    await join(page, server.hostUrl, 'Оля');
    await join(guest, server.guestUrl, 'Дима');
    for (const viewer of [page, guest]) {
      await viewer.getByRole('button', { name: 'Настройки партии', exact: true }).click();
      await viewer.getByText('Дополнительные правила', { exact: true }).click();
    }
    const label = 'Рост очков к концу партии';
    await expect(guest.getByRole('checkbox', { name: label })).toBeDisabled();
    await page.getByRole('checkbox', { name: label }).check();
    const percent = page.getByRole('spinbutton', { name: 'Прирост за раунд (%)' });
    const start = page.getByRole('spinbutton', { name: 'Начиная с раунда' });
    const guestPercent = guest.getByRole('spinbutton', { name: 'Прирост за раунд (%)' });
    const hint = guest.getByTestId('round-growth-hint');
    await expect(percent).toHaveValue('5');
    await expect(start).toHaveValue('2');
    await expect(guestPercent).toBeDisabled();
    await commit(percent, '10');
    await expect(guestPercent).toHaveValue('10');
    await expect(hint).toContainText(/до 5\s500 очков/);
    const rounds = page.getByRole('spinbutton', { name: 'Раунды' });
    const clamped = (last: number) =>
      page.getByText(`Рост очков начнётся с раунда ${String(last)}: это последний раунд партии`, {
        exact: true,
      });
    // The start may leave before the new rounds reach this page; the server moves it, not the old max.
    await commit(rounds, '4');
    await commit(start, '7');
    await expect(start).toHaveValue('4');
    await expect(clamped(4)).toBeVisible();
    await commit(rounds, '3');
    await expect(guest.getByRole('spinbutton', { name: 'Начиная с раунда' })).toHaveValue('3');
    await expect(clamped(3)).toBeVisible();
    await commit(start, '1');
    await expect(start).toHaveValue('2');
    await expect(hint).toContainText(/до 6\s050 очков/);
  } finally {
    await guest.close();
    await server.stop();
  }
});

/** Round 1 of a replay has no growth tag; round 2 shows +10%. */
async function expectReplayGrowth(replay: Locator): Promise<void> {
  const tag = replay.getByTestId('round-growth-tag');
  await replay.getByRole('button', { name: /^Раунд 1/ }).click();
  await expect(tag).toHaveCount(0);
  await replay.getByRole('button', { name: /^Раунд 2/ }).click();
  await expect(tag).toHaveText('очки +10%');
}

// Value: protects=a growing round shows its bonus on the round chip, its results, the final replay
// and the history replay (with the rule in its subtitle), a round that does not grow shows none,
// and the statistics say their averages leave growth out while the match list marks the match;
// fails_when=the tag shows on round 1 or misses round 2, or the stored match loses its growth;
// why_new=round growth is a new setting; seam=lobby → server → round screens → match record →
// statistics; no_claim=the grown scores and the averages (round-growth.test.ts, statistics.test.ts)
test('a growing match shows the bonus of round 2 in play, in both replays and in statistics', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 2 });
  try {
    await join(page, server.hostUrl, 'Оля');
    await page.getByRole('button', { name: 'Настройки партии', exact: true }).click();
    await page.getByText('Дополнительные правила', { exact: true }).click();
    await page.getByRole('checkbox', { name: 'Рост очков к концу партии' }).check();
    await commit(page.getByRole('spinbutton', { name: 'Прирост за раунд (%)' }), '10');
    await page.getByRole('checkbox', { name: 'Множитель за угаданную страну' }).check();
    await commit(page.getByRole('spinbutton', { name: 'Множитель', exact: true }), '1.45');
    await commit(page.getByRole('spinbutton', { name: 'Потолок умножения (очки)' }), '6200');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Начать', exact: true }).click();
    const canvas = page.getByTestId('fake-guess-map').locator('canvas');
    const tag = page.getByTestId('round-growth-tag');
    for (const round of [1, 2]) {
      await expect(canvas).toBeVisible({ timeout: 12_000 });
      await expect(tag).toHaveCount(round - 1);
      await canvas.click({ position: { x: 65, y: 80 } });
      await page.getByRole('button', { name: 'Угадать', exact: true }).click();
      await expect(page.getByText(/Правильный ответ:/)).toBeVisible({ timeout: 12_000 });
      if (round === 1) await expect(tag).toHaveCount(0);
      else await expect(tag).toHaveText('очки +10%');
      const next = round === 1 ? 'Дальше' : 'К итогам';
      await page.getByRole('button', { name: next, exact: true }).click();
    }
    const matrix = page.getByRole('region', { name: 'Очки по раундам' });
    await expect(matrix.getByTestId('round-growth-tag')).toHaveText('очки +10%');
    const labels = matrix.getByRole('button', { name: /Открыть разбор/ });
    const tops = await labels.evaluateAll((buttons) =>
      buttons.map((b) => b.getBoundingClientRect().top),
    );
    expect(tops).toHaveLength(2);
    expect(tops[0]).toBe(tops[1]);
    await matrix.getByRole('button', { name: /Открыть разбор.*Р2/ }).click();
    const replayPanel = page.getByRole('region', { name: 'Разбор партии' });
    await expect(replayPanel.getByRole('button', { name: /^Раунд 2/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectReplayGrowth(page.getByRole('region', { name: 'Разбор партии' }));

    await page.getByRole('button', { name: 'В лобби', exact: true }).click();
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const statistics = page.getByRole('dialog', { name: 'Статистика', exact: true });
    await expect(statistics.getByRole('region', { name: 'Недавние партии' })).toContainText(
      'с ростом очков',
    );
    await expect(statistics.getByTestId('growth-excluded-note')).toContainText('без роста очков');
    await statistics.getByRole('button', { name: 'Прошлые игры' }).click();
    const game = statistics.getByRole('button', { name: /Стандартная.*с перемещением/ });
    await expect(game).toContainText('с ростом очков');
    await game.click();
    const replay = statistics.getByRole('region', { name: 'Разбор партии' });
    await expect(replay).toContainText('рост очков +10% за раунд с раунда 2');
    await expect(replay).toContainText(/за страну ×1,45, потолок умножения 6\s200/);
    await expectReplayGrowth(replay);
    await replay.evaluate((element) => {
      element.scrollIntoView({ block: 'start' });
    });
    await capture(page, 'archive-country-rule');
  } finally {
    await server.stop();
  }
});

for (const mode of ['denied', 'unavailable'] as const) {
  test(`clipboard ${mode}: shows the selected guest invitation for manual copying`, async ({
    page,
    context,
  }) => {
    const server = await startIsolatedFakeServer();
    try {
      if (mode === 'denied') await context.grantPermissions([], { origin: server.baseUrl });
      else
        await page.addInitScript(() =>
          Object.defineProperty(navigator, 'clipboard', { value: undefined }),
        );
      await join(page, server.hostUrl, 'Оля');
      if (mode === 'denied') {
        expect(
          await page.evaluate(
            async () =>
              (await navigator.permissions.query({ name: 'clipboard-write' as PermissionName }))
                .state,
          ),
        ).toBe('denied');
      }
      await page.setViewportSize({ width: 375, height: 667 });
      const trigger = page.getByRole('button', { name: 'Скопировать приглашение' });
      await trigger.focus();
      await trigger.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Приглашение в игру' });
      const url = dialog.getByRole('textbox', { name: 'Ссылка для гостей' });
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAccessibleDescription(/Скопируйте ссылку вручную/);
      await expect(url).toBeFocused();
      await expect(url).toHaveValue(server.guestUrl);
      expect(
        await url.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd]),
      ).toEqual([0, server.guestUrl.length]);
      await assertNoHorizontalOverflow(page);
      if (mode === 'denied') await page.keyboard.press('Escape');
      else await dialog.getByRole('button', { name: 'Закрыть' }).click();
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    } finally {
      await server.stop();
    }
  });
}

test('a rejected start explains the pending guest and allows an immediate retry', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer({});
  const reason = 'В комнату входит игрок. Дождитесь входа и отключите лишних ИИ.';
  let starts = 0;
  try {
    await page.routeWebSocket(
      (url) => url.pathname === '/ws',
      (socket) => {
        const upstream = socket.connectToServer();
        socket.onMessage((message) => {
          const frame = typeof message === 'string' ? (JSON.parse(message) as ClientMessage) : null;
          if (frame?.type !== 'start_match') {
            upstream.send(message);
            return;
          }
          // Hold the retry so the alert must disappear before any new state or success ACK.
          if (++starts !== 1) return;
          const ack: ServerMessage = {
            type: 'ack',
            seq: frame.seq,
            serverNow: Date.now(),
            result: 'invalid',
            message: reason,
          };
          socket.send(JSON.stringify(ack));
        });
      },
    );
    await join(page, server.hostUrl, 'Оля');
    const start = page.getByRole('button', { name: 'Начать', exact: true });
    await start.click();
    const alert = page.getByRole('alert').filter({ hasText: reason });
    await expect(alert).toBeVisible();
    await expect(start).toBeEnabled();
    await start.click();
    await expect.poll(() => starts).toBe(2);
    await expect(alert).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Готовим раунд…' })).toBeDisabled();
  } finally {
    await server.stop();
  }
});
