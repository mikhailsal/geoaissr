import {
  encodeStatisticsViewer,
  statisticsViewerHeader,
  type StatisticsOverview,
} from '../../shared/statistics';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { expect, type Page } from '@playwright/test';
import { historicalWin } from '../../test/fixtures/returning-profile';
import { enroll, submitLegacyClaim } from './account-rooms-helpers';

export const legacy = {
  profileId: 'recovery-legacy-player',
  profileToken: '123456789abcdef0123456789abcdef0',
  nick: 'Север',
  color: 'p-3',
  role: 'guest',
} as const;
export const oldPassword = 'synthetic-previous-password';
export const currentPassword = 'synthetic-current-password';

const launcher = `
import { parseStartArgs } from './server/cli/preflight.ts';
import { startGeoServer } from './server/cli/start.ts';
const options = parseStartArgs(['--rooms', '--fake', '--no-tunnel', '--no-open']);
const server = await startGeoServer({...options, port: 0}, {skipClientBuild:true, installProcessHandlers:true});
console.log('RECOVERY_READY ' + server.hostUrl);
`;

type Roots = { config: string; data: string };
function env(roots: Roots) {
  return { ...process.env, GEOAISSR_CONFIG_DIR: roots.config, GEOAISSR_DATA_DIR: roots.data };
}
function command(roots: Roots, ...args: string[]) {
  const result = spawnSync('bun', ['server/cli/storage.ts', ...args, '--json'], {
    env: env(roots),
    encoding: 'utf8',
    timeout: 30000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`Storage command ${args[0]} failed: ${result.stdout} ${result.stderr}`);
  const reply = JSON.parse(result.stdout) as { ok: boolean; code: string; snapshotId?: string };
  expect(reply).toMatchObject({ ok: true, code: 'OK' });
  return reply;
}
async function start(roots: Roots) {
  const child = spawn('bun', ['-e', launcher], {
    env: env(roots),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (data: Buffer) => {
    stderr += data.toString();
  });
  const closed = new Promise<void>((resolve) =>
    child.once('close', () => {
      resolve();
    }),
  );
  const lines = createInterface({ input: child.stdout });
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Recovery server timed out: ${stderr}`));
    }, 20000);
    lines.on('line', (line: string) => {
      if (line.startsWith('RECOVERY_READY ')) {
        clearTimeout(timer);
        resolve(line.slice('RECOVERY_READY '.length));
      }
    });
    child.once('error', reject);
    child.once('close', () => {
      clearTimeout(timer);
      reject(new Error(`Recovery server stopped: ${stderr}`));
    });
  }).catch(async (error: unknown) => {
    await stop(child, closed);
    throw error;
  });
  return { url, stop: () => stop(child, closed) };
}
async function stop(child: ChildProcess, closed: Promise<void>) {
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
  await closed;
  clearTimeout(timer);
}

async function post(page: Page, origin: string, route: string, data: object) {
  return page.request.post(`${origin}/api/account/${route}`, { headers: { origin }, data });
}
export async function signIn(page: Page, url: string, password: string) {
  await page.goto(new URL('/', url).href);
  await page.getByLabel('Логин', { exact: true }).fill('returner');
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
}
async function prepareAccounts(owner: Page, player: Page, url: string) {
  const origin = new URL(url).origin;
  await enroll(owner, url, 'owner');
  await player.goto(origin);
  await player.getByRole('button', { name: 'У меня есть код профиля' }).click();
  await player.getByLabel('Логин').fill('returner');
  await player.getByLabel('Новый пароль').fill(oldPassword);
  await player.getByLabel('Код профиля', { exact: true }).fill(legacy.profileToken);
  await submitLegacyClaim(player);
  await expect(player.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
  const response = await player.request.get(origin + '/api/statistics', {
    headers: { [statisticsViewerHeader]: encodeStatisticsViewer(legacy.profileId) },
  });
  await expect(response).toBeOK();
  const history = (await response.json()) as StatisticsOverview;
  expect(history.filter).toBe('completed');
  const matchIds = history.matches.map((match) => match.id).sort();
  expect(new Set(matchIds).size).toBe(2);
  for (const canHost of [true, false]) {
    await expect(
      await post(owner, origin, 'host', { profileId: legacy.profileId, canHost }),
    ).toBeOK();
  }
  await expect(
    await post(player, origin, 'password', { oldPassword, newPassword: currentPassword }),
  ).toBeOK();
  return matchIds;
}

export async function recoveredFixture(owner: Page, player: Page) {
  const root = mkdtempSync(path.join(tmpdir(), 'geo-storage-recovery-'));
  const source = {
    config: path.join(root, 'source', 'config'),
    data: path.join(root, 'source', 'data'),
  };
  const output = path.join(root, 'restored');
  const restored = { config: path.join(output, 'config'), data: path.join(output, 'data') };
  let server: Awaited<ReturnType<typeof start>> | undefined;
  async function dispose() {
    if (server) {
      await server.stop();
      server = undefined;
    }
    rmSync(root, { recursive: true, force: true });
  }
  try {
    mkdirSync(source.config, { recursive: true });
    mkdirSync(source.data, { recursive: true });
    writeFileSync(
      path.join(source.data, 'profiles.json'),
      JSON.stringify({ version: 1, profiles: [legacy] }),
    );
    const first = historicalWin(legacy);
    const second = {
      ...first,
      matchId: 'later-result',
      participants: first.participants.map((p) => ({ ...p, totalScore: 456 })),
    };
    writeFileSync(
      path.join(source.data, 'matches.jsonl'),
      [first, second].map((r) => JSON.stringify(r)).join('\n') + '\n',
    );
    command(source, 'init');
    server = await start(source);
    const matchIds = await prepareAccounts(owner, player, server.url);
    await server.stop();
    server = undefined;
    const snapshot = command(source, 'backup').snapshotId;
    if (!snapshot) throw new Error('Backup did not return a snapshot ID');
    command(source, 'verify', snapshot);
    command(source, 'restore', snapshot, '--out', output);
    command(source, 'activate', '--out', output);
    server = await start(restored);
    return { url: server.url, dispose, matchIds };
  } catch (error) {
    await dispose();
    throw error;
  }
}

export async function joinOwnerRoom(owner: Page, player: Page, url: string) {
  await owner.goto(new URL('/', url).href);
  await expect(owner.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
  const me = await owner.request.get(new URL('/api/account/me', url).href);
  await expect(me).toBeOK();
  expect(await me.json()).toMatchObject({ account: { login: 'owner', isOwner: true } });
  await owner.getByRole('button', { name: /^Аккаунт ·/ }).click();
  await owner.getByRole('button', { name: 'Выйти из аккаунта' }).click();
  await owner.getByLabel('Логин', { exact: true }).fill('owner');
  await owner.getByLabel('Пароль', { exact: true }).fill('test-only-password-2026');
  await owner.getByRole('button', { name: 'Войти', exact: true }).click();
  await owner.getByLabel('Название комнаты').fill('Восстановление');
  await owner.getByRole('button', { name: 'Создать комнату' }).click();
  await expect(owner.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
  await player.goto(owner.url());
  await expect(player.getByRole('button', { name: 'Статистика', exact: true })).toBeVisible();
}
