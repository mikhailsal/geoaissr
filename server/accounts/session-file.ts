import { randomUUID } from 'node:crypto';
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { AppPaths } from '../paths.ts';
import { fail, hashSchema, readJson, StorageError, syncDir } from '../storage/identity.ts';
import { readPair } from '../storage/installation.ts';
import { present } from '../storage/locks.ts';
import type { AccountStore } from './store.ts';

export const SESSION_LIMIT = 4096;
export const ACCOUNT_LIMIT = 12;
const record = z
  .object({
    digest: hashSchema,
    profileId: z.string().min(1).max(64),
    expires: z.number().int().positive().safe(),
    seal: hashSchema,
  })
  .strict();
const schema = z
  .object({ version: z.literal(1), sessions: z.array(record).max(SESSION_LIMIT) })
  .strict();
export type SessionRecord = z.infer<typeof record>;
export type SessionFile = { file: string; installationId: string };

// The live installation lock covers this directory across generation switches. Session
// revocations must not roll back with a profile snapshot. Rehearsals never use the live file.
export function installationSessions(paths: AppPaths): SessionFile {
  const { installationId, controlRoot } = readPair(paths);
  return { file: join(controlRoot ?? paths.dataDir, 'account-sessions.json'), installationId };
}

// A directory sync failure cannot undo the visible rename. The caller must not
// write the old sessions back even though the request reports a storage error.
export class SessionSyncError extends StorageError {
  constructor() {
    super('write_rejected', 'GEO_STORAGE_INCOMPATIBLE');
  }
}

export function sessionStorage(
  { file, installationId }: SessionFile,
  accounts: AccountStore,
  sync = syncDir,
) {
  function seal(digest: string, profileId: string, expires: number) {
    return accounts.sealSession(
      profileId,
      JSON.stringify([installationId, digest, profileId, expires]),
    );
  }
  function load() {
    const sessions = new Map<string, SessionRecord>();
    if (!present(file)) return sessions;
    const counts = new Map<string, number>();
    for (const entry of readJson(file, schema).sessions) {
      const { digest, profileId, expires } = entry;
      if (entry.seal !== seal(digest, profileId, expires)) continue;
      const count = (counts.get(profileId) ?? 0) + 1;
      if (sessions.has(digest) || count > ACCOUNT_LIMIT) fail('corrupt');
      counts.set(profileId, count);
      sessions.set(digest, entry);
    }
    return sessions;
  }
  function save(sessions: Map<string, SessionRecord>) {
    // Keep the same atomic protocol as writeJson, but expose the rename boundary.
    const tmp = `${file}.${randomUUID()}.tmp`;
    try {
      const bytes = JSON.stringify({ version: 1, sessions: [...sessions.values()] }) + '\n';
      writeFileSync(tmp, bytes, { flag: 'wx', mode: 0o600, flush: true });
      renameSync(tmp, file);
    } catch {
      try {
        rmSync(tmp, { force: true });
      } catch {
        // Cleanup can fail for the same reason as the original write.
      }
      fail('write_rejected');
    }
    try {
      sync(dirname(file));
    } catch {
      throw new SessionSyncError();
    }
  }
  return { load, save, seal };
}
