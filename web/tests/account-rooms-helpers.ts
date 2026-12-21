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
initInstallation(resolveAppPaths(), 'rehearsal');
const options = parseStartArgs(['--rooms', '--fake', '--no-tunnel', '--no-open']);
const server = await startGeoServer({...options, port: 0}, {skipClientBuild:true,installProcessHandlers:true,rehearsal:true});
console.log('ROOM_TEST_READY ' + server.hostUrl);
`;
export async function startRooms(legacyGuest?: StoredProfile, history: MatchRecord[] = []) {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-rooms-e2e-'));
  if (legacyGuest) {
    const data = path.join(dir, 'data');
    mkdirSync(data);
    writeFileSync(
      path.join(data, 'profiles.json'),
      JSON.stringify({ version: 1, profiles: [legacyGuest] }),
      { mode: 0o600 },
    );
  }
  if (history.length) {
    const data = path.join(dir, 'data');
    mkdirSync(data, { recursive: true });
    if (!legacyGuest) {
      writeFileSync(path.join(data, 'profiles.json'), JSON.stringify({ version: 1, profiles: [] }));
    }
    writeFileSync(
      path.join(data, 'matches.jsonl'),
      history.map((record) => JSON.stringify(record)).join('\n') + '\n',
      { mode: 0o600 },
    );
  }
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
export async function enroll(page: Page, url: string, login: string) {
  await page.goto(url);
  await page.getByLabel('Логин').fill(login);
  expect(new URL(page.url()).hash).toBe('');
  await page.getByLabel('Новый пароль').fill('test-only-password-2026');
  await page.getByLabel('Имя в игре').fill(login);
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await expect(page.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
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
