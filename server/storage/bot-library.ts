import { randomUUID } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import { botLibrariesDir, botLibraryFile, type AppPaths } from '../paths.ts';
import { digest, fail, syncDir } from './identity.ts';
import type { LoadStatus } from './migrate.ts';
import { readBotLibrary, usesApi, validateWrite } from './preflight.ts';
import type { BotLibrary } from './preflight-schemas.ts';
import { syncWrite } from './write-contract.ts';

export function canSeedBots(status: LoadStatus, file: string): boolean {
  if (status !== 'missing') return status === 'ok' || status === 'migrated';
  // loadSettings moves invalid JSON aside. A retry must not treat that quarantine
  // or an inaccessible file as a clean installation with no settings.
  try {
    return (
      !lstatSync(file, { throwIfNoEntry: false }) &&
      !lstatSync(`${file}.bad`, { throwIfNoEntry: false })
    );
  } catch {
    return false;
  }
}

function discard(file: string): void {
  try {
    unlinkSync(file);
  } catch {
    // A private, unpublished temp file is not part of the inventory. Cleanup
    // failure must not turn an already durable publication into a rejected edit.
  }
}

function publish(paths: AppPaths, file: string, value: BotLibrary, replacing: boolean): void {
  const dir = botLibrariesDir(paths);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!replacing) syncDir(paths.dataDir);
  const temp = path.join(dir, `.${randomUUID()}.tmp`);
  const previous = path.join(dir, `.${randomUUID()}.tmp`);
  const fd = openSync(temp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(value));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    // Keep the last committed inode until the new directory entry is durable.
    if (replacing) linkSync(file, previous);
    try {
      renameSync(temp, file);
    } catch (error) {
      if (replacing) discard(previous);
      throw error;
    }
    try {
      syncDir(dir);
    } catch (error) {
      if (replacing) renameSync(previous, file);
      else unlinkSync(file);
      syncDir(dir);
      throw error;
    }
    if (replacing) discard(previous);
  } finally {
    discard(temp);
  }
}

/** The installation lock excludes other processes; a synchronous compare and
 * publish also excludes stale room handles, even after a change and its undo. */
export function openBotLibrary(
  paths: AppPaths,
  profileId: string,
  isOwner: boolean,
  seed: BotSlotConfig[] | null,
) {
  const file = botLibraryFile(paths, profileId);
  let committed = readBotLibrary(paths, file);
  function commit(next: BotSlotConfig[]): void {
    const value: BotLibrary = { version: 1, profileId, revision: randomUUID(), bots: next };
    validateWrite('botLibraries', value);
    if (!isOwner && next.some(usesApi)) fail('write_rejected');
    // Drop only absent optional properties, just as the file representation will.
    const detached = JSON.parse(JSON.stringify(value)) as BotLibrary;
    validateWrite('botLibraries', detached);
    syncWrite(file, 'botLibraries', detached, () => {
      if (digest(readBotLibrary(paths, file)) !== digest(committed)) fail('write_rejected');
      publish(paths, file, detached, committed !== null);
      committed = detached;
    });
  }
  if (committed === null) {
    if (seed === null) fail('corrupt');
    commit(isOwner ? seed : seed.filter((bot) => !usesApi(bot)));
  }
  if (!committed || committed.profileId !== profileId || (!isOwner && committed.bots.some(usesApi)))
    fail('corrupt');
  return { bots: structuredClone(committed.bots), commit };
}
