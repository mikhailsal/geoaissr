import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import {
  filesForLegacyMatches,
  readArchive,
  timeRange,
  writeLegacyReplayArchive,
  type RecoveredOpening,
} from './legacy-answers.ts';

type Round = MatchRecord['rounds'][number];
/** In memory only. The match archive keeps its original bytes. */
export type HistoryRound = Round & { recovered?: RecoveredOpening };
export type HistoryRecord = Omit<MatchRecord, 'rounds'> & { rounds: HistoryRound[] };
export type LegacyOpenings = Readonly<Record<string, RecoveredOpening | undefined>>;

const logSchema = z.object({
  event: z.literal('round_end'),
  ts: z.string(),
  data: z.object({
    roundNumber: z.number().int().positive(),
    target: z.object({
      // Synthetic scenes are not places anyone can revisit.
      panoId: z
        .string()
        .min(1)
        .refine((id) => !id.startsWith('fake-')),
      lat: z.number(),
      lng: z.number(),
      countryId: z.string().min(1),
    }),
  }),
});

function sceneKey(roundNumber: number, lat: number, lng: number): string {
  return JSON.stringify([roundNumber, lat, lng]);
}

function openingKey(record: MatchRecord, roundNumber: number): string {
  return JSON.stringify([record.matchId, record.startedAt, record.endedAt, roundNumber]);
}

/** Newer rounds say who saw the view. Never replace that answer, even when nobody did. */
function predatesEvidence(round: Round): boolean {
  return !round.privateOpening && !round.privateUnexposed;
}

function readScenes(logsDir: string, records: MatchRecord[]): Map<string, RecoveredOpening[]> {
  const scenes = new Map<string, RecoveredOpening[]>();
  for (const file of filesForLegacyMatches(logsDir, records)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line.includes('"round_end"')) continue;
      let raw: unknown;
      try {
        raw = JSON.parse(line);
      } catch {
        continue;
      }
      const parsed = logSchema.safeParse(raw);
      const endedAtMs = parsed.success ? Date.parse(parsed.data.ts) : NaN;
      if (!parsed.success || !Number.isFinite(endedAtMs)) continue;
      const { roundNumber, target } = parsed.data.data;
      const { panoId, countryId, lat, lng } = target;
      const key = sceneKey(roundNumber, lat, lng);
      const list = scenes.get(key) ?? [];
      list.push({ panoId, countryId, endedAtMs });
      scenes.set(key, list);
    }
  }
  return scenes;
}

/** A host can end the match while a round is scored; its log line is then written just after the end. */
const LOG_DELAY_MS = 5_000;

/** The log has no match ID. Require the exact place, round and time of one panorama. */
function findScene(
  record: MatchRecord,
  round: Round,
  scenes: ReadonlyMap<string, RecoveredOpening[]>,
): RecoveredOpening | undefined {
  const range = timeRange(record);
  if (!range) return;
  const { roundNumber, targetLat, targetLng } = round;
  const found = (scenes.get(sceneKey(roundNumber, targetLat, targetLng)) ?? []).filter(
    ({ endedAtMs }) => endedAtMs >= range.start && endedAtMs <= range.end + LOG_DELAY_MS,
  );
  const last = found.at(-1);
  return found.every(({ panoId }) => panoId === last?.panoId) ? last : undefined;
}

/**
 * Names the panoramas of rounds played before views were recorded. Logs can be removed by hand, so what
 * they say is kept in the replay archive with the other answers recovered from them.
 */
export function recoverLegacyOpenings(
  file: string,
  logsDir: string,
  records: readonly MatchRecord[],
  onError: () => void,
): LegacyOpenings {
  const { answers, openings: saved, writable } = readArchive(file);
  const openings: Record<string, RecoveredOpening> = { ...saved };
  const missing = (record: MatchRecord) =>
    record.rounds.filter(
      (round) =>
        predatesEvidence(round) && !Object.hasOwn(openings, openingKey(record, round.roundNumber)),
    );
  const legacy = records.filter((record) => missing(record).length > 0);
  if (!legacy.length) return openings;
  let changed = false;
  try {
    const scenes = readScenes(logsDir, legacy);
    for (const record of legacy) {
      for (const round of missing(record)) {
        const scene = findScene(record, round, scenes);
        if (!scene) continue;
        openings[openingKey(record, round.roundNumber)] = scene;
        changed = true;
      }
    }
    if (changed) {
      if (writable) writeLegacyReplayArchive(file, { version: 1, answers, openings });
      else onError();
    }
  } catch {
    onError();
  }
  return openings;
}

export function attachOpenings(
  records: readonly MatchRecord[],
  openings: LegacyOpenings,
): HistoryRecord[] {
  return records.map((record) => ({
    ...record,
    rounds: record.rounds.map((round) => {
      const recovered = predatesEvidence(round)
        ? openings[openingKey(record, round.roundNumber)]
        : undefined;
      return recovered ? { ...round, recovered } : round;
    }),
  }));
}
