import { syncWrite } from './write-contract.ts';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { normalizeLongitude } from '../../shared/bot-tools.ts';
import { haversineDistanceKm } from '../../shared/score.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';

const pointSchema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().finite() });
const guessSchema = pointSchema.extend({
  explanation: z.string().max(4096).optional(),
  usedDraft: z.boolean(),
});
type Guess = z.infer<typeof guessSchema>;
export type LegacyAnswers = Readonly<Record<string, Guess | undefined>>;

const logSchema = z.object({
  event: z.literal('bot_tool_call'),
  ts: z.string(),
  data: z.object({
    matchId: z.string(),
    roundNumber: z.number().int().positive(),
    slotId: z.string(),
    ok: z.literal(true),
    tool: z.enum(['draft_guess', 'submit_guess', 'final_guess']),
    args: pointSchema.extend({ summary: z.string().optional(), conclusion: z.string().optional() }),
  }),
});
const recoveredOpeningSchema = z.object({
  panoId: z.string().min(1),
  countryId: z.string().min(1),
  endedAtMs: z.number().int().nonnegative(),
});
/** The panorama of a round played before the server recorded who saw which view. */
export type RecoveredOpening = z.infer<typeof recoveredOpeningSchema>;
export const archiveSchema = z.object({
  version: z.literal(1),
  answers: z.record(guessSchema),
  openings: z.record(recoveredOpeningSchema).optional(),
});
type LogEntry = { at: number; correlationKey: string; guess: Guess };

function correlation(matchId: string, round: number, botId: string): string {
  return JSON.stringify([matchId, round, botId]);
}

export function legacyAnswerKey(record: MatchRecord, round: number, botId: string): string {
  return JSON.stringify([record.matchId, record.startedAt, record.endedAt, round, botId]);
}

function readLogLine(line: string): LogEntry | undefined {
  if (!line.includes('"bot_tool_call"')) return;
  try {
    const parsed = logSchema.safeParse(JSON.parse(line));
    if (!parsed.success) return;
    const at = Date.parse(parsed.data.ts);
    if (!Number.isFinite(at)) return;
    const { matchId, roundNumber, slotId, args, tool } = parsed.data.data;
    return {
      at,
      correlationKey: correlation(matchId, roundNumber, slotId),
      guess: {
        lat: args.lat,
        lng: normalizeLongitude(args.lng),
        explanation: (args.summary?.trim() || args.conclusion?.trim())?.slice(0, 4096),
        usedDraft: tool === 'draft_guess',
      },
    };
  } catch {
    return;
  }
}

export function timeRange(record: MatchRecord): { start: number; end: number } | undefined {
  const start = Date.parse(record.startedAt);
  const end = Date.parse(record.endedAt);
  return Number.isFinite(start) && Number.isFinite(end) && start <= end
    ? { start, end }
    : undefined;
}

export function filesForLegacyMatches(logsDir: string, records: MatchRecord[]): string[] {
  const ranges = records.flatMap((record) => timeRange(record) ?? []);
  try {
    return readdirSync(logsDir, { withFileTypes: true }).flatMap((entry) => {
      if (!entry.isFile() || !/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(entry.name)) return [];
      const day = Date.parse(entry.name.slice(0, 10));
      const includesDate = ranges.some(({ start, end }) => day <= end && day + 86_400_000 > start);
      return includesDate ? [path.join(logsDir, entry.name)] : [];
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return [];
  }
}

function loadCandidates(logsDir: string, records: MatchRecord[]): Map<string, LogEntry[]> {
  const candidates = new Map<string, LogEntry[]>();
  for (const file of filesForLegacyMatches(logsDir, records)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    for (const line of lines) {
      const candidate = readLogLine(line);
      if (!candidate) continue;
      const list = candidates.get(candidate.correlationKey) ?? [];
      list.push(candidate);
      candidates.set(candidate.correlationKey, list);
    }
  }
  return candidates;
}

function findGuess(
  candidates: readonly LogEntry[],
  range: { start: number; end: number },
  target: { lat: number; lng: number },
  distance: number,
): Guess | undefined {
  const matches = candidates
    .filter(
      ({ at, guess }) =>
        at >= range.start &&
        at <= range.end &&
        Math.abs(haversineDistanceKm(guess, target) - distance) < 1e-6,
    )
    .sort((a, b) => Number(a.guess.usedDraft) - Number(b.guess.usedDraft) || b.at - a.at);
  const first = matches[0]?.guess;
  // Two different points can be equally far away. Distance alone cannot resolve that case.
  return first && matches.every(({ guess }) => guess.lat === first.lat && guess.lng === first.lng)
    ? first
    : undefined;
}

function recoverRecord(
  record: MatchRecord,
  candidates: Map<string, LogEntry[]>,
  answers: Record<string, Guess>,
): boolean {
  const range = timeRange(record);
  if (!range) return false;
  let changed = false;
  for (const round of record.rounds) {
    if (round.answers !== undefined) continue;
    const target = { lat: round.targetLat, lng: round.targetLng };
    for (const bot of round.bots) {
      if (!bot.hadGuessBeforeStop || bot.distanceKm === null) continue;
      const key = legacyAnswerKey(record, round.roundNumber, bot.botId);
      if (Object.hasOwn(answers, key)) continue;
      const points =
        candidates.get(correlation(record.matchId, round.roundNumber, bot.botId)) ?? [];
      const guess = findGuess(points, range, target, bot.distanceKm);
      if (!guess) continue;
      answers[key] = guess;
      changed = true;
    }
  }
  return changed;
}

export function readArchive(file: string): {
  answers: Record<string, Guess>;
  openings?: Record<string, RecoveredOpening>;
  writable: boolean;
} {
  try {
    const result = archiveSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return result.success
      ? { answers: result.data.answers, openings: result.data.openings, writable: true }
      : { answers: {}, writable: false };
  } catch (error) {
    return { answers: {}, writable: (error as NodeJS.ErrnoException).code === 'ENOENT' };
  }
}

export function writeLegacyReplayArchive(file: string, document: object): void {
  syncWrite(file, 'answers' in document ? 'legacyAnswers' : 'legacyJournals', document, () => {
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temp, JSON.stringify(document) + '\n', {
        mode: 0o600,
        flag: 'wx',
      });
      renameSync(temp, file);
    } finally {
      rmSync(temp, { force: true });
    }
  });
}

export function recoverLegacyAnswers(
  file: string,
  logsDir: string,
  records: readonly MatchRecord[],
  onError: () => void,
): LegacyAnswers {
  const { answers, openings, writable } = readArchive(file);
  const legacy = records.filter((record) =>
    record.rounds.some((round) => round.answers === undefined && round.bots.length),
  );
  if (!legacy.length) return answers;
  let candidates: ReturnType<typeof loadCandidates>;
  try {
    candidates = loadCandidates(logsDir, legacy);
  } catch {
    onError();
    return answers;
  }
  let changed = false;
  for (const record of legacy) {
    if (recoverRecord(record, candidates, answers)) changed = true;
  }
  if (changed) {
    try {
      if (writable) {
        writeLegacyReplayArchive(file, { version: 1, answers, ...(openings && { openings }) });
      } else onError();
    } catch {
      onError();
    }
  }
  return answers;
}
