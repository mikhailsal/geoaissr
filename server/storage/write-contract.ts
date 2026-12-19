import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { byteOrder, digest, fail, hashSchema, sha256 } from './identity.ts';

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
  const adapterDigest = digest(
    [
      './preflight-schemas.ts',
      '../accounts/store-schema.ts',
      '../../shared/storage-schemas.ts',
      './legacy-answers.ts',
      './legacy-journals.ts',
    ].map((file) => sha256(readFileSync(new URL(file, import.meta.url)))),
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

import type { Barrier } from './barrier.ts';
import type { AppPaths } from '../paths.ts';
import path from 'node:path';
import { validateWrite } from './preflight.ts';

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

export function checkWrite(file: string, store: Store | 'quotaReset', data: unknown) {
  const guard = guardFor(file);
  if (!guard) return;
  const value: unknown = JSON.parse(JSON.stringify(data));
  validateWrite(store, value);
  if (guard.project) {
    const back = guard.project(store, value);
    if (digest(back) !== digest(value)) fail('write_rejected');
  }
  if (store === 'profiles') guard.beforeProfile();
}
export function syncWrite<T>(
  file: string,
  store: Store | 'quotaReset' | 'logs',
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
