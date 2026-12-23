import { randomInt } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { finalGuessInputSchema, type BotImageSize } from '../../shared/bot-tools.ts';
import { apiRoleProblem, visionSubject } from '../../shared/play-style.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import { joinUnder } from '../paths.ts';
import { redactSecrets } from '../errors.ts';
import { formatStderrTail, type ServerLogger } from '../log.ts';
import { spawnManaged, type ManagedProcess } from '../proc/spawn.ts';
import { getHarnessAdapter } from './adapters/index.ts';
import { buildSanitizedChildEnv } from './adapters/shared.ts';
import type { BotToolApiServer } from './api.ts';
import { logBotDiagnostic } from './diagnostics.ts';
import { createUsageParser } from './usage.ts';
import { buildVisionCheckPrompt } from './prompt.ts';
import { createBotToolQueue, type ToolDispatchAudit } from './queue.ts';

// The digits layout is tuned on a 400 px canvas. Other slot sizes scale it linearly, so the check
// sends the same image size (and the same relative text size) a real round would send.
const VISION_REFERENCE_SIZE = 400;

export async function renderVisionDigitsImage(digits: string, size: BotImageSize): Promise<Buffer> {
  const scale = size / VISION_REFERENCE_SIZE;
  const fontLat = path.resolve(
    import.meta.dir,
    '../../node_modules/@fontsource-variable/onest/files/onest-latin-wght-normal.woff2',
  );
  const txt = await sharp({
    text: {
      text: `<span foreground="#FFD23F" size="56000">${digits}</span>`,
      fontfile: fontLat,
      rgba: true,
      dpi: Math.round(150 * scale),
    },
  })
    .png()
    .toBuffer();
  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: 27, g: 30, b: 35, alpha: 1 },
    },
  })
    .composite([{ input: txt, left: Math.round(80 * scale), top: Math.round(140 * scale) }])
    .jpeg({ quality: 85 })
    .toBuffer();
}

interface VisionState {
  native: boolean;
  observed: boolean;
  sawDigits: boolean;
}

/** The game queue may save incomplete guesses and even forgive missing fields on retry.
 * For API admission, require the full advertised tool schema and a successful final response. */
function recordNativeTool(state: VisionState, digits: string, audit: ToolDispatchAudit): void {
  if (!audit.result || audit.result.isError) return;
  if (audit.tool === 'observe') {
    state.observed =
      audit.result.imageCount === 1 && audit.result.images[0]?.mimeType === 'image/jpeg';
  }
  if (audit.tool !== 'final_guess' || !state.observed || !audit.checkpointSaved) return;
  const final = finalGuessInputSchema.safeParse(audit.args);
  if (!final.success) return;
  const { lat, lng, summary } = final.data;
  state.sawDigits = lat === 0 && lng === 0 && /^\d{4}(?!\d)/.exec(summary)?.[0] === digits;
}

function buildVisionQueue(digits: string, visionState: VisionState, size: BotImageSize) {
  return createBotToolQueue({
    moveLimit: 0,
    moveEnabled: false,
    requireCompleteReasoning: visionState.native,
    onDispatch: (audit) => {
      if (visionState.native) recordNativeTool(visionState, digits, audit);
    },
    handlers: {
      waitObserveRelease: () => Promise.resolve(),
      executeObserve: async () => {
        const buf = await renderVisionDigitsImage(digits, size);
        return {
          text: 'Тестовое изображение с 4-значным кодом.',
          images: [{ name: 'vision.jpg', base64: buf.toString('base64'), mimeType: 'image/jpeg' }],
        };
      },
      executeLook: () => Promise.resolve({ text: 'Недоступно в проверке зрения', isError: true }),
      executeMove: () => Promise.resolve({ text: 'Недоступно в проверке зрения', isError: true }),
      onGuess: (g) => {
        if (visionState.native) return;
        if ([g.explanation, g.summary].some((text) => text?.includes(digits))) {
          visionState.sawDigits = true;
        }
      },
      onTurnsChanged: () => undefined,
      getRemainingTimeSec: () => 45,
    },
  });
}

/** Shows the host why a vision check failed: the CLI's last stderr line, with keys redacted. */
export function withCliError(message: string, stderr: string, botToken = ''): string {
  const last = formatStderrTail(stderr, 1)[0]?.trim();
  if (!last) return message;
  const clipped = last.length > 160 ? `${last.slice(0, 157)}...` : last;
  const keys = [
    process.env.GOOGLE_MAPS_BROWSER_KEY ?? '',
    process.env.GOOGLE_MAPS_SERVER_KEY ?? '',
    process.env.GOOGLE_API_KEY ?? '',
  ].filter(Boolean);
  return `${message}: ${redactSecrets(clipped, keys, botToken ? [botToken] : [])}`;
}

async function waitForVisionExitOrAbort(
  procExited: ManagedProcess['exited'],
  signal?: AbortSignal,
): Promise<boolean> {
  let abortListener: (() => void) | undefined;
  let resolveWait: () => void = () => undefined;
  const waitDone = new Promise<void>((resolve) => {
    resolveWait = resolve;
  });
  const timer = setTimeout(() => {
    resolveWait();
  }, 60_000);
  try {
    if (signal) {
      abortListener = () => {
        resolveWait();
      };
      signal.addEventListener('abort', abortListener, { once: true });
    }
    const exit = await Promise.race([procExited, waitDone]);
    return exit?.code === 0 && exit.signal === null;
  } finally {
    clearTimeout(timer);
    if (abortListener && signal) {
      signal.removeEventListener('abort', abortListener);
    }
  }
}

function visionResult(
  state: VisionState,
  digits: string,
  cleanExit: boolean,
  signal: AbortSignal | undefined,
  cliFailure: () => string,
): { passed: boolean; message: string } {
  const aborted = signal?.aborted === true;
  if (state.native) {
    const passed = state.sawDigits && cleanExit && !aborted;
    if (aborted) return { passed, message: 'Проверка зрения отменена' };
    return {
      passed,
      message: passed
        ? 'Модель прочитала код и вызвала инструменты.'
        : 'Модель не прошла проверку зрения и вызова инструментов.',
    };
  }
  if (state.sawDigits) return { passed: true, message: `Зрение подтверждено (${digits})` };
  return { passed: false, message: aborted ? 'Проверка зрения отменена' : cliFailure() };
}

function logVisionUsage(
  logger: ServerLogger | undefined,
  slot: BotSlotConfig,
  parser: ReturnType<typeof createUsageParser>,
  passed: boolean,
): void {
  // A probe has no round identity. Keep its bill out of match accounting and player replies.
  const tokenUsage = parser.finish() ?? null;
  logBotDiagnostic(logger, 'harness_usage', {
    scope: 'vision',
    harness: 'api',
    slotId: slot.id,
    model: slot.model,
    passed,
    tokenUsage,
    costUsd: parser.getCostUsd() ?? null,
  });
}

export async function runVisionCheck(opts: {
  runDir: string;
  childrenFile: string;
  fakeMode: boolean;
  api: BotToolApiServer;
  slot: BotSlotConfig;
  logger?: ServerLogger;
  signal?: AbortSignal;
}): Promise<{ passed: boolean; elapsedMs: number; message: string }> {
  const t0 = Date.now();
  const problem = apiRoleProblem(opts.slot);
  if (problem) return { passed: false, elapsedMs: 0, message: problem };
  const native = opts.slot.harness === 'api';
  if (opts.fakeMode && native) {
    return { passed: false, elapsedMs: 0, message: 'В тестовой игре модели API недоступны.' };
  }
  const digits = String(randomInt(1000, 10000));
  if (opts.fakeMode) {
    return { passed: true, elapsedMs: 15, message: `Код ${digits} распознан (fake)` };
  }
  if (opts.signal?.aborted) {
    return { passed: false, elapsedMs: 0, message: 'Проверка зрения отменена' };
  }
  const workDir = joinUnder(opts.runDir, `vision-${opts.slot.id}-${t0}`);
  const visionState = { native, observed: false, sawDigits: false };
  // A Detective sees through its eyes: their harness, model and effort are what is checked.
  const subject = visionSubject(opts.slot);
  const adapter = getHarnessAdapter(subject.harness);
  const q = buildVisionQueue(digits, visionState, opts.slot.imageSize);
  const token = opts.api.registerBot(q);
  // Everything after registerBot sits in the try so a failed spawn still releases token and dir.
  try {
    mkdirSync(workDir, { recursive: true });
    const spec = adapter.buildLaunchSpec({
      workDir,
      model: subject.model,
      effort: subject.effort,
      prompt: buildVisionCheckPrompt(adapter.deliveryMode, opts.slot.imageSize),
      apiUrl: opts.api.baseUrl,
      botToken: token,
      moveEnabled: false,
      vision: true,
    });
    const parser = native ? createUsageParser('api') : undefined;
    const proc = spawnManaged({
      onStdoutChunk: parser?.push,
      cmd: spec.cmd,
      cwd: spec.cwd,
      env: native ? {} : buildSanitizedChildEnv(),
      stdinText: spec.stdinText,
      kind: 'bot-vision',
      childrenFile: opts.childrenFile,
    });
    const cleanExit = await waitForVisionExitOrAbort(proc.exited, opts.signal);
    await proc.stop(500);
    if (parser) await proc.drained;
    const result = visionResult(visionState, digits, cleanExit, opts.signal, () =>
      withCliError(`Харнесс не считал код ${digits}`, proc.getStderr(), token),
    );
    if (parser) logVisionUsage(opts.logger, opts.slot, parser, result.passed);
    return { ...result, elapsedMs: Date.now() - t0 };
  } finally {
    q.abort('vision_check_done');
    opts.api.unregisterBot(token);
    rmSync(workDir, { recursive: true, force: true });
  }
}
