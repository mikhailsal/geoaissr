import { mkdirSync } from 'node:fs';
import { apiStartProblem } from '../../shared/api-opponents.ts';
import { joinUnder } from '../paths.ts';
import { getHarnessAdapter } from './adapters/index.ts';
import { apiCatalogEntry } from './api-catalog/index.ts';
import { launchDetectiveBot } from './detective/launch.ts';
import { logBotDiagnostic } from './diagnostics.ts';
import { startMonitoredFakeBot } from './fake-bot.ts';
import { createMoveTracker } from './move.ts';
import {
  cleanupBotHandle,
  createGatePair,
  dispatchBotLaunchFailure,
  spawnAndMonitorBotProcess,
  type ActiveBotHandle,
} from './process.ts';
import { buildBotRoundPrompt } from './prompt.ts';
import { createBotToolQueue, type BotToolQueue } from './queue.ts';
import { buildRoundHandlers } from './runner-handlers.ts';
import { describePlayAreaRu, type RoundBotParams, type RunnerCtx } from './runner-types.ts';

function startBotExecution(
  ctx: RunnerCtx,
  params: RoundBotParams,
  handle: ActiveBotHandle,
  gate: ReturnType<typeof createGatePair>,
  didSubmitGuess: () => boolean,
): void {
  const { matchId, gen, roundNumber, target, slot, moveEnabled } = params;
  if (ctx.fakeMode && !ctx.buildCustomLaunchSpec) {
    startMonitoredFakeBot({
      matchId,
      gen,
      roundNumber,
      slot,
      target,
      moveEnabled,
      imageService: ctx.imageService,
      observePromise: gate.waitOnce(),
      blinkExpired: gate.blinkExpired,
      dispatch: ctx.dispatch,
      stepDelayMs: ctx.fakeStepDelayMs ?? 250,
      api: ctx.api,
      activeHandles: ctx.activeHandles,
      handle,
      logger: ctx.logger,
    });
    return;
  }
  // The daily catalog can change between match start and a later round.
  if (slot.harness === 'api' && !ctx.buildCustomLaunchSpec) {
    const entry = apiCatalogEntry();
    const problem = apiStartProblem(slot, entry ? [entry] : []);
    if (problem) throw new Error(problem);
  }
  const adapter = getHarnessAdapter(slot.harness);
  const prompt = buildBotRoundPrompt({
    botName: slot.name,
    replyLanguage: params.replyLanguage,
    regionLabelRu: describePlayAreaRu(target),
    moveEnabled,
    moveLimit: slot.moveLimit,
    nmpz: !!target.nmpzFrame,
    budgetSec: slot.budgetSec,
    personalityPreset: slot.personalityPreset,
    personalityText: slot.personalityText,
    deliveryMode: adapter.deliveryMode,
    apiDelivery: slot.harness === 'api',
  });
  spawnAndMonitorBotProcess({
    childrenFile: ctx.childrenFile,
    api: ctx.api,
    activeHandles: ctx.activeHandles,
    handle,
    slot,
    target,
    roundNumber,
    moveEnabled,
    prompt,
    didSubmitGuess,
    dispatch: ctx.dispatch,
    logger: ctx.logger,
    buildCustomLaunchSpec: ctx.buildCustomLaunchSpec,
    estimateCost: ctx.estimateCost,
  });
}

/** Structured log lines for every tool call and every journal correction of one bot. */
function queueDiagnostics(
  ctx: RunnerCtx,
  params: RoundBotParams,
): Pick<Parameters<typeof createBotToolQueue>[0], 'onCorrection' | 'onDispatch'> {
  const { matchId, gen, roundNumber, slot } = params;
  const ids = { matchId, gen, roundNumber, slotId: slot.id };
  return {
    onCorrection: (info) => {
      logBotDiagnostic(ctx.logger, 'bot_journal_correction', {
        ...ids,
        harness: slot.harness,
        ...info,
      });
    },
    onDispatch: (audit) => {
      logBotDiagnostic(ctx.logger, 'bot_tool_call', {
        ...ids,
        ...audit,
        ok: audit.result ? !audit.result.isError : false,
      });
    },
  };
}

export function launchBotProcess(ctx: RunnerCtx, params: RoundBotParams): void {
  const { matchId, gen, roundNumber, target, slot, moveEnabled } = params;
  // The engine resolved the style for this round: a Detective runs two processes of its own.
  if (slot.playStyle === 'detective') {
    try {
      launchDetectiveBot(ctx, params, (prev) => void stopBotHandle(ctx, prev, 'superseded'));
    } catch (err) {
      dispatchLaunchFailure(ctx, params, err);
    }
    return;
  }
  const workDir = joinUnder(ctx.runDir, matchId, `r${roundNumber}-g${gen}`, slot.id);
  mkdirSync(workDir, { recursive: true });
  const tracker = createMoveTracker({
    initial: target,
    moveEnabled,
    fakeMode: ctx.fakeMode,
    locationService: ctx.locationService,
  });

  const roundRef: { startedAt: number; submittedGuess: boolean; deadlineAt: number | null } = {
    startedAt: Date.now(),
    submittedGuess: false,
    deadlineAt: null,
  };
  const gate = createGatePair();
  const queueState: { instance: BotToolQueue | null } = { instance: null };
  const queue = createBotToolQueue({
    moveLimit: slot.moveLimit,
    moveEnabled,
    requireCompleteReasoning: true,
    nmpz: !!target.nmpzFrame,
    ...queueDiagnostics(ctx, params),
    handlers: buildRoundHandlers(ctx, params, {
      tracker,
      waitObserveRelease: gate.waitObserveRelease,
      blinkExpired: gate.blinkExpired,
      blinkSignal: gate.blinkSignal,
      getTurnsUsed: () => queueState.instance?.getTurnsUsed() ?? 0,
      getStartedAt: () => roundRef.startedAt,
      getRoundDeadlineAt: () => roundRef.deadlineAt,
      onSubmittedGuess: () => {
        roundRef.submittedGuess = true;
      },
    }),
  });
  queueState.instance = queue;

  const token = ctx.api.registerBot(queue);
  const handle: ActiveBotHandle = {
    matchId,
    gen,
    roundNumber,
    slotId: slot.id,
    workDir,
    token,
    abortQueue: (reason) => {
      queue.abort(reason);
    },
    stopped: false,
    releaseObserve: gate.releaseObserve,
    setStartedAt: (ms) => {
      roundRef.startedAt = ms;
    },
    setRoundDeadline: (ms) => {
      roundRef.deadlineAt = ms;
    },
  };
  const prev = ctx.activeHandles.get(slot.id);
  if (prev) {
    void stopBotHandle(ctx, prev, 'superseded');
  }
  ctx.activeHandles.set(slot.id, handle);
  try {
    startBotExecution(ctx, params, handle, gate, () => roundRef.submittedGuess);
  } catch (err) {
    cleanupBotHandle(ctx.api, ctx.activeHandles, handle);
    dispatchLaunchFailure(ctx, params, err, handle.token);
  }
}
export function dispatchLaunchFailure(
  ctx: RunnerCtx,
  params: RoundBotParams,
  err: unknown,
  token?: string,
): void {
  dispatchBotLaunchFailure({
    dispatch: ctx.dispatch,
    matchId: params.matchId,
    gen: params.gen,
    roundNumber: params.roundNumber,
    botId: params.slot.id,
    token,
    err,
    logger: ctx.logger,
  });
}

export async function stopBotHandle(
  ctx: RunnerCtx,
  h: ActiveBotHandle,
  reason: string,
): Promise<void> {
  h.stopped = true;
  h.abortQueue(reason);
  // Swallow stop failures: callers fire-and-forget this, and cleanup must still run.
  const procs = [...(h.proc ? [h.proc] : []), ...(h.extraProcs ?? [])];
  await Promise.all(procs.map((proc) => proc.stop(500).catch(() => undefined)));
  cleanupBotHandle(ctx.api, ctx.activeHandles, h);
}
