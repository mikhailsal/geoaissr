import type { Barrier } from './barrier.ts';
import type { AppPaths } from '../paths.ts';
import path from 'node:path';
import { validateWrite } from './preflight.ts';

import { z } from 'zod';
import { buildFiles, byteOrder, digest, fail, hashSchema } from './identity.ts';

const formats = {
  profiles: 'v1+v2',
  matches: 'v1+v2',
  settings: 'v1+v2',
  harness: 'v1',
  quota: 'v1+reset',
  usage: 'v1',
  legacyAnswers: 'v1',
  legacyJournals: 'v1',
};
export type Store = keyof typeof formats;
// Like quotaReset, the optional per-profile settings documents share an existing
// writer contract. Project their actual schema; an older stable reader must veto
// writes it cannot preserve. Keep the v1 adapter roster readable by that release.
type DocumentStore = Store | 'quotaReset' | 'botLibraries';
export const writerSchema = z
  .object({
    store: z.string(),
    format: z.string().min(1),
    adapterId: z.string().min(1),
    adapterDigest: hashSchema,
  })
  .strict();
export type Writer = z.infer<typeof writerSchema>;
const stores = Object.keys(formats).sort(byteOrder) as Store[];

export function writers(): Writer[] {
  // Include transitive schema dependencies. A different reader must prove every write.
  const adapterDigest = digest(
    buildFiles().filter(
      ([file]) =>
        file === 'bun.lock' ||
        file.startsWith('shared/') ||
        file.startsWith('server/accounts/') ||
        file === 'server/cli/storage-adapter.ts' ||
        file === 'server/paths.ts' ||
        file === 'server/maps/country-boundaries.ts' ||
        file === 'server/maps/country-boundaries.data.json.gz' ||
        (file.startsWith('server/storage/') &&
          !file.startsWith('server/storage/migrations/') &&
          !file.endsWith('.test.ts') &&
          !file.endsWith('-runner.ts')),
    ),
  );
  return stores.map((store) => ({
    store,
    format: formats[store],
    adapterId: 'identity-v1',
    adapterDigest,
  }));
}
export function contractDigest(list: Writer[]): string {
  const sorted = [...list].sort((a, b) => byteOrder(a.store, b.store));
  if (sorted.length !== stores.length || sorted.some((w, i) => w.store !== stores[i]))
    fail('unproven');
  return digest(sorted);
}

export interface Guard {
  barrier: Barrier;
  beforeProfile: () => void;
  beforeEnrollment: () => Promise<void>;
  project?: (store: string, data: unknown) => unknown;
}
const active = new Map<string, Guard>();
export function installGuard(paths: AppPaths, guard: Guard) {
  const dirs = [paths.configDir, paths.dataDir];
  for (const dir of dirs) active.set(dir, guard);
  return () => {
    for (const dir of dirs) active.delete(dir);
  };
}
export function guardFor(file: string) {
  const absolute = path.resolve(file);
  for (const [dir, guard] of active) if (absolute.startsWith(dir + path.sep)) return guard;
  return undefined;
}

export function checkWrite(file: string, store: DocumentStore, data: unknown) {
  const guard = guardFor(file);
  if (!guard) return;
  const value: unknown = JSON.parse(JSON.stringify(data));
  validateWrite(store, value);
  if (guard.project) {
    const started = performance.now();
    const back = guard.project(store, value);
    if (digest(back) !== digest(value) || performance.now() - started >= 2000)
      fail('write_rejected');
  }
  if (store === 'profiles') guard.beforeProfile();
}
export function syncWrite<T>(
  file: string,
  store: DocumentStore | 'logs',
  value: unknown,
  fn: () => T,
): T {
  const guard = guardFor(file);
  if (!guard) return fn();
  return guard.barrier.withSyncWrite(() => {
    if (store !== 'logs') checkWrite(file, store, value);
    return fn();
  });
}
export function asyncWrite<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const guard = guardFor(file);
  return guard ? guard.barrier.withWrite(fn) : fn();
}
