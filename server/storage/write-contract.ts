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
