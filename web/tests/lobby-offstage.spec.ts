import { closeLobbyDialog } from './lobby-navigation';
import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { startIsolatedFakeServer } from './helpers';

async function enter(page: Page, invitation: string, name: string): Promise<void> {
  await page.goto(invitation);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

async function expectStageHits(page: Page, viewer: 'guest' | 'host'): Promise<void> {
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [653, 280],
  ] as const) {
    await page.setViewportSize({ width, height });
    const scene = page.getByRole('region', { name: 'Сцена лобби' });
    await expect(scene).toHaveCSS('min-height', `${height}px`);
    await expect(page.getByText('Загружаем персонажей', { exact: true })).toHaveCount(0);
    // The viewport unit updates before the resized header and seats have painted.
    // Wait for matching geometry across frames, never for a successful hit test.
    await scene.evaluate(async (stage) => {
      await document.fonts.ready;
      const layout = async () => {
        await new Promise<number>((resolve) => requestAnimationFrame(resolve));
        return JSON.stringify(
          Array.from(stage.querySelectorAll('button'), (button) => button.getBoundingClientRect()),
        );
      };
      let previous = await layout();
      let current = await layout();
      while (previous !== current) {
        previous = current;
        current = await layout();
      }
    });
    const cue = page.getByRole('button', { name: /^Показать на сцене:/u });
    await expect(cue).toBeInViewport({ ratio: 1 });
    if (width === 320) {
      const cueBox = await cue.boundingBox();
      const versionBox = await page.getByTitle('Версия игры').boundingBox();
      if (!cueBox || !versionBox) throw new Error('Missing cue or build version');
      expect(cueBox.y).toBeGreaterThanOrEqual(versionBox.y + versionBox.height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
    const actors = page.getByRole('article').getByRole('button');
    await expect(actors.and(page.locator('.figure button, button.nameplate'))).toHaveCount(14);
    const readiness = actors.and(page.locator('button.ready-prompt'));
    await expect(readiness).toHaveCount(viewer === 'guest' ? 1 : 0);
    if (viewer === 'guest') {
      await expect(readiness).toHaveText('Я готов!');
      await expect(readiness).toBeEnabled();
    }
    await expect(actors).toHaveCount(viewer === 'guest' ? 15 : 14);
    const blocked = await actors.evaluateAll((buttons) =>
      buttons.flatMap((button) => {
        const rect = button.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        const hit = document.elementFromPoint(x, y);
        if (button.contains(hit)) return [];
        const target = button.getAttribute('aria-label');
        const blocker =
          hit?.getAttribute('aria-label') ?? hit?.getAttribute('class') ?? hit?.tagName;
        return [{ target, x, y, blocker: blocker ?? 'outside viewport' }];
      }),
    );
    expect(blocked, `Covered actor controls at ${width}×${height}`).toEqual([]);
  }
}

test('an off-page actor leaves a gesture notice until the viewer chooses to see them', async ({
  browser,
}) => {
  const room = await startIsolatedFakeServer({ seedBot: true });
  const pages = await Promise.all(
    Array.from({ length: 4 }, () => ruPage(browser, { reducedMotion: 'reduce' })),
  );
  const [host, guest, mars, venus] = pages as [Page, Page, Page, Page];
  try {
    await enter(host, room.hostUrl, 'Луна');
    await Promise.all([
      enter(guest, room.guestUrl, 'Земля'),
      enter(mars, room.guestUrl, 'Марс'),
      enter(venus, room.guestUrl, 'Венера'),
    ]);
    await host.getByRole('button', { name: 'Список ИИ' }).click();
    const list = host.getByRole('dialog', { name: 'Список ИИ' });
    const add = list.getByRole('button', { name: 'Добавить ИИ' });
    await add.click();
    await add.click();
    await expect(list.getByRole('listitem')).toHaveCount(3);
    await add.click();
    await expect(list.getByRole('listitem')).toHaveCount(4);
    await closeLobbyDialog(list);
    await expect(host.getByRole('navigation', { name: 'Страницы сцены' })).toContainText('1 / 2');
    const picker = host.getByLabel('Жесты персонажа');
    await expect(picker.getByRole('option')).toHaveCount(5);
    const name = await picker.getByRole('option').last().innerText();
    const card = guest.getByRole('article', { name, exact: true });
    const pager = guest.getByRole('navigation', { name: 'Страницы сцены' });
    await expect(pager).toContainText('1 / 2');
    await expect(card).toHaveCount(0);
    await picker.selectOption({ label: name });
    await host.getByRole('button', { name: 'Помахать', exact: true }).click();
    const cue = (gesture: string) =>
      guest.getByRole('button', {
        name: 'Показать на сцене: ' + name + ' — ' + gesture,
        exact: true,
      });
    await expect(cue('Помахать')).toBeVisible();
    await host.getByRole('button', { name: 'Смеяться', exact: true }).click();
    await expect(cue('Смеяться')).toBeVisible();
    await expectStageHits(guest, 'guest');
    await expect(cue('Помахать')).toHaveCount(0);
    await expect(host.getByRole('article', { name, exact: true })).not.toHaveAttribute(
      'data-gesture',
      'laugh',
    );
    await expect(pager).toContainText('1 / 2');
    const reveal = cue('Смеяться');
    await reveal.focus();
    await guest.keyboard.press('Shift+Tab');
    await guest.keyboard.press('Tab');
    await expect(reveal).toBeFocused();
    const strip = guest.locator('[aria-live="polite"]').filter({ has: reveal });
    const focused = await strip.screenshot();
    const withoutRing = await strip.screenshot({
      style: ':focus-visible { outline-color: transparent !important; }',
    });
    expect(focused.equals(withoutRing), 'The gesture notice must show keyboard focus').toBe(false);
    await guest.keyboard.press('Enter');
    await expect(pager).toContainText('2 / 2');
    await expect(card).toBeVisible();
    await expect(card.getByRole('button', { name: 'Повернуть на 360°: ' + name })).toBeFocused();
    await expect(cue('Смеяться')).toHaveCount(0);
    await host.getByRole('button', { name: 'Предыдущие участники' }).click();
    await card.getByRole('button', { name: 'Повернуть на 360°: ' + name }).click();
    await expectStageHits(host, 'host');
    await pager.getByRole('button', { name: 'Предыдущие участники' }).click();
    await expect(cue('Смеяться')).toHaveCount(0);
  } finally {
    await Promise.all(pages.map((page) => page.close()));
    await room.stop();
  }
});
