import { expect, type Locator, type Page } from '@playwright/test';

export async function openLobbyDialog(page: Page, name: 'Настройки партии'): Promise<Locator> {
  await page.getByRole('button', { name, exact: true }).click();
  const dialog = page.getByRole('dialog', { name, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function closeLobbyDialog(dialog: Locator): Promise<void> {
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(dialog).toBeHidden();
}

export async function expectLobbyPlayers(page: Page, count: number): Promise<void> {
  const stage = page.getByRole('region', { name: 'Сцена лобби' });
  await expect(stage.getByText(new RegExp(`^Игроки ${count}/8 · ИИ `))).toBeVisible();
}

export async function openOwnProfile(page: Page): Promise<void> {
  const character = page.getByRole('button', { name: /^Мой персонаж: /u });
  const profile = { name: 'Профиль', exact: true };
  await character.or(page.getByRole('button', profile)).first().waitFor();
  if (await character.isVisible()) {
    await character.click();
    await page.getByRole('dialog').getByRole('button', profile).click();
  } else {
    await page.getByRole('button', profile).click();
  }
}

export async function openGestures(page: Page): Promise<void> {
  const trigger = page.getByRole('button', { name: 'Жесты', exact: true });
  const panel = page.getByRole('group', { name: 'Жесты персонажей', exact: true });
  if (!(await panel.isVisible())) await trigger.click();
  await expect(panel).toBeVisible();
}

export async function openBotWardrobe(page: Page, botName: string): Promise<void> {
  await page.getByRole('button', { name: `Настройки ИИ: ${botName}`, exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Гардероб', exact: true }).click();
}
