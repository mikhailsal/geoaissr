import { legacyCountryLabel } from '../../shared/legacy-countries.ts';
import { canonical, fail } from './identity.ts';
import { validateWrite } from './preflight.ts';
import { normalizeMatch } from './match-migration.ts';
import { asyncWrite, checkWrite } from './write-contract.ts';
import { readFileSync } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import path from 'node:path';
import {
  MATCH_RECORD_VERSION,
  matchRecordSchema,
  type MatchRecord,
} from '../../shared/storage-schemas.ts';

const pending = new Map<string, Promise<void>>();

// The stable writer contract is v2. Check the serialized row, not just the in-memory model:
// an ID or target fallback could otherwise change a label on the next read.
function encodeMatch(record: MatchRecord) {
  const current = matchRecordSchema.parse(record);
  const line = JSON.stringify({
    ...current,
    version: 2,
    rounds: current.rounds.map(({ countryName, ...round }) => ({
      ...round,
      countryNameRu: legacyCountryLabel(countryName),
    })),
  });
  const raw: unknown = JSON.parse(line);
  validateWrite('matches', raw);
  const expected: unknown = JSON.parse(JSON.stringify(record));
  const restored = matchRecordSchema.parse(normalizeMatch(raw));
  if (canonical(restored) !== canonical(expected)) fail('write_rejected');
  return { line, raw };
}

export async function appendMatchRecord(matchesFile: string, record: MatchRecord): Promise<void> {
  const { line, raw } = encodeMatch(record);
  const key = path.resolve(matchesFile);
  const write = (pending.get(key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() =>
      asyncWrite(key, async () => {
        checkWrite(key, 'matches', raw);
        await mkdir(path.dirname(key), { recursive: true });
        const file = await open(key, 'a+');
        try {
          // Check on disk inside the queue: even a previous process may have left a partial row.
          const { size } = await file.stat();
          let separator = '';
          if (size > 0) {
            const tail = Buffer.alloc(1);
            const { bytesRead } = await file.read(tail, 0, 1, size - 1);
            if (bytesRead !== 1) throw new Error('Could not read the match archive tail');
            if (tail[0] !== 0x0a) separator = '\n';
          }
          await file.appendFile(`${separator}${line}\n`, 'utf8');
        } finally {
          await file.close();
        }
      }),
    );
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
    const validated = matchRecordSchema.safeParse(normalizeMatch(parsed));
    if (!validated.success) {
      skippedInvalid += 1;
      continue;
    }
    records.push(validated.data);
  }
  return { records, skippedNewer, skippedInvalid };
}
