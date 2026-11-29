import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  botJournalSchema,
  currentGuessSchema,
  parseFindingInput,
  parseShiftsInput,
  parseSummaryInput,
  type BotJournal,
  type JournalRequest,
  type JournalStep,
} from '../../shared/bot-journal.ts';
import { flattenReport, sceneReportSchema } from '../../shared/detective-report.ts';
import { detectiveAnswerSchema, detectiveAskSchema } from '../../shared/detective-tools.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { legacyAnswerKey, writeLegacyReplayArchive } from './legacy-answers.ts';

const entrySchema = z.object({
  event: z.literal('bot_tool_call'),
  ts: z.string(),
  data: z.object({
    ok: z.literal(true),
    matchId: z.string(),
    gen: z.number().int().optional(),
    roundNumber: z.number().int(),
    slotId: z.string(),
    tool: z.string(),
    role: z.enum(['brain', 'eyes']).optional(),
    durationMs: z.number().nonnegative(),
    args: z.record(z.unknown()),
  }),
});

type Call = z.infer<typeof entrySchema>['data'] & { at: number };

const recoveredBotSchema = z.object({
  journal: botJournalSchema,
  quip: z.string().optional(),
  recovered: z.literal(true),
});
const archiveSchema = z.object({ version: z.literal(1), journals: z.record(recoveredBotSchema) });
type RecoveredBot = z.infer<typeof recoveredBotSchema>;
export type LegacyJournals = ReadonlyMap<string, RecoveredBot>;

function callKey(matchId: string, round: number, botId: string): string {
  return JSON.stringify([matchId, round, botId]);
}

function readCallIndex(logsDir: string, onError: () => void): Map<string, Call[]> {
  const calls = new Map<string, Call[]>();
  let files: string[];
  try {
    files = readdirSync(logsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(entry.name))
      .map((entry) => entry.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') onError();
    return calls;
  }
  for (const file of files) {
    let lines: string[];
    try {
      lines = readFileSync(path.join(logsDir, file), 'utf8').split('\n');
    } catch {
      onError();
      continue;
    }
    for (const line of lines) {
      if (!line.includes('"bot_tool_call"')) continue;
      try {
        const parsed = entrySchema.safeParse(JSON.parse(line));
        if (!parsed.success) continue;
        const at = Date.parse(parsed.data.ts);
        if (!Number.isFinite(at)) continue;
        const { data } = parsed.data;
        const key = callKey(data.matchId, data.roundNumber, data.slotId);
        const group = calls.get(key) ?? [];
        group.push({ ...data, at });
        calls.set(key, group);
      } catch {
        // A partial log line is not an accepted tool call.
      }
    }
  }
  return calls;
}

function appendStep(steps: JournalStep[], kind: JournalStep['kind'], atMs: number): JournalStep {
  const step: JournalStep = {
    index: steps.length,
    kind,
    frames: [],
    findingState: 'missing',
    atMs,
  };
  steps.push(step);
  return step;
}

function applyFinding(step: JournalStep | undefined, args: Record<string, unknown>): void {
  if (!step) return;
  const finding = parseFindingInput(args.finding);
  const shifts = parseShiftsInput(args.shifts);
  const point = currentGuessSchema.safeParse(args.current_guess);
  if (finding) {
    step.finding = finding;
    step.findingState = 'recorded';
  }
  if (shifts) step.shifts = shifts;
  if (point.success) step.currentGuess = point.data;
}

function recoveredRequests(ask: Call, calls: readonly Call[]): JournalRequest[] {
  const input = detectiveAskSchema.safeParse(ask.args);
  if (!input.success) return [];
  // The broker resolves the ask before both tool wrappers log. Include the following few
  // milliseconds, and leave responses unpaired when more than one call could match.
  const matching = calls.filter(
    (call) =>
      call.tool === 'answer' &&
      call.role === 'eyes' &&
      call.at >= ask.at - ask.durationMs &&
      call.at <= ask.at + 25,
  );
  const reply =
    matching.length === 1 ? detectiveAnswerSchema.safeParse(matching[0]?.args) : undefined;
  return input.data.requests.map((q, index) => {
    const n = index + 1;
    const answer = reply?.success ? reply.data.answers.find((item) => item.n === n) : undefined;
    const abstained = answer && ['not_visible', 'unreadable', 'no_road'].includes(answer.value);
    return {
      n,
      kind: q.kind,
      text: q.kind === 'text' ? q.target : q.topic,
      status: answer ? (abstained ? 'abstained' : 'answered') : 'pending',
      value: answer?.value,
      confidence: answer?.confidence,
      frame: answer?.frame,
      ...(q.kind === 'drive' ? { heading: q.heading, distanceM: q.distance_m } : {}),
    };
  });
}

function buildJournal(calls: readonly Call[]): RecoveredBot | undefined {
  const firstAt = calls[0]?.at;
  if (firstAt === undefined) return undefined;
  const steps: JournalStep[] = [];
  let summary: string | undefined;
  let quip: string | undefined;
  let confidence: BotJournal['confidence'];
  let clue: string | undefined;
  for (const call of calls) {
    const atMs = call.at - firstAt;
    if (call.tool === 'report' && call.role === 'eyes') {
      const report = sceneReportSchema.safeParse(call.args);
      if (report.success && !steps[0]?.report) {
        const step = steps[0] ?? appendStep(steps, 'observe', atMs);
        step.report = flattenReport(report.data);
      }
    } else if (call.tool === 'observe' && steps.length === 0) {
      appendStep(steps, 'observe', atMs);
    } else if (
      call.tool === 'ask' ||
      ((call.tool === 'look' || call.tool === 'move') && !call.role)
    ) {
      applyFinding(steps.at(-1), call.args);
      const step = appendStep(steps, call.tool, atMs);
      step.reason = parseFindingInput(call.args.hypothesis);
      if (call.tool === 'ask') {
        step.requests = recoveredRequests(call, calls);
        if (call.args.control === true) step.control = true;
      }
    } else if (
      call.tool === 'final_guess' ||
      call.tool === 'submit_guess' ||
      call.tool === 'draft_guess'
    ) {
      const previous = steps.at(-1);
      applyFinding(
        previous ??
          (parseFindingInput(call.args.finding) ? appendStep(steps, 'observe', atMs) : undefined),
        call.args,
      );
      if (call.tool !== 'draft_guess') {
        summary = parseSummaryInput(call.args.summary ?? call.args.conclusion) ?? summary;
        quip = parseSummaryInput(call.args.quip) ?? quip;
        clue = parseFindingInput(call.args.clue) ?? clue;
        const level = call.args.confidence;
        if (level === 'country' || level === 'region' || level === 'guess') confidence = level;
      }
    }
  }
  if (
    !summary &&
    !quip &&
    !steps.some(
      (step) => step.finding || step.reason || step.report?.length || step.requests?.length,
    )
  )
    return undefined;
  return {
    recovered: true,
    quip,
    journal: {
      steps,
      summary,
      clue,
      confidence,
      style: calls.some((c) => c.role) ? 'detective' : undefined,
    },
  };
}

function readJournalArchive(file: string): { out: Map<string, RecoveredBot>; writable: boolean } {
  try {
    const parsed = archiveSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return {
      out: new Map(parsed.success ? Object.entries(parsed.data.journals) : []),
      writable: parsed.success,
    };
  } catch (err) {
    return { out: new Map(), writable: (err as NodeJS.ErrnoException).code === 'ENOENT' };
  }
}

export function recoverLegacyJournals(
  file: string,
  logsDir: string,
  records: readonly MatchRecord[],
  onError: () => void,
): LegacyJournals {
  const { out, writable } = readJournalArchive(file);
  const previousSize = out.size;
  const candidates = records.filter((record) =>
    record.rounds.some((round) =>
      round.bots.some(
        (bot) =>
          !round.answers?.find((answer) => answer.id === bot.botId)?.bot?.journal &&
          !out.has(legacyAnswerKey(record, round.roundNumber, bot.botId)),
      ),
    ),
  );
  if (!candidates.length) return out;
  const index = readCallIndex(logsDir, onError);
  for (const record of candidates) {
    const started = Date.parse(record.startedAt);
    const ended = Date.parse(record.endedAt);
    for (const round of record.rounds) {
      for (const bot of round.bots) {
        if (round.answers?.find((answer) => answer.id === bot.botId)?.bot?.journal) continue;
        const key = legacyAnswerKey(record, round.roundNumber, bot.botId);
        if (out.has(key)) continue;
        const calls = index.get(callKey(record.matchId, round.roundNumber, bot.botId)) ?? [];
        const played = calls
          .filter(({ at }) => at >= started && at <= ended)
          .sort((a, b) => a.at - b.at);
        const generation = played.at(-1)?.gen;
        const recovered = buildJournal(played.filter((call) => call.gen === generation));
        if (recovered) out.set(key, recovered);
      }
    }
  }
  if (out.size > previousSize) {
    try {
      if (writable)
        writeLegacyReplayArchive(file, { version: 1, journals: Object.fromEntries(out) });
      else onError();
    } catch {
      onError();
    }
  }
  return out;
}
