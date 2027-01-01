import { expect, type Locator, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { startIsolatedFakeServer } from './helpers';
import { openLobbyDialog } from './lobby-navigation';

async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
}

async function replyLanguage(page: Page): Promise<Locator> {
  const dialog = await openLobbyDialog(page, 'Настройки партии');
  await dialog.getByText('Дополнительные правила', { exact: true }).click();
  return dialog.getByRole('combobox', { name: 'Язык ответов ИИ', exact: true });
}

// Wait for the guest's server snapshot before reloading, not just the host's native selection.
test('only the host can change AI reply language and the choice survives reload', async ({
  page,
  browser,
}) => {
  const server = await startIsolatedFakeServer({ seedBot: true });
  const guest = await ruPage(browser);
  try {
    await join(page, server.hostUrl, 'Alice');
    await join(guest, server.guestUrl, 'Bob');
    const editor = await replyLanguage(page);
    const reader = await replyLanguage(guest);
    await expect(editor).toBeEnabled();
    await expect(editor).toHaveValue('en');
    await expect(reader).toBeDisabled();
    await expect(reader).toHaveValue('en');
    await editor.selectOption({ label: 'Español' });
    await expect(reader).toHaveValue('es');
    await expect(reader.locator('option:checked')).toHaveText('Español');

    await page.reload();
    const restored = await replyLanguage(page);
    await expect(restored).toBeEnabled();
    await expect(restored).toHaveValue('es');
    await expect(reader).toHaveValue('es');
    await expect(reader).toBeDisabled();
  } finally {
    await guest.close();
    await server.stop();
  }
});
