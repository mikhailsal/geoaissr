import type { BotCostEstimate, BotTokenUsage } from '../../shared/bot-results.ts';
import type { EngineEvent } from '../engine/types.ts';
import type { BotImageService } from '../images/bot-image-service.ts';
import type { LocationService } from '../location.ts';
import type { ServerLogger } from '../log.ts';
import { createBotToolApiServer, type BotToolApiServer } from './api.ts';
import { logBotDiagnostic } from './diagnostics.ts';
import type { CustomBotLaunchBuilder } from './process.ts';
import { dispatchLaunchFailure, launchBotProcess, stopBotHandle } from './runner-launch.ts';
import { createRoundRunner, type RoundLaunch } from './runner-rounds.ts';
import type { BotRunner, RunnerCtx } from './runner-types.ts';
import { runVisionCheck } from './vision-check.ts';

export type { BotRunner } from './runner-types.ts';

function launchSlot(
  ctx: RunnerCtx,
  { matchId, gen, roundNumber, target, moveEnabled, replyLanguage, styleFallbacks }: RoundLaunch,
  slot: RoundLaunch['bots'][number],
): void {
  const params = { matchId, gen, roundNumber, target, slot, moveEnabled, replyLanguage };
  const reason = styleFallbacks?.[slot.id];
  if (reason) {
    logBotDiagnostic(ctx.logger, 'bot_style_fallback', {
      matchId,
      gen,
      roundNumber,
      slotId: slot.id,
      harness: slot.harness,
      requested: 'detective',
      played: 'intuit',
      reason,
    });
  }
  try {
    launchBotProcess(ctx, params);
  } catch (err) {
    // One bot failing to launch (e.g. disk full) must not block the others.
    dispatchLaunchFailure(ctx, params, err);
  }
}

const closedVisionCheck = () =>
  Promise.resolve({ passed: false, elapsedMs: 0, message: 'The server is shutting down' });

/** Runs one vision check and tracks it so `close()` can abort and await it. */
function startVisionCheck(
  ctx: RunnerCtx,
  slot: Parameters<BotRunner['runVisionCheck']>[0],
): ReturnType<BotRunner['runVisionCheck']> {
  const ac = new AbortController();
  const promise = runVisionCheck({
    runDir: ctx.runDir,
    childrenFile: ctx.childrenFile,
    fakeMode: ctx.fakeMode,
    api: ctx.api,
    logger: ctx.logger,
    slot,
    signal: ac.signal,
  }).finally(() => {
    ctx.activeVisionChecks.delete(ac);
  });
  ctx.activeVisionChecks.set(ac, promise);
  return promise;
}

export function createBotRunner(opts: {
  api?: BotToolApiServer;
  runDir: string;
  childrenFile: string;
  fakeMode: boolean;
  fakeStepDelayMs?: number;
  imageService: BotImageService;
  locationService: LocationService;
  dispatch: (event: EngineEvent) => void;
  logger?: ServerLogger;
  buildCustomLaunchSpec?: CustomBotLaunchBuilder;
  estimateCost?: (model: string, usage: BotTokenUsage) => Promise<BotCostEstimate>;
}): BotRunner {
  const ctx: RunnerCtx = {
    ...opts,
    api: opts.api ?? createBotToolApiServer(),
    activeHandles: new Map(),
    activeVisionChecks: new Map(),
  };

  let closed = false;
  return {
    ...createRoundRunner({
      activeHandles: ctx.activeHandles,
      isClosed: () => closed,
      launch: (round, slot) => {
        launchSlot(ctx, round, slot);
      },
      stop: (handle, reason) => stopBotHandle(ctx, handle, reason),
    }),
    runVisionCheck: (slot) => (closed ? closedVisionCheck() : startVisionCheck(ctx, slot)),
    getApiBaseUrl: () => ctx.api.baseUrl,
    async close() {
      closed = true;
      for (const ac of ctx.activeVisionChecks.keys()) {
        ac.abort();
      }
      await Promise.allSettled([this.stopAll('runner_closed'), ...ctx.activeVisionChecks.values()]);
      ctx.api.close();
    },
  };
}

export type { CustomBotLaunchBuilder } from './process.ts';
