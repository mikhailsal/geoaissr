import { expect, spyOn, test } from 'bun:test';
import { translateVision } from '../../shared/i18n/vision.ts';
import * as crypto from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import { createServerLogger } from '../log.ts';
import { ClientFailure } from './api-client/transport.ts';
import { visionExitCode, visionFailureMessage } from './api-client/vision-errors.ts';
import { getHarnessAdapter } from './adapters/index.ts';
import { createBotToolApiServer } from './api.ts';
import sharp from 'sharp';
import { IMAGE_SIZES } from '../../shared/bot-tools.ts';
import { renderVisionDigitsImage, runVisionCheck } from './vision-check.ts';

// Widest and narrowest digit strings the check can draw (randomInt(1000, 10000)).
const SAMPLE_DIGITS = ['1000', '8888', '9999'] as const;

test('the vision check image has the slot image size, so it tests what real rounds send', async () => {
  for (const size of IMAGE_SIZES) {
    for (const digits of SAMPLE_DIGITS) {
      const meta = await sharp(await renderVisionDigitsImage(digits, size)).metadata();
      expect({ size, digits, width: meta.width, height: meta.height }).toEqual({
        size,
        digits,
        width: size,
        height: size,
      });
    }
  }
});

test('the vision check digits are visible at every slot image size', async () => {
  for (const size of IMAGE_SIZES) {
    const stats = await sharp(await renderVisionDigitsImage('9999', size)).stats();
    // A blank canvas has no pixel variation; drawn digits give the red channel a wide spread.
    expect({ size, spread: (stats.channels[0]?.stdev ?? 0) > 10 }).toEqual({ size, spread: true });
  }
});

// protects=vision conclusion and legacy code recognition; fails_when=wrong digits pass or structured conclusion is ignored; why_new=image tests alone do not exercise tool ingress; seam=none; no_claim=controlled executable does not establish model vision.
test('vision check accepts the matching summary, rejects wrong digits', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-vision-tool-'));
  const api = createBotToolApiServer();
  const random = spyOn(
    crypto as unknown as { randomInt: (min: number, max: number) => number },
    'randomInt',
  ).mockReturnValue(1234);
  const adapter = getHarnessAdapter('claude');
  let args: Record<string, unknown> = {};
  const launch = spyOn(adapter, 'buildLaunchSpec').mockImplementation((opts) => ({
    cwd: opts.workDir,
    deliveryMode: 'mcp',
    cmd: [
      process.execPath,
      '-e',
      `
      const r = await fetch(${JSON.stringify(opts.apiUrl)} + '/tool/final_guess', {
        method:'POST', headers:{authorization:'Bearer '+${JSON.stringify(opts.botToken)},'content-type':'application/json'},
        body:${JSON.stringify(JSON.stringify(args))}
      });
      if (!r.ok || (await r.json()).isError) process.exit(1);
    `,
    ],
  }));
  const slot = {
    id: 'bot',
    harness: 'claude',
    model: 'test',
    effort: 'low',
    imageSize: 256,
  } as BotSlotConfig;
  try {
    for (const [body, expected] of [
      [{ lat: 0, lng: 0, summary: '1234' }, true],
      [{ lat: 0, lng: 0, summary: '9999' }, false],
    ] as const) {
      args = body;
      const result = await runVisionCheck({
        runDir: dir,
        childrenFile: path.join(dir, 'children.json'),
        fakeMode: false,
        api,
        slot,
      });
      expect(result.passed).toBe(expected);
    }
  } finally {
    launch.mockRestore();
    random.mockRestore();
    api.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=the vision check of a Detective launches its eyes, on their harness, model and effort; fails_when=the check spawns the brain's harness or model, or the brain's effort; why_new=the existing case checks only a plain slot; seam=none; no_claim=a real CLI sees the digits (the launch spec is a stub that exits at once).
test('the vision check of a Detective runs on the eyes, not on the brain', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-vision-eyes-'));
  const api = createBotToolApiServer();
  const brainAdapter = getHarnessAdapter('claude');
  const eyesAdapter = getHarnessAdapter('codex');
  const brainLaunch = spyOn(brainAdapter, 'buildLaunchSpec');
  const eyesLaunch = spyOn(eyesAdapter, 'buildLaunchSpec').mockImplementation((opts) => ({
    cwd: opts.workDir,
    deliveryMode: 'mcp',
    cmd: [process.execPath, '-e', ''],
  }));
  const slot = {
    id: 'bot',
    harness: 'claude',
    model: 'brain-model',
    effort: 'high',
    imageSize: 256,
    playStyle: 'detective',
    eyes: { harness: 'codex', model: 'eyes-model' },
  } as BotSlotConfig;
  try {
    await runVisionCheck({
      runDir: dir,
      childrenFile: path.join(dir, 'children.json'),
      fakeMode: false,
      api,
      slot,
    });
    expect(brainLaunch).not.toHaveBeenCalled();
    expect(eyesLaunch).toHaveBeenCalledTimes(1);
    expect(eyesLaunch.mock.calls[0]?.[0]).toMatchObject({ model: 'eyes-model', effort: 'low' });
  } finally {
    brainLaunch.mockRestore();
    eyesLaunch.mockRestore();
    api.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

interface NativeTrial {
  observe: boolean;
  summary: string;
  checkpoint?: boolean;
  retry?: boolean;
  fail?: boolean;
}

/** A loopback-only native tool caller. No model request or provider credentials. */
function nativeScript(trial: NativeTrial): string {
  return `
    if (process.env.GEO_VISION_CLI_SECRET !== undefined) process.exit(3);
    const { apiUrl, botToken } = JSON.parse(await Bun.stdin.text());
    async function call(tool, args) {
      const res = await fetch(apiUrl + '/tool/' + tool, {
        method: 'POST', headers: { authorization: 'Bearer ' + botToken, 'content-type': 'application/json' },
        body: JSON.stringify(args),
      });
      return res.json();
    }
    const trial = ${JSON.stringify(trial)};
    if (trial.observe) {
      const view = await call('observe', {});
      if (view.images?.[0]?.mimeType !== 'image/jpeg' || !view.images[0].base64) process.exit(2);
    }
    const final = {lat: 0, lng: 0, summary: trial.summary};
    if (!trial.checkpoint) final.finding = 'Code in the image';
    await call('final_guess', final);
    if (trial.retry) await call('final_guess', final);
    if (trial.fail) {
      console.log(JSON.stringify({type: 'api_usage_start'}));
      console.log(JSON.stringify({type: 'api_usage', inputTokens: 7, outputTokens: 3, cachedInputTokens: 0, costUsd: 1}));
      console.log(JSON.stringify({type: 'api_usage_start'}));
      console.error('private fixture diagnostic');
      process.exit(1);
    }
  `;
}

function assertInterruptedProbe(record: unknown, slot: BotSlotConfig) {
  // The final failing trial exited after starting a second billable request.
  expect(record).toEqual([
    'harness_usage',
    {
      scope: 'vision',
      harness: 'api',
      slotId: slot.id,
      model: slot.model,
      passed: false,
      tokenUsage: null,
      costUsd: null,
    },
  ]);
}

test('API vision requires JPEG observation, valid native final, matching code prefix and clean exit', async () => {
  const runDir = mkdtempSync(path.join(tmpdir(), 'geo-vision-native-'));
  const api = createBotToolApiServer();
  const random = spyOn(
    crypto as unknown as { randomInt: (min: number, max: number) => number },
    'randomInt',
  ).mockReturnValue(1234);
  const good = { observe: true, summary: '1234 — code' };
  let trial: NativeTrial = good;
  const launch = spyOn(getHarnessAdapter('api'), 'buildLaunchSpec').mockImplementation((opts) => {
    expect(opts.vision).toBe(true);
    expect(opts.prompt).not.toContain('1234');
    return {
      cwd: opts.workDir,
      deliveryMode: 'mcp',
      cmd: [process.execPath, '--no-env-file', '-e', nativeScript(trial)],
      stdinText: JSON.stringify({ apiUrl: opts.apiUrl, botToken: opts.botToken }),
    };
  });
  const slot = {
    id: 'api-bot',
    harness: 'api',
    model: 'fixture',
    effort: 'low',
    imageSize: 256,
  } as BotSlotConfig;
  const logger = createServerLogger(runDir);
  const logs = spyOn(logger, 'log');
  const opts = {
    slot,
    logger,
    api,
    runDir,
    childrenFile: path.join(runDir, 'children.json'),
    fakeMode: false,
  };
  try {
    expect((await runVisionCheck({ ...opts, fakeMode: true })).passed).toBe(false);
    expect(launch).not.toHaveBeenCalled();
    for (const invalid of [
      { ...good, observe: false },
      { ...good, checkpoint: true },
      { ...good, checkpoint: true, retry: true },
      { ...good, summary: '9999 or 1234' },
      { ...good, summary: '12345' },
      { ...good, fail: true },
    ]) {
      trial = invalid;
      const result = await runVisionCheck(opts);
      expect(result.passed).toBe(false);
      expect(result.message).not.toContain('private fixture diagnostic');
      expect(result.message).not.toContain('1234');
      if ('fail' in invalid) expect(result.message).toContain('crashed');
      else if (trial.summary === '9999 or 1234') expect(result.message).toContain('wrong code');
      else expect(result.message).toContain('final_guess');
    }
    assertInterruptedProbe(logs.mock.calls.at(-1), slot);
    trial = good;
    // A CLI-only variable would survive the ordinary sanitized environment.
    const previous = process.env.GEO_VISION_CLI_SECRET;
    try {
      process.env.GEO_VISION_CLI_SECRET = 'fixture';
      expect((await runVisionCheck(opts)).passed).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.GEO_VISION_CLI_SECRET;
      else process.env.GEO_VISION_CLI_SECRET = previous;
    }
  } finally {
    logs.mockRestore();
    launch.mockRestore();
    random.mockRestore();
    api.close();
    rmSync(runDir, { recursive: true, force: true });
  }
});

test('API vision exit codes carry only known failures, not arbitrary exception text', () => {
  for (const [reason, status, fragment] of [
    ['launch', 40, 'start'],
    ['provider', 41, 'rejected the request'],
    ['timeout', 42, 'did not respond in time'],
    ['limited', 43, '429'],
    ['relay', 44, 'confirmation from the game'],
    ['frame', 45, 'JPEG'],
    ['context', 46, 'context'],
    ['calls', 47, 'tool calls'],
    ['end', 48, 'time or step limit'],
  ] as const) {
    const failure = new ClientFailure(reason);
    expect(visionExitCode(failure)).toBe(status);
    expect(visionFailureMessage(status)).toContain(fragment);
    expect(visionExitCode(new Error(failure.message))).toBe(1);
  }
  expect(visionFailureMessage(null)).toContain('crashed');
  expect(visionFailureMessage(99)).toBe(visionFailureMessage(1));
});

test('API vision reports a rejected loopback request without exposing provider diagnostics', async () => {
  const runDir = mkdtempSync(path.join(tmpdir(), 'geo-vision-rejected-'));
  const api = createBotToolApiServer();
  const provider = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response('private fixture diagnostic', { status: 403 }),
  });
  const launch = spyOn(getHarnessAdapter('api'), 'buildLaunchSpec').mockImplementation((opts) => ({
    cwd: opts.workDir,
    deliveryMode: 'mcp',
    cmd: [process.execPath, '--no-env-file', `${import.meta.dir}/api-client/main.ts`],
    stdinText: JSON.stringify({
      baseUrl: provider.url.href,
      key: 'fixture',
      model: 'fixture',
      apiUrl: opts.apiUrl,
      botToken: opts.botToken,
      prompt: opts.prompt,
      moveEnabled: false,
      nmpz: false,
      vision: true,
    }),
  }));
  try {
    const result = await runVisionCheck({
      runDir,
      childrenFile: path.join(runDir, 'children.json'),
      fakeMode: false,
      api,
      slot: {
        id: 'api-bot',
        harness: 'api',
        model: 'fixture',
        effort: 'low',
        imageSize: 256,
      } as BotSlotConfig,
    });
    expect(result.passed).toBe(false);
    expect(result.message).toBe(
      'The AI service is unavailable, rejected the request or returned an invalid response.',
    );
  } finally {
    launch.mockRestore();
    await provider.stop(true);
    api.close();
    rmSync(runDir, { recursive: true, force: true });
  }
});

test('vision localization matches only generated templates and keeps CLI details verbatim', () => {
  const failure = 'The harness could not read code 9999';
  const detail = ': Vision confirmed (1234): [redacted]';
  for (const message of ['Vision confirmed (9999)', 'Code 9999 recognized (fake)', failure]) {
    const localized = translateVision(message);
    expect(localized).toContain('9999');
    expect(localized).not.toBe(message);
    expect(translateVision(`note: ${message}`)).toBeUndefined();
    expect(translateVision(`${message}!`)).toBeUndefined();
    expect(translateVision(message.replace('9999', '0999'))).toBeUndefined();
  }
  expect(translateVision(failure + detail)).toBe(String(translateVision(failure)) + detail);
  expect(translateVision(`${failure}: line one\nline two`)).toBeUndefined();
});
