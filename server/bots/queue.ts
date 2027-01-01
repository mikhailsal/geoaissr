import { z } from 'zod';
import {
  clampMoveDistanceM,
  formatToolZodError,
  lookInputSchema,
  moveInputSchema,
  observeInputSchema,
} from '../../shared/bot-tools.ts';
import { createPaidReplay, type PaidDispatch } from './paid-replay.ts';
import { executeFinalGuess } from './queue-guess.ts';
import {
  correctionText,
  gateStepCall,
  isBlindCall,
  missingStepFields,
  owedFields,
  recordBlindStep,
  recordCheckpoint,
  recordStepFields,
  splitStepFields,
  type StepFields,
} from './queue-journal.ts';
import {
  awaitRoundStart,
  BLINK_EXPIRED,
  recordQueueFailure,
  type BotSessionHandlers,
  type QueueState,
  type ToolResponsePayload,
} from './queue-state.ts';

export type {
  BotSessionHandlers,
  FindingRecord,
  GuessRecord,
  ToolResponsePayload,
} from './queue-state.ts';

export interface ToolDispatchAudit {
  tool: string;
  args: unknown;
  durationMs: number;
  checkpointSaved: boolean;
  disposition: PaidDispatch['disposition'];
  result?: {
    text: string;
    isError: boolean;
    imageCount: number;
    images: Array<{ name: string; mimeType: string }>;
  };
  error?: string;
}

export interface BotToolQueue {
  dispatch: (toolName: string, rawArgs: unknown) => Promise<ToolResponsePayload>;
  getTurnsUsed: () => number;
  getFailedCalls: () => number;
  abort: (reason: string) => void;
}

const LOOK_ARGS = lookInputSchema
  .omit({ finding: true, shifts: true, current_guess: true })
  .extend({ hypothesis: lookInputSchema.shape.hypothesis.optional() });
const MOVE_ARGS = moveInputSchema
  .omit({ finding: true, shifts: true, current_guess: true })
  .extend({
    hypothesis: moveInputSchema.shape.hypothesis.optional(),
    // Lenient: a distance outside the advertised range is clamped, not bounced.
    distance_m: z.number().finite().positive().transform(clampMoveDistanceM).optional(),
  });

function optionalHypothesis(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw;
  const data = { ...raw } as Record<string, unknown>;
  const parsed = lookInputSchema.shape.hypothesis.safeParse(data.hypothesis);
  if (parsed.success) data.hypothesis = parsed.data;
  else delete data.hypothesis;
  return data;
}

function limitReached(st: QueueState): ToolResponsePayload {
  return {
    text: `Turn limit (${st.moveLimit}) reached. Submit your guess via final_guess.`,
    isError: true,
  };
}

/**
 * Journal gate shared by look and move. A call missing the finding (owed after observe) or
 * `current_guess` is bounced once per pending step and persists nothing. An accepted call
 * writes the finding, shifts and point onto the pending step before the camera action runs.
 * A blind call (enqueued before the pending frame was delivered) is accepted without a
 * correction and writes no finding. Returns a response when the call must not run.
 */
function reviewStep(
  st: QueueState,
  tool: 'look' | 'move',
  fields: StepFields,
  enqueuedAt: number,
): ToolResponsePayload | null {
  const blind = isBlindCall(st, enqueuedAt);
  const missing = owedFields(st, missingStepFields(st, fields, blind));
  const verdict = gateStepCall(st, tool, missing);
  if (verdict === 'bounce') return recordQueueFailure(st, correctionText(tool, missing));
  if (blind) recordBlindStep(st);
  else recordStepFields(st, fields, true);
  recordCheckpoint(st, fields.currentGuess);
  return null;
}

// Release the serial queue at the camera cutoff, even if the provider has not responded.
// The runner checks expiry before publishing thumbnails. Once it has committed a frame,
// keep the response and turn together even if the clock ticks during publication.
async function cameraReply(st: QueueState, pending: Promise<ToolResponsePayload>) {
  const blink = st.handlers.blinkSignal?.();
  if (!blink) {
    const result = await pending;
    return st.handlers.blinkExpired?.() ? undefined : result;
  }
  let expire: () => void = () => {};
  try {
    const cutoff = new Promise<undefined>((resolve) => {
      expire = () => {
        resolve(undefined);
      };
    });
    if (blink.aborted) expire();
    else blink.addEventListener('abort', expire, { once: true });
    return await Promise.race([pending, cutoff]);
  } finally {
    blink.removeEventListener('abort', expire);
  }
}

async function executePaidStep(
  st: QueueState,
  tool: 'look' | 'move',
  rawArgs: unknown,
  enqueuedAt: number,
): Promise<ToolResponsePayload> {
  const { rest, fields } = splitStepFields(rawArgs ?? {});
  const parsed = (tool === 'look' ? LOOK_ARGS : MOVE_ARGS).safeParse(optionalHypothesis(rest));
  if (!parsed.success) return recordQueueFailure(st, formatToolZodError(parsed.error));
  if (st.turnsUsed >= st.moveLimit) return limitReached(st);
  if (!(await awaitRoundStart(st))) return { text: 'The round has already ended.', isError: true };
  if (st.handlers.blinkExpired?.()) return { text: BLINK_EXPIRED, isError: true };
  const bounced = reviewStep(st, tool, fields, enqueuedAt);
  if (bounced) return bounced;

  let pending: Promise<ToolResponsePayload>;
  if (tool === 'look') {
    const { fov, zoom, ...look } = LOOK_ARGS.parse(optionalHypothesis(rest));
    const effectiveFov = Math.max(10, Math.min(120, fov ?? (zoom ? Math.round(90 / zoom) : 90)));
    pending = st.handlers.executeLook({ ...look, fov: effectiveFov }, st.signal);
  } else {
    pending = st.handlers.executeMove(MOVE_ARGS.parse(optionalHypothesis(rest)), st.signal);
  }
  const res = await cameraReply(st, pending);
  if (st.signal.aborted) return { text: 'The round has already ended.', isError: true };
  if (!res) return { text: BLINK_EXPIRED, isError: true };
  if (res.isError) return recordQueueFailure(st, res.text);
  st.frameDeliveredAt = performance.now();
  st.turnsUsed += 1;
  st.handlers.onTurnsChanged(st.turnsUsed);
  return res;
}

async function executeObserve(st: QueueState, rawArgs: unknown): Promise<ToolResponsePayload> {
  const parsed = observeInputSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) return recordQueueFailure(st, formatToolZodError(parsed.error));
  if (!(await awaitRoundStart(st))) return { text: 'The round has already ended.', isError: true };
  if (st.handlers.blinkExpired?.()) return { text: BLINK_EXPIRED, isError: true };
  if (st.observeResponse) return st.observeResponse;
  const res = await cameraReply(st, st.handlers.executeObserve());
  if (!res) return { text: BLINK_EXPIRED, isError: true };
  if (!res.isError && !st.signal.aborted) {
    st.observed = true;
    st.observeResponse = res;
    st.frameDeliveredAt = performance.now();
  }
  return res;
}

async function executeQueuedTool(
  st: QueueState,
  toolName: string,
  rawArgs: unknown,
  enqueuedAt: number,
): Promise<ToolResponsePayload> {
  if (st.signal.aborted) return { text: 'The round has already ended.', isError: true };
  if (st.finalized) return { text: 'Final guess already submitted.', isError: true };
  if (toolName === 'observe') return executeObserve(st, rawArgs);
  if (toolName === 'final_guess') return executeFinalGuess(st, rawArgs, enqueuedAt);
  if (toolName === 'look') return executePaidStep(st, 'look', rawArgs, enqueuedAt);
  if (toolName === 'move') {
    if (!st.moveEnabled)
      return recordQueueFailure(st, 'Movement (move) is disabled for this match.');
    return executePaidStep(st, 'move', rawArgs, enqueuedAt);
  }
  return recordQueueFailure(st, `Unknown tool: ${toolName}`);
}

function withTime(st: QueueState, response: ToolResponsePayload): ToolResponsePayload {
  const remaining = Math.max(0, Math.floor(st.handlers.getRemainingTimeSec()));
  const urgent = remaining <= 15 && !st.finalized && !st.signal.aborted;
  return {
    ...response,
    // Like the clock, this must reflect the current step even on a cached replay.
    checkpointAllowed:
      st.requireCompleteReasoning &&
      st.correctedStep !== st.turnsUsed &&
      !st.finalized &&
      !st.signal.aborted,
    text: `${response.text}\nTime left: ${remaining} s.${urgent ? ' Submit your best guess immediately via final_guess with a finding for the last frame.' : ''}`,
  };
}

function emitDispatchAudit(
  observer: ((audit: ToolDispatchAudit) => void) | undefined,
  audit: Omit<ToolDispatchAudit, 'result'>,
  result: ToolResponsePayload | undefined,
): void {
  try {
    observer?.({
      ...audit,
      ...(result
        ? {
            result: {
              text: result.text,
              isError: result.isError === true,
              imageCount: result.images?.length ?? 0,
              images: (result.images ?? []).map(({ name, mimeType }) => ({ name, mimeType })),
            },
          }
        : {}),
    });
  } catch {
    // Logging must never change the result of a tool call.
  }
}

function initialState(
  opts: Parameters<typeof createBotToolQueue>[0],
  signal: AbortSignal,
): QueueState {
  return {
    moveLimit: opts.moveLimit,
    moveEnabled: opts.moveEnabled,
    handlers: opts.handlers,
    signal,
    turnsUsed: 0,
    failedCalls: 0,
    roundStartedPromise: null,
    finalized: false,
    requireCompleteReasoning: opts.requireCompleteReasoning ?? false,
    checkpoints: 0,
    observed: false,
    observeResponse: null,
    frameDeliveredAt: 0,
    correctedStep: null,
    closedStep: null,
    findingTurn: null,
    lastWrittenKey: null,
    lastCheckpointKey: null,
    onCorrection: opts.onCorrection,
  };
}

export function createBotToolQueue(opts: {
  moveLimit: number;
  moveEnabled: boolean;
  handlers: BotSessionHandlers;
  requireCompleteReasoning?: boolean;
  nmpz?: boolean;
  onCorrection?: QueueState['onCorrection'];
  onDispatch?: (audit: ToolDispatchAudit) => void;
}): BotToolQueue {
  const ac = new AbortController();
  const st = initialState(opts, ac.signal);
  let tail: Promise<unknown> = Promise.resolve();

  const replay = createPaidReplay(ac.signal, () => st.finalized || !!st.handlers.blinkExpired?.());

  async function dispatch(toolName: string, rawArgs: unknown): Promise<ToolResponsePayload> {
    const startedAt = Date.now();
    const enqueuedAt = performance.now();
    const audit: ToolDispatchAudit = {
      tool: toolName,
      args: rawArgs,
      durationMs: 0,
      checkpointSaved: false,
      disposition: 'refused',
    };
    let result: ToolResponsePayload | undefined;

    function enqueue(args: unknown): Promise<ToolResponsePayload> {
      const next = tail.then(async () => {
        const checkpoints = st.checkpoints;
        try {
          if (opts.nmpz && (toolName === 'look' || toolName === 'move')) {
            return { text: 'Only the shared frame is available in NMPZ.', isError: true };
          }
          return await executeQueuedTool(st, toolName, args, enqueuedAt);
        } finally {
          audit.checkpointSaved = st.checkpoints > checkpoints;
        }
      });
      tail = next.catch(() => undefined);
      return next;
    }

    try {
      const call = replay(toolName, rawArgs, enqueue);
      audit.disposition = call.disposition;
      result = withTime(st, await call.response);
      return result;
    } catch (err) {
      try {
        audit.error = err instanceof Error ? err.message : String(err);
      } catch {
        audit.error = 'Unprintable error';
      }
      throw err;
    } finally {
      audit.durationMs = Date.now() - startedAt;
      emitDispatchAudit(opts.onDispatch, audit, result);
    }
  }

  return {
    dispatch,
    getTurnsUsed: () => st.turnsUsed,
    getFailedCalls: () => st.failedCalls,
    abort: (reason) => {
      if (!ac.signal.aborted) {
        ac.abort(new Error(reason));
      }
    },
  };
}
