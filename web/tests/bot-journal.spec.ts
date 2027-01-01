import { expect, type Page } from '@playwright/test';
import { test } from './russian-ui';
import type { ServerMessage } from '../../shared/protocol';
import { assertAxeClean, assertNoHorizontalOverflow, startIsolatedFakeServer } from './helpers';
import { openJournalRound, openResults } from './bot-journal-fixture';
import { openRoundRoster } from './round-roster';

// protects=journal card order, collapsed-by-default steps, shift text labels, pin lines, preview focus restore and 320px layout; fails_when=the journal is expanded by default, a label disappears, Escape loses focus or the card overflows; no_claim=fake bot output, not real model compliance.
test('journal card shows the summary, expands steps and restores focus after preview', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer({ seedBot: true, rounds: 1 });
  try {
    await openResults(page, server.hostUrl);
    await page.getByRole('button', { name: 'почему?' }).first().click();
    const card = page.locator('.bot-card');
    await expect(card.getByRole('tablist')).toHaveCount(0);
    await expect(card.getByText('Рассказ бота', { exact: true })).toBeVisible();
    await expect(card.getByText(/^I saw/)).toBeVisible();
    const toggle = card.getByRole('button', { name: 'Ход за ходом (3 шага)' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(card.locator('.frame-btn')).toHaveCount(0);
    const text = await card.innerText();
    expect(text.indexOf('Рассказ бота')).toBeLessThan(text.indexOf('Ход за ходом'));

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(card.getByRole('heading', { name: 'Первый взгляд' })).toBeVisible();
    await expect(card.getByText('Вывод:').first()).toBeVisible();
    for (const label of ['Отпало', 'Менее вероятно', 'Более вероятно'])
      await expect(card.getByText(label, { exact: true })).toBeVisible();
    await expect(card.getByText('первая точка')).toBeVisible();
    await expect(card.getByText(/точка сдвинулась на/).first()).toBeVisible();

    const frame = card.getByRole('button', { name: /^Кадр шага 1:/ });
    await frame.click();
    const dialog = page.getByRole('dialog', { name: 'Снимок бота' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(frame).toBeFocused();
    await expect(card).toBeVisible();
    await assertAxeClean(page, 'BotJournal');

    await page.setViewportSize({ width: 320, height: 700 });
    await assertNoHorizontalOverflow(page);
    const box = await card.boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(320);
    await expect(page.getByRole('button', { name: 'свернуть' }).first()).toBeVisible();
  } finally {
    await server.stop();
  }
});

function readerFor(page: Page) {
  const reader = page.getByRole('dialog', { name: 'Рассуждения ИИ', exact: true });
  return {
    reader,
    close: reader.getByRole('button', { name: 'свернуть' }),
    tab: (name: string) => reader.getByRole('tab', { name, exact: true }),
    toggle: reader.getByRole('button', { name: /^Ход за ходом/ }),
    scroll: page.locator('.journal-scroll'),
    frame: reader.getByRole('button', { name: /^Кадр шага 1:/ }),
  };
}

function why(page: Page, name: string) {
  return page.getByRole('row').filter({ hasText: name }).getByRole('button', { name: 'почему?' });
}

// protects=public termination reason; fails_when=the reader requires host diagnostics; no_claim=server redaction.
test('journal shows a timeout even when no diagnostics are sent', async ({ page }) => {
  const server = await startIsolatedFakeServer({ seedBot: true, rounds: 1 });
  try {
    await page.routeWebSocket(
      (url) => url.pathname === '/ws',
      (socket) => {
        const upstream = socket.connectToServer();
        upstream.onMessage((message) => {
          const state = JSON.parse(message.toString()) as ServerMessage;
          const bot =
            state.type === 'state' && state.view.results?.entries.find((entry) => entry.isAi);
          if (!bot) {
            socket.send(message);
            return;
          }
          bot.terminationReason = 'истек бюджет времени';
          delete bot.diagnosticsTail;
          socket.send(JSON.stringify(state));
        });
      },
    );
    await openResults(page, server.hostUrl);
    await page.getByRole('button', { name: 'почему?' }).first().click();
    const { reader } = readerFor(page);
    await expect(reader.getByText('Статус: истек бюджет времени')).toBeVisible();
    await expect(reader.getByText('Диагностика')).toHaveCount(0);
  } finally {
    await server.stop();
  }
});

async function expectSelected(page: Page, name: string) {
  const { reader, tab } = readerFor(page);
  await expect(reader.getByRole('tab', { selected: true })).toHaveAccessibleName(name);
  await expect(tab(name)).toBeInViewport({ ratio: 1 });
  await expect(reader.getByRole('article', { name: `Мысли ${name}` })).toBeVisible();
}

async function expectFocusLoop(page: Page) {
  const { reader, close } = readerFor(page);
  const cost = reader.getByRole('button', { name: 'Расход токенов и оценка стоимости' });
  await page
    .locator('.why-btn')
    .first()
    .evaluate((button: HTMLElement) => {
      button.focus();
    });
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(cost).toBeFocused();
  await expect(cost).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(cost).toHaveAttribute('aria-expanded', 'false');
  await expect(cost).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
}

// protects=result order, missing pins and focus after switching; fails_when=a lobby seat leaks in, a bot is skipped or the opener changes; no_claim=synthetic snapshots.
test('round reader starts on the requested bot and wraps the entire result roster', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer({ seedBot: true, rounds: 1 });
  try {
    await openJournalRound(page, server.hostUrl);
    const origin = why(page, 'Клод');
    const { reader, close, tab } = readerFor(page);
    await origin.click();
    await expect(close).toBeFocused();
    await expect(reader).toContainText(/Раунд\s+1/i);
    await expect(reader).toContainText('Лаос');
    await expect(reader.getByRole('tab')).toHaveText(['Мира', 'Клод', 'Ника']);
    await expectSelected(page, 'Клод');
    const chips = reader.getByRole('tab').locator('.chip');
    await expect(chips).toHaveCount(3);
    for (const [index, color] of ['p-2', 'p-3', 'p-4'].entries()) {
      await expect(chips.nth(index)).toBeVisible();
      expect(await chips.nth(index).evaluate((el: HTMLElement) => el.style.backgroundColor)).toBe(
        `var(--${color})`,
      );
    }
    for (const detail of ['301 очко', '42 км', '3 хода', '15 с', '19.00000, 103.00000'])
      await expect(reader).toContainText(detail);
    await reader.getByRole('heading', { name: 'Рассуждения ИИ' }).click();
    await expect(reader).toBeVisible();
    await tab('Мира').click();
    await expectSelected(page, 'Мира');
    await page.keyboard.press('ArrowLeft');
    await expectSelected(page, 'Ника');
    await expect(tab('Ника')).toBeFocused();
    await expect(reader).toContainText('нет догадки');
    await page.keyboard.press('ArrowRight');
    await expectSelected(page, 'Мира');
    await expect(tab('Мира')).toBeFocused();
    await assertAxeClean(page, 'JournalReader tabs');
    await close.focus();
    await expectFocusLoop(page);
    await page.mouse.click(2, 2);
    await expect(reader).toHaveCount(0);
    await expect(origin).toBeFocused();
  } finally {
    await server.stop();
  }
});

// protects=reading state across switches and live costs; fails_when=one bot inherits another's steps, offset or preview, or reopening keeps stale state; no_claim=synthetic accounting timing.
test('each bot keeps its scroll and disclosure only for this opening', async ({ page }) => {
  const server = await startIsolatedFakeServer({ seedBot: true, rounds: 1 });
  try {
    const publishCost = await openJournalRound(page, server.hostUrl);
    const origin = why(page, 'Клод');
    const { reader, tab, toggle, scroll, frame, close } = readerFor(page);
    const offset = () => scroll.evaluate((el) => el.scrollTop);
    await origin.click();
    await toggle.click();
    await frame.click();
    const preview = page.getByRole('dialog', { name: 'Снимок бота' });
    const dismiss = preview.getByRole('button', { name: 'Закрыть снимок' });
    await expect(dismiss).toBeFocused();
    for (const key of ['Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      await expect(dismiss).toBeFocused();
    }
    const position = await offset();
    expect(position).toBeGreaterThan(0);
    await page.keyboard.press('ArrowRight');
    publishCost(0.123);
    await expect(page.locator('.bot-card .accounting')).toContainText('~$0.123');
    await expect(dismiss).toBeFocused();
    expect(await offset()).toBe(position);
    await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    await expect(frame).toBeFocused();
    await expectSelected(page, 'Клод');
    const saved = await offset();
    expect(saved).toBeGreaterThan(0);
    await tab('Мира').click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(offset).toBe(0);
    await scroll.evaluate((el) => {
      el.scrollTop = 137;
    });
    await expect.poll(offset).toBe(137);
    publishCost(0.321);
    await expect(reader.locator('.accounting')).toContainText('~$0.321');
    await expect(tab('Мира')).toBeFocused();
    expect(await offset()).toBe(137);
    await tab('Клод').click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(offset).toBe(saved);
    await tab('Мира').click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(offset).toBe(137);
    await page.keyboard.press('Escape');
    await expect(reader).toHaveCount(0);
    await expect(origin).toBeFocused();
    await origin.click();
    await expectSelected(page, 'Клод');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(offset).toBe(0);
    await close.click();
    await expect(origin).toBeFocused();
  } finally {
    await server.stop();
  }
});

// protects=active tab reveal at minimum width; fails_when=wrapping selects a clipped tab; no_claim=Chromium keyboard navigation.
test('the active tab stays visible through a full room at 320px', async ({ page }) => {
  const server = await startIsolatedFakeServer({ rounds: 2 });
  try {
    await page.setViewportSize({ width: 320, height: 700 });
    await openRoundRoster(page, server.hostUrl, 12, 'rounds');
    const { reader, tab } = readerFor(page);
    await why(page, 'Тим').click();
    await expect(reader.getByRole('tab')).toHaveCount(11);
    await expectSelected(page, 'Тим');
    await tab('Тим').press('ArrowRight');
    await expectSelected(page, 'Клод');
    await page.keyboard.press('ArrowLeft');
    await expectSelected(page, 'Тим');
    await assertNoHorizontalOverflow(page);
  } finally {
    await server.stop();
  }
});
