import { expect, test, type Locator, type Page } from '@playwright/test';
import { assertNoHorizontalOverflow, startIsolatedFakeServer } from './helpers';

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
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
  const guest = await browser.newPage();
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
  const guest = await browser.newPage();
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
