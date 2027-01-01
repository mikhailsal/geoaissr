import { splitLegacyRegion } from '../../shared/storage-schemas.ts';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { botLibrariesDir, botLibraryFile, type AppPaths } from '../paths.ts';
import { privateProfilesSchema } from '../accounts/store-schema.ts';
import { fail } from './identity.ts';
import { checkValue, isNewer, type BotLibrary } from './preflight-schemas.ts';

function readRegular(file: string): string | null {
  const absolute = path.resolve(file);
  let part = path.parse(absolute).root;
  for (const component of absolute.slice(part.length).split(path.sep)) {
    part = path.join(part, component);
    try {
      const stat = lstatSync(part);
      if (stat.isSymbolicLink() || (part === absolute && !stat.isFile())) fail('corrupt');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      readFileSync(absolute),
    );
  } catch {
    return fail('corrupt');
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export function validateWrite(store: string, value: unknown): unknown {
  if (!checkValue(store, value)) fail('write_rejected');
  return value;
}

function readDocument(store: string, file: string): unknown {
  const text = readRegular(file);
  if (text === null) return null;
  const value = parseJson(text);
  if (isNewer(store, value)) fail('newer', undefined, { [store]: 1 });
  if (!checkValue(store, value)) {
    fail('corrupt', store === 'profiles' ? 'GEO_STORAGE_RECOVERY_REQUIRED' : undefined, {
      [store]: 1,
    });
  }
  return value;
}

function readRows(store: string, file: string): unknown[] {
  const text = readRegular(file);
  if (text === null) return [];
  const rows: unknown[] = [];
  let newer = 0;
  let invalid = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const value = parseJson(line);
    if (isNewer(store, value)) newer++;
    else if (!checkValue(store, value)) invalid++;
    else rows.push(value);
  }
  if (newer || invalid) fail(newer ? 'newer' : 'corrupt', undefined, { newer, invalid });
  return rows;
}

function hasHumanReference(rows: unknown[]): boolean {
  return rows.some((row) => {
    const participants = (row as { participants: { isAi: boolean; profileId?: string }[] })
      .participants;
    return participants.some((p) => !p.isAi && typeof p.profileId === 'string');
  });
}

export function readBotLibrary(paths: AppPaths, file: string): BotLibrary | null {
  const value = readDocument('botLibraries', file) as BotLibrary | null;
  if (value && botLibraryFile(paths, value.profileId) !== file) fail('corrupt');
  return value;
}

export function botLibraryNames(paths: AppPaths): string[] {
  const dir = botLibrariesDir(paths);
  const stat = lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) return [];
  if (!stat.isDirectory()) fail('corrupt');
  const names: string[] = [];
  for (const name of readdirSync(dir)) {
    if (!lstatSync(path.join(dir, name)).isFile()) fail('corrupt');
    // A crash can leave an unpublished write. No other names may silently disappear.
    if (/^\.[0-9a-f-]{36}\.tmp$/.test(name)) continue;
    if (!/^[0-9a-f]{64}\.json$/.test(name)) fail('corrupt');
    names.push(name);
  }
  return names.sort();
}

export function usesApi(bot: BotLibrary['bots'][number]): boolean {
  return bot.harness === 'api' || bot.eyes?.harness === 'api';
}

function libraryInventory(paths: AppPaths, profiles: unknown) {
  const names = botLibraryNames(paths);
  if (!names.length) return {};
  const registry = privateProfilesSchema.safeParse(profiles);
  if (!registry.success) {
    fail(profiles === null ? 'missing' : 'corrupt', 'GEO_STORAGE_RECOVERY_REQUIRED', {
      profiles: 1,
    });
  }
  const owners = new Map(
    registry.data.registry.accounts.map((account) => [account.profileId, account.isOwner]),
  );
  const botLibraries = names.map((name) => {
    const doc = readBotLibrary(paths, path.join(botLibrariesDir(paths), name));
    if (!doc) fail('missing');
    const isOwner = owners.get(doc.profileId);
    if (isOwner === undefined || (!isOwner && doc.bots.some(usesApi))) fail('corrupt');
    return doc;
  });
  return { botLibraries };
}

export function validateFiles(
  paths: AppPaths,
  rehearsal = false,
  scope: 'all' | 'startup' = 'all',
): Record<string, unknown> {
  const profiles = readDocument('profiles', paths.profilesFile);
  // Disposable rehearsals can still demonstrate the unreadable-history warning.
  const unreadable =
    rehearsal && lstatSync(paths.matchesFile, { throwIfNoEntry: false })?.isDirectory();
  const matches = unreadable ? [] : readRows('matches', paths.matchesFile);
  if (profiles === null && hasHumanReference(matches)) {
    fail('missing', 'GEO_STORAGE_RECOVERY_REQUIRED', { profiles: 1 });
  }
  return {
    profiles,
    matches,
    // Room creation checks only its own library. Backups, restores and both
    // release adapters compare every library, including deliberately empty ones.
    ...(scope === 'startup' ? {} : libraryInventory(paths, profiles)),
    settings: readDocument('settings', paths.settingsFile),
    harness: readDocument('harness', paths.harnessVerifiedFile),
    quota: readDocument('quota', paths.quotaFile),
    quotaReset: readRegular(`${paths.quotaFile}.reset-pending`),
    usage: readRows('usage', paths.apiUsageFile),
    legacyAnswers: readDocument('legacyAnswers', paths.legacyAnswersFile),
    legacyJournals: readDocument('legacyJournals', paths.legacyJournalsFile),
  };
}

// Both legacy map encodings have the same meaning. Keep all other keys,
// including omitted defaults, and compare the unadapted data again on return.
function mapVersion(value: unknown) {
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1)
    return value;
  const row = value as Record<string, unknown>;
  return { ...row, ...splitLegacyRegion(row.region), version: 2 };
}
export function normalizedInventory(paths: AppPaths) {
  const files = validateFiles(paths);
  return {
    ...files,
    settings: mapVersion(files.settings),
    matches: (files.matches as unknown[]).map(mapVersion),
  };
}
