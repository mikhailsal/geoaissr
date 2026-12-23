import type { BotTokenUsage } from '../../shared/bot-results.ts';
import type { HarnessId } from '../../shared/storage-schemas.ts';

const LIMIT = 256 * 1024;
type ObjectValue = Record<string, unknown>;
function object(value: unknown): ObjectValue | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as ObjectValue)
    : undefined;
}
function counter(value: unknown, optional = false): number | undefined {
  if (value === undefined && optional) return 0;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
function normalize(harness: HarnessId, raw: unknown): BotTokenUsage | undefined {
  const u = object(raw);
  if (!u) return undefined;
  const input = counter(harness === 'api' ? u.inputTokens : u.input_tokens);
  const output = counter(harness === 'api' ? u.outputTokens : u.output_tokens);
  const cached =
    harness === 'api'
      ? counter(u.cachedInputTokens)
      : counter(
          harness === 'claude'
            ? u.cache_read_input_tokens
            : harness === 'codex'
              ? u.cached_input_tokens
              : u.cache_read_tokens,
          true,
        );
  const created = harness === 'claude' ? counter(u.cache_creation_input_tokens, true) : 0;
  if (input === undefined || output === undefined || cached === undefined || created === undefined)
    return undefined;
  let normalized = harness === 'codex' || harness === 'api' ? input : input + cached + created;
  if (harness === 'agy') {
    const reported = counter(u.total_tokens, cached === 0);
    if (reported === undefined) return undefined;
    if (u.total_tokens === undefined && cached === 0) normalized = input;
    else if (reported === input + output && cached <= input) normalized = input;
    else if (reported !== input + cached + output) return undefined;
  }
  const total = normalized + output;
  if (!Number.isSafeInteger(total) || cached > normalized) return undefined;
  return {
    inputTokens: normalized,
    outputTokens: output,
    cachedInputTokens: cached,
    totalTokens: total,
  };
}

export interface UsageDiagnostics {
  status: 'reported' | 'missing' | 'invalid' | 'truncated';
  rawCounters: Record<string, number>;
  terminalRecordCount: number;
  metadata: {
    conversation_id?: string;
    status?: string;
    num_turns?: number;
    duration_seconds?: number;
  };
}

const COUNTERS = [
  'input_tokens',
  'output_tokens',
  'cached_input_tokens',
  'cache_read_input_tokens',
  'cache_creation_input_tokens',
  'cache_read_tokens',
  'total_tokens',
  'thinking_tokens',
  'thinking_output_tokens',
  'response_output_tokens',
  'cache_write_tokens',
] as const;
function rawCounters(raw: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  const value = object(raw);
  for (const key of COUNTERS) {
    const number = value?.[key];
    if (typeof number === 'number' && Number.isFinite(number)) result[key] = number;
  }
  return result;
}
function metadata(raw: ObjectValue): UsageDiagnostics['metadata'] {
  const result: UsageDiagnostics['metadata'] = {};
  for (const key of ['conversation_id', 'status'] as const) {
    const value = raw[key];
    if (typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(value)) result[key] = value;
  }
  for (const key of ['num_turns', 'duration_seconds'] as const) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) result[key] = value;
  }
  return result;
}

interface ParserState {
  usage: BotTokenUsage | undefined;
  costUsd: number | undefined;
  pendingRequest: boolean;
  invalidTurn: boolean;
  truncated: boolean;
  diagnostics: UsageDiagnostics;
}
function terminalPrefix(harness: HarnessId, line: string): boolean {
  // API stdout is exclusively usage JSONL. Even a partial first field is a lost turn.
  return harness === 'api' || /"type"\s*:\s*"turn\.completed"/.test(line.slice(0, 4096));
}

/** Never show a partial invoice as a round cost. An explicit zero is a known amount. */
function addCost(sum: number | undefined, value: unknown): number | undefined {
  if (sum === undefined || typeof value !== 'number' || value < 0) return undefined;
  const total = sum + value;
  return Number.isFinite(total) ? total : undefined;
}

function turnConsumer(harness: HarnessId, state: ParserState) {
  const api = harness === 'api';
  return (line: string, incomplete = false): void => {
    if (!line.trim()) return;
    try {
      const item = object(JSON.parse(line) as unknown);
      if (api && item?.type === 'api_usage_start') {
        // Requests are serial. A second start cannot repair a missing reply.
        if (state.pendingRequest) state.truncated = true;
        state.pendingRequest = true;
        return;
      }
      if (!item || item.type !== (api ? 'api_usage' : 'turn.completed')) {
        if (api) {
          state.invalidTurn = true;
          state.costUsd = undefined;
        }
        return;
      }
      state.pendingRequest = false;
      state.diagnostics.terminalRecordCount++;
      const raw = api ? item : item.usage;
      const turn = normalize(harness, raw);
      state.diagnostics.rawCounters = api ? (turn ? { ...turn } : {}) : rawCounters(raw);
      if (api) state.costUsd = addCost(state.costUsd, item.costUsd);
      if (!turn) {
        state.invalidTurn = true;
        return;
      }
      state.usage = state.usage
        ? {
            inputTokens: state.usage.inputTokens + turn.inputTokens,
            outputTokens: state.usage.outputTokens + turn.outputTokens,
            cachedInputTokens: state.usage.cachedInputTokens + turn.cachedInputTokens,
            totalTokens: state.usage.totalTokens + turn.totalTokens,
          }
        : turn;
      if (!Number.isSafeInteger(state.usage.totalTokens)) state.invalidTurn = true;
    } catch {
      if (terminalPrefix(harness, line)) {
        state.costUsd = undefined;
        state.diagnostics.terminalRecordCount++;
        state.diagnostics.rawCounters = {};
        if (incomplete && !line.trimEnd().endsWith('}')) state.truncated = true;
        else state.invalidTurn = true;
      }
    }
  };
}

function createState(harness: HarnessId): ParserState {
  return {
    usage: undefined,
    costUsd: harness === 'api' ? 0 : undefined,
    pendingRequest: false,
    invalidTurn: false,
    truncated: false,
    diagnostics: { status: 'missing', rawCounters: {}, terminalRecordCount: 0, metadata: {} },
  };
}

function consumeSingleResult(harness: HarnessId, state: ParserState, buffer: string): void {
  try {
    const item = object(JSON.parse(buffer) as unknown);
    if (!item) {
      state.invalidTurn = true;
      return;
    }
    state.diagnostics.metadata = metadata(item);
    state.diagnostics.rawCounters = rawCounters(item.usage);
    if (item.usage !== undefined) {
      state.diagnostics.terminalRecordCount = 1;
      state.usage = normalize(harness, item.usage);
      if (!state.usage) state.invalidTurn = true;
    }
  } catch {
    if (!buffer.trimEnd().endsWith('}')) state.truncated = true;
    else state.invalidTurn = true;
  }
}

/** Bounded framing keeps a large unrelated NDJSON item from hiding later completion events. */
export function createUsageParser(harness: HarnessId): {
  push: (chunk: string) => void;
  finish: () => BotTokenUsage | undefined;
  getDiagnostics: () => UsageDiagnostics;
  getCostUsd: () => number | undefined;
} {
  let buffer = '';
  let skipping = false;
  let finished = false;
  const state = createState(harness);
  const ndjson = harness === 'codex' || harness === 'api';
  const diagnostics = state.diagnostics;
  const consume = turnConsumer(harness, state);
  const push = (chunk: string): void => {
    if (!ndjson) {
      if (!skipping && buffer.length + chunk.length <= LIMIT) buffer += chunk;
      else {
        skipping = true;
        state.truncated = true;
        buffer = '';
      }
      return;
    }
    for (const part of chunk.split(/(?<=\n)/)) {
      const ends = part.endsWith('\n');
      if (!skipping && buffer.length + part.length <= LIMIT) buffer += part;
      else {
        if (!skipping && terminalPrefix(harness, buffer + part.slice(0, 4096))) {
          state.truncated = true;
          diagnostics.terminalRecordCount++;
          diagnostics.rawCounters = {};
        }
        skipping = true;
        buffer = '';
      }
      if (ends) {
        if (!skipping) consume(buffer);
        buffer = '';
        skipping = false;
      }
    }
  };
  const finish = (): BotTokenUsage | undefined => {
    if (finished) return state.invalidTurn || state.truncated ? undefined : state.usage;
    finished = true;
    if (ndjson) {
      if (!skipping && buffer) consume(buffer, true);
    } else if (!skipping && buffer.trim()) {
      consumeSingleResult(harness, state, buffer);
    }
    if (state.pendingRequest) state.truncated = true;
    diagnostics.status = state.truncated
      ? 'truncated'
      : state.invalidTurn
        ? 'invalid'
        : state.usage
          ? 'reported'
          : 'missing';
    return state.invalidTurn || state.truncated ? undefined : state.usage;
  };
  return {
    push,
    finish,
    getDiagnostics: () => structuredClone(diagnostics),
    // A provider can report a complete bill without reporting complete token counts.
    getCostUsd: () =>
      finished && !state.truncated && diagnostics.terminalRecordCount > 0
        ? state.costUsd
        : undefined,
  };
}
