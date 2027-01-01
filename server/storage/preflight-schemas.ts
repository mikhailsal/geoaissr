import { normalizeMatch } from './match-migration.ts';
import { z } from 'zod';
import { isKnownRegion } from '../../shared/regions.ts';
import {
  harnessVerifiedFileSchema,
  MATCH_RECORD_VERSION,
  matchRecordSchema,
  quotaFileSchema,
  settingsFileSchema,
  splitLegacyRegion,
  storedProfileSchema,
} from '../../shared/storage-schemas.ts';
import { readableProfilesSchema } from '../accounts/store-schema.ts';
import { archiveSchema as answersSchema } from './legacy-answers.ts';
import { archiveSchema as journalsSchema } from './legacy-journals.ts';

const usageSchema = z.object({
  ts: z.string().datetime(),
  api: z.enum(['static', 'pano', 'map', 'tiles']),
  count: z.number().int().nonnegative(),
});

export const botLibrarySchema = z
  .object({
    version: z.literal(1),
    profileId: storedProfileSchema.shape.profileId.refine(
      (id) => Buffer.from(id).toString() === id,
    ),
    revision: z.string().uuid(),
    bots: settingsFileSchema.shape.bots.refine(
      (bots) => new Set(bots.map((bot) => bot.id)).size === bots.length,
    ),
  })
  .strict();
export type BotLibrary = z.infer<typeof botLibrarySchema>;

const schemas: Record<string, z.ZodTypeAny> = {
  profiles: readableProfilesSchema,
  matches: matchRecordSchema,
  settings: settingsFileSchema,
  botLibraries: botLibrarySchema,
  quota: quotaFileSchema,
  harness: harnessVerifiedFileSchema,
  usage: usageSchema,
  legacyAnswers: z.lazy(() => answersSchema),
  legacyJournals: z.lazy(() => journalsSchema),
};

// Defaults may add fields, but every persisted field and value must survive parsing.
function preserves(raw: unknown, parsed: unknown): boolean {
  if (Array.isArray(raw)) {
    return (
      Array.isArray(parsed) &&
      raw.length === parsed.length &&
      raw.every((v, i) => preserves(v, parsed[i]))
    );
  }
  if (raw !== null && typeof raw === 'object') {
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    return Object.entries(raw).every(
      ([key, value]) =>
        Object.hasOwn(parsed, key) && preserves(value, (parsed as Record<string, unknown>)[key]),
    );
  }
  return Object.is(raw, parsed);
}

export function checkValue(store: string, raw: unknown): boolean {
  if (store === 'quotaReset') return raw === null || typeof raw === 'string';
  const schema = schemas[store];
  if (!schema) return false;
  let input = store === 'matches' ? normalizeMatch(raw) : raw;
  if (store === 'settings' && raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const doc = raw as Record<string, unknown>;
    if (doc.version === 1) {
      if (Object.hasOwn(doc, 'map')) return false;
      input = { ...doc, ...splitLegacyRegion(doc.region), version: 2 };
    }
  }
  const result = schema.safeParse(input);
  if (!result.success || !preserves(input, result.data)) return false;
  if (store === 'settings') {
    const region = (result.data as z.output<typeof settingsFileSchema>).region;
    if (!isKnownRegion(region)) return false;
  }
  return true;
}

export function isNewer(store: string, value: unknown): boolean {
  if (!value || typeof value !== 'object' || !('version' in value)) return false;
  const max =
    store === 'matches'
      ? MATCH_RECORD_VERSION
      : store === 'profiles' || store === 'settings'
        ? 2
        : 1;
  return typeof value.version === 'number' && value.version > max;
}
