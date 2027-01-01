import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { expect, type Page } from '@playwright/test';

import type { StoredProfile, MatchRecord } from '../../shared/storage-schemas';

// Run the Bun startup API in its own process; Playwright itself runs on Node.
const launcher = `
import { parseStartArgs } from './server/cli/preflight.ts';
import { startGeoServer } from './server/cli/start.ts';
import { resolveAppPaths } from './server/paths.ts';
import { initInstallation } from './server/storage/installation.ts';
const port = Number(process.env.ROOM_TEST_PORT);
if (!port) initInstallation(resolveAppPaths(), 'rehearsal');
const options = parseStartArgs(['--rooms', '--fake', '--no-tunnel', '--no-open']);
const server = await startGeoServer({...options, port}, {skipClientBuild:true,installProcessHandlers:true,rehearsal:true});
console.log('ROOM_TEST_READY ' + server.hostUrl);
`;
export async function startRooms(
  legacyGuest?: StoredProfile,
  history: MatchRecord[] = [],
  seed?: (dataDir: string) => void,
) {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-rooms-e2e-'));
  const dataDir = path.join(dir, 'data');
  if (legacyGuest || history.length || seed) mkdirSync(dataDir, { recursive: true });
  if (legacyGuest) {
    writeFileSync(
      path.join(dataDir, 'profiles.json'),
      JSON.stringify({ version: 1, profiles: [legacyGuest] }),
      { mode: 0o600 },
    );
  }
  if (history.length) {
    if (!legacyGuest) {
      writeFileSync(
        path.join(dataDir, 'profiles.json'),
        JSON.stringify({ version: 1, profiles: [] }),
      );
    }
    writeFileSync(
      path.join(dataDir, 'matches.jsonl'),
      history.map((record) => JSON.stringify(record)).join('\n') + '\n',
      { mode: 0o600 },
    );
  }
  seed?.(dataDir);
  let server = await launchRooms(dir, 0);
  const { url } = server;
  return {
    url,
    dataDir,
    async restart() {
      await server.close();
      server = await launchRooms(dir, Number(new URL(url).port));
      expect(new URL(server.url).origin).toBe(new URL(url).origin);
    },
    async stop() {
      await server.close();
      rmSync(dir, { force: true, recursive: true });
    },
  };
}
async function launchRooms(dir: string, port: number) {
  const child = spawn('bun', ['-e', launcher], {
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      ...process.env,
      ROOM_TEST_PORT: String(port),
      GEOAISSR_DATA_DIR: path.join(dir, 'data'),
      GEOAISSR_CONFIG_DIR: path.join(dir, 'config'),
    },
  });
  const closed = new Promise<void>((resolve) =>
    child.once('close', () => {
      resolve();
    }),
  );
  async function close() {
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    await closed;
    clearTimeout(timer);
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
    return { url, close };
  } catch (e) {
    await close();
    rmSync(dir, { force: true, recursive: true });
    throw e;
  }
}

export const roomAccountPassword = 'test-only-password-2026';

export async function enroll(page: Page, url: string, login: string) {
  await page.goto(url);
  await page.getByLabel('Логин').fill(login);
  expect(new URL(page.url()).hash).toBe('');
  await page.getByLabel('Новый пароль').fill(roomAccountPassword);
  await page.getByLabel('Имя в игре').fill(login);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
}

export async function submitLegacyClaim(page: Page) {
  const create = page.getByRole('button', { name: 'Создать аккаунт' });
  await create.click();
  const consent = page.getByTestId('diagnostics-consent');
  await expect(consent).not.toBeChecked();
  await consent.check();
  await create.click();
}

// Record insertions, even if the panel is removed again before the next paint.
export function watchRoomBar() {
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches('.room-bar') || node.querySelector('.room-bar')) {
          sessionStorage.setItem('roomBarInserted', '1');
        }
      }
    }
  }).observe(document, { childList: true, subtree: true });
}

export async function expectNoRoomBar(page: Page) {
  expect(await page.evaluate(() => sessionStorage.getItem('roomBarInserted'))).toBeNull();
}
