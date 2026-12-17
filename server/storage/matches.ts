import { readFileSync } from 'node:fs';
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
  MATCH_RECORD_VERSION,
  matchRecordSchema,
  type MatchRecord,
} from '../../shared/storage-schemas.ts';

const pending = new Map<string, Promise<void>>();

export async function appendMatchRecord(matchesFile: string, record: MatchRecord): Promise<void> {
  const validated = matchRecordSchema.parse(record);
  const key = path.resolve(matchesFile);
  const write = (pending.get(key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      await mkdir(path.dirname(key), { recursive: true });
      await appendFile(key, `${JSON.stringify(validated)}\n`, 'utf8');
    });
  pending.set(key, write);
  try {
    await write;
  } finally {
    if (pending.get(key) === write) pending.delete(key);
  }
}

export interface ReadMatchesResult {
  records: MatchRecord[];
  skippedNewer: number;
  skippedInvalid: number;
}

export function readMatchRecords(matchesFile: string): ReadMatchesResult {
  let text: string;
  try {
    text = readFileSync(matchesFile, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { records: [], skippedNewer: 0, skippedInvalid: 0 };
    }
    throw error;
  }
  const records: MatchRecord[] = [];
  let skippedNewer = 0;
  let skippedInvalid = 0;

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      skippedInvalid += 1;
      continue;
    }
    const ver =
      typeof parsed === 'object' && parsed !== null && 'version' in parsed ? parsed.version : null;
    if (typeof ver === 'number' && ver > MATCH_RECORD_VERSION) {
      skippedNewer += 1;
      continue;
    }
    const validated = matchRecordSchema.safeParse(parsed);
    if (!validated.success) {
      skippedInvalid += 1;
      continue;
    }
    records.push(validated.data);
  }
  return { records, skippedNewer, skippedInvalid };
}
