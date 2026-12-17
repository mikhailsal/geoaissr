import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { expect, test, type Page } from '@playwright/test';

// Run the Bun startup API in its own process; Playwright itself runs on Node.
const launcher = `
import { parseStartArgs } from './server/cli/preflight.ts';
import { startGeoServer } from './server/cli/start.ts';
const options = parseStartArgs(['--rooms', '--fake', '--no-tunnel', '--no-open']);
const server = await startGeoServer({...options, port: 0}, {skipClientBuild:true,installProcessHandlers:true});
console.log('ROOM_TEST_READY ' + server.hostUrl);
`;
async function startRooms() {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-rooms-e2e-'));
  const child = spawn('bun', ['-e', launcher], {
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      ...process.env,
      GEOAISSR_DATA_DIR: path.join(dir, 'data'),
      GEOAISSR_CONFIG_DIR: path.join(dir, 'config'),
    },
  });
  const closed = new Promise<void>((resolve) =>
    child.once('close', () => {
      resolve();
    }),
  );
  async function stop() {
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    await closed;
    clearTimeout(timer);
    rmSync(dir, { force: true, recursive: true });
  }
  const lines = createInterface({ input: child.stdout });
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Account fixture startup timed out'));
      }, 20000);
      lines.on('line', (line: string) => {
        if (line.startsWith('ROOM_TEST_READY ')) {
          clearTimeout(timer);
          resolve(line.slice('ROOM_TEST_READY '.length));
        }
      });
      child.once('error', reject);
      child.once('close', () => {
        clearTimeout(timer);
        reject(new Error('Account fixture stopped'));
      });
    });
    return { url, stop };
  } catch (e) {
    await stop();
    throw e;
  }
}
async function enroll(page: Page, url: string, login: string) {
  await page.goto(url);
  await page.getByLabel('Логин').fill(login);
  expect(new URL(page.url()).hash).toBe('');
  await page.getByLabel('Новый пароль').fill('test-only-password-2026');
  await page.getByLabel('Имя в игре').fill(login);
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
}
test('invited player returns to a reserved seat and sees the directory after closure', async ({
  page,
  browser,
}) => {
  const server = await startRooms();
  const guest = await browser.newPage();
  try {
    await enroll(page, server.url, 'owner');
    await page.getByRole('button', { name: 'Пригласить игрока' }).click();
    const invitation = await page.getByLabel('Одноразовая ссылка').inputValue();
    await enroll(guest, invitation, 'player');
    await expect(guest.getByRole('button', { name: 'Создать комнату' })).toHaveCount(0);
    await page.getByLabel('Название комнаты').fill('Атлас');
    await page.getByRole('button', { name: 'Создать комнату' }).click();
    const directory = page.getByRole('link', { name: 'К комнатам' });
    await expect(directory).toBeVisible();
    await expect(page.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    const address = page.url();
    await guest.goto(address);
    await guest.getByRole('link', { name: 'К комнатам' }).click();
    await guest.getByRole('link', { name: 'Вернуться в комнату' }).click();
    await guest.reload();
    await expect(guest.getByRole('button', { name: 'Покинуть комнату' })).toBeVisible();
    page.once('dialog', (d) => {
      void d.accept();
    });
    await page.getByRole('button', { name: 'Закрыть комнату' }).click();
    await guest.bringToFront();
    await expect(guest.getByText('Пока нет открытых комнат')).toBeVisible({ timeout: 10000 });
    await guest.getByRole('button', { name: 'Выйти из аккаунта' }).click();
    await expect(guest.getByRole('heading', { name: 'Вход в GeoAIssr' })).toBeVisible();
    await guest.goto(address);
    await guest.getByLabel('Логин').fill('player');
    await guest.getByLabel('Пароль', { exact: true }).fill('test-only-password-2026');
    await guest.getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(guest.getByText('Пока нет открытых комнат')).toBeVisible();
    await expect(guest.getByRole('alert')).toBeVisible();
  } finally {
    await guest.close();
    await server.stop();
  }
});

test('owner grants hosting and resets an invited account without sharing credentials', async ({
  page,
  browser,
}) => {
  const server = await startRooms();
  const guest = await browser.newPage();
  try {
    await enroll(page, server.url, 'owner');
    await page.getByRole('button', { name: 'Пригласить игрока' }).click();
    await enroll(guest, await page.getByLabel('Одноразовая ссылка').inputValue(), 'player');
    await page.getByText('Управление игроками', { exact: true }).click();
    const player = page.getByRole('article').filter({ hasText: 'player' });
    await player.getByRole('button', { name: 'Дать права хоста' }).click();
    await expect(player.getByRole('button', { name: 'Отозвать права хоста' })).toBeVisible();
    await guest.reload();
    await expect(guest.getByRole('button', { name: 'Создать комнату' })).toBeVisible();
    await guest.getByLabel('Название комнаты').fill('Восток');
    await guest.getByRole('button', { name: 'Создать комнату' }).click();
    await expect(guest.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    await page.getByLabel('Название комнаты').fill('Запад');
    await page.getByRole('button', { name: 'Создать комнату' }).click();
    await expect(page.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    page.once('dialog', (d) => {
      void d.accept();
    });
    await page.getByRole('button', { name: 'Закрыть комнату' }).click();
    await expect(page.getByRole('heading', { name: 'Восток' })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
    guest.once('dialog', (d) => {
      void d.accept();
    });
    await guest.getByRole('button', { name: 'Закрыть комнату' }).click();
    await expect(guest.getByText('Пока нет открытых комнат')).toBeVisible();
    await page.getByText('Управление игроками', { exact: true }).click();
    await player.getByRole('button', { name: 'Выдать ссылку сброса' }).click();
    const resetUrl = await page.getByLabel('Одноразовая ссылка').inputValue();
    await guest.goto(resetUrl);
    await guest.getByLabel('Новый пароль').fill('replacement-test-password');
    expect(new URL(guest.url()).hash).toBe('');
    await guest.getByRole('button', { name: 'Сохранить пароль' }).click();
    await guest.getByLabel('Логин').fill('player');
    await guest.getByLabel('Пароль', { exact: true }).fill('replacement-test-password');
    await guest.getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(guest.getByRole('button', { name: 'Создать комнату' })).toBeVisible();
  } finally {
    await guest.close();
    await server.stop();
  }
});
