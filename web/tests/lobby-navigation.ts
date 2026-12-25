import { expect, type Locator, type Page } from '@playwright/test';

export async function openLobbyDialog(
  page: Page,
  name: 'Настройки партии' | 'Комната',
): Promise<Locator> {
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
  // A round keeps «Профиль» behind its menu button.
  const roundMenu = page.locator('.host-menu-bar.collapsed .menu-trigger');
  await character.or(page.getByRole('button', profile)).or(roundMenu).first().waitFor();
  if (await character.isVisible()) {
    await character.click();
    await page.getByRole('dialog').getByRole('button', profile).click();
  } else {
    if (!(await page.getByRole('button', profile).isVisible())) await roundMenu.click();
    await page.getByRole('button', profile).click();
  }
}

export async function openBotWardrobe(page: Page, botName: string): Promise<void> {
  await page.getByRole('button', { name: `Настройки ИИ: ${botName}`, exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Гардероб', exact: true }).click();
}

async function confirmReady(name: string, host: Page, guests: Page[]): Promise<void> {
  for (const guest of guests) {
    await guest.getByRole('button', { name, exact: true }).click();
  }
  await expect(
    host.getByText(`Готовы: ${guests.length} из ${guests.length}`, { exact: true }),
  ).toBeVisible();
}

export async function readyInLobby(host: Page, ...guests: Page[]): Promise<void> {
  await confirmReady('Я готов', host, guests);
}

export async function readyAfterRound(host: Page, ...guests: Page[]): Promise<void> {
  await confirmReady('Готов', host, guests);
}
