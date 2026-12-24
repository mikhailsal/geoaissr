import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccountStore } from '../accounts/store.ts';
import { runStorage } from '../cli/storage.ts';
import { resolveAppPaths, type AppPaths } from '../paths.ts';
import { ProfileStore } from './profiles.ts';

export function pathsAt(root: string): AppPaths {
  return resolveAppPaths({
    GEOAISSR_CONFIG_DIR: join(root, 'config'),
    GEOAISSR_DATA_DIR: join(root, 'data'),
  });
}
export function command(root: string, ...args: string[]) {
  return runStorage(args, pathsAt(root));
}
export function snapshot(root: string): string {
  const id = command(root, 'backup').snapshotId;
  if (!id) throw new Error('Backup did not return a snapshot ID');
  return id;
}
export function read(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8')) as unknown;
}
export async function disposable(run: (root: string) => Promise<void> | void): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'geo-recovery-'));
  try {
    await run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
export async function claimed(root: string) {
  const paths = pathsAt(root);
  const profiles = new ProfileStore(paths.profilesFile);
  const legacy = await profiles.create({ nick: 'Legacy host', color: 'p-2', role: 'host' });
  const accounts = new AccountStore(profiles, 'fixture-bootstrap-secret');
  const owner = await accounts.enroll({
    diagnosticsAccepted: true,
    login: 'owner',
    password: 'owner-password',
    bootstrap: 'fixture-bootstrap-secret',
  });
  const host = await accounts.enroll({
    diagnosticsAccepted: true,
    login: 'claimed',
    password: 'claimed-password',
    code: legacy.profileToken,
  });
  return { profiles, accounts, owner, host, legacy };
}
