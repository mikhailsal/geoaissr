import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import { makeRoom, makeSettings, makeTarget } from '../engine/reduce-test-fixtures.ts';
import { createRoomShell } from '../engine/shell.ts';
import type { EngineEvent } from '../engine/types.ts';
import { createThumbStore } from '../http/thumbs.ts';
import { createBotImageService } from '../images/bot-image-service.ts';
import { createFakeLocationService } from '../location.ts';
import { createServerLogger, type ServerLogger } from '../log.ts';
import { createQuotaManager } from '../storage/quota.ts';
import type { ActiveBotHandle } from './process.ts';
import { createRoundRunner } from './runner-rounds.ts';
import { createBotRunner } from './runner.ts';

function makeSlot(id: string): BotSlotConfig {
  return {
    id,
    name: id,
    color: 'p-3',
    enabled: true,
    harness: 'claude',
    model: 'haiku',
    effort: 'low',
    moveLimit: 2,
    imageSize: 256,
    budgetSec: 60,
    difficultyPreset: 'amateur',
    personalityPreset: 'neutral',
    personalityText: '',
  };
}

async function withRunner(
  runDir: (dir: string) => string,
  fn: (runner: ReturnType<typeof createBotRunner>, events: EngineEvent[]) => Promise<void>,
): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-runner-'));
  const events: EngineEvent[] = [];
  const runner = createBotRunner({
    runDir: runDir(dir),
    childrenFile: path.join(dir, 'children.json'),
    fakeMode: true,
    fakeStepDelayMs: 5,
    imageService: createBotImageService({
      serverKey: null,
      fakeMode: true,
      quotaManager: createQuotaManager(path.join(dir, 'quota.json')),
      thumbStore: createThumbStore(),
    }),
    locationService: createFakeLocationService(),
    dispatch: (e) => events.push(e),
  });
  try {
    await fn(runner, events);
  } finally {
    await runner.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function roundParams() {
  const target = await createFakeLocationService().prepareRoundLocation({
    map: 'standard',
    region: 'world',
    excludeCountryIds: [],
  });
  return { matchId: 'm1', gen: 1, roundNumber: 1, target, moveEnabled: true };
}

test('a bot whose work dir cannot be created fails alone; the other bots still get a verdict', async () => {
  await withRunner(
    (dir) => {
      const blocker = path.join(dir, 'run-is-a-file');
      writeFileSync(blocker, 'x');
      return blocker;
    },
    async (runner, events) => {
      runner.startRoundBots({ ...(await roundParams()), bots: [makeSlot('b1'), makeSlot('b2')] });
      const finished = events.filter(
        (e): e is Extract<EngineEvent, { type: 'bot_finished' }> => e.type === 'bot_finished',
      );
      expect(finished.map((e) => e.botId)).toEqual(['b1', 'b2']);
      expect(finished.every((e) => e.aborted)).toBe(true);
    },
  );
});

test('a closed runner launches no bots and no vision checks', async () => {
  await withRunner(
    (dir) => path.join(dir, 'run'),
    async (runner, events) => {
      await runner.close();
      runner.startRoundBots({ ...(await roundParams()), bots: [makeSlot('b1')] });
      await Bun.sleep(50);
      expect(events).toEqual([]);
      const vision = await runner.runVisionCheck(makeSlot('b1'));
      expect(vision.passed).toBe(false);
    },
  );
});

// protects=runner look/move metadata and real image request fov; fails_when=effective fov, normalized parameters or hypotheses are dropped; why_new=queue mocks do not exercise runner and image boundaries; seam=none; no_claim=mock fetch does not prove Google rendering.
test('runner records paid tool parameters and requests effective fov', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-runner-views-'));
  const events: EngineEvent[] = [];
  const urls: string[] = [];
  const sharp = (await import('sharp')).default;
  const image = await sharp({
    create: { width: 640, height: 640, channels: 3, background: 'grey' },
  })
    .jpeg()
    .toBuffer();
  const imageService = createBotImageService({
    serverKey: 'test',
    fakeMode: false,
    quotaManager: createQuotaManager(path.join(dir, 'quota.json')),
    thumbStore: createThumbStore(),
    fetchImpl: (url) => {
      urls.push(url);
      return Promise.resolve(new Response(new Uint8Array(image)));
    },
  });
  const logger = createServerLogger(path.join(dir, 'logs'));
  logger.registerSecrets(['secret-clue']);
  const runner = createBotRunner({
    runDir: path.join(dir, 'run'),
    childrenFile: path.join(dir, 'children.json'),
    fakeMode: true,
    logger,
    imageService,
    locationService: createFakeLocationService(),
    dispatch: (event) => events.push(event),
    buildCustomLaunchSpec: ({ workDir, apiUrl, botToken }) => ({
      cwd: workDir,
      cmd: [
        process.execPath,
        '-e',
        `
        const base = ${JSON.stringify(apiUrl)}, token = ${JSON.stringify(botToken)};
        async function call(name, body) {
          const response = await fetch(base + '/tool/' + name, {method:'POST', headers:{authorization:'Bearer '+token,'content-type':'application/json'}, body:JSON.stringify(body)});
          if ((await response.json()).isError) process.exit(1);
        }
        await call('look', {heading:359.6,pitch:4.6,zoom:3,hypothesis:'Checking the sign',current_guess:{lat:1,lng:2}});
        await call('move', {heading:90.4,hypothesis:'Checking the road',current_guess:{lat:1,lng:2}});
        await fetch(base + '/tool/final_guess', {method:'POST', headers:{authorization:'Bearer '+token,'content-type':'application/json'}, body:JSON.stringify({lat:1,lng:2,finding:'secret-clue',base64:'PRIVATE_IMAGE_DATA'})});
        await call('final_guess', {lat:1,lng:2,finding:'Test clue',summary:'Test'});
      `,
      ],
    }),
  });
  try {
    runner.startRoundBots({ ...(await roundParams()), bots: [makeSlot('b1')] });
    runner.releaseObserve('m1', 1, 1);
    const deadline = Date.now() + 5000;
    while (!events.some((event) => event.type === 'bot_finished') && Date.now() < deadline)
      await Bun.sleep(10);
    expect(events.find((event) => event.type === 'bot_finished')).toMatchObject({ aborted: false });
    assertPaidToolThumbs(events);
    const lookUrl = new URL(urls[0] ?? 'http://invalid');
    expect(lookUrl.searchParams.get('heading')).toBe('0');
    expect(lookUrl.searchParams.get('pitch')).toBe('5');
    expect(lookUrl.searchParams.get('fov')).toBe('30');
    assertToolAudit(logger);
  } finally {
    await runner.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

function assertPaidToolThumbs(events: EngineEvent[]): void {
  const thumbs = events
    .filter((event) => event.type === 'bot_thumb_added')
    .map((event) => event.thumb);
  expect(thumbs).toMatchObject([
    {
      action: 'look',
      turn: 1,
      params: { heading: 0, pitch: 5, fov: 30 },
      hypothesis: 'Checking the sign',
    },
    {
      action: 'move',
      turn: 2,
      params: { heading: 90, step: 1 },
      hypothesis: 'Checking the road',
    },
  ]);
}

function assertToolAudit(logger: ServerLogger): void {
  const logText = readFileSync(
    path.join(logger.getLogsDir(), `${new Date().toISOString().slice(0, 10)}.jsonl`),
    'utf8',
  );
  expect(logText).not.toContain('secret-clue');
  expect(logText).not.toContain('PRIVATE_IMAGE_DATA');
  const records = logText
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { event: string; data: Record<string, unknown> });
  const calls = records.filter((record) => record.event === 'bot_tool_call');
  expect(calls).toHaveLength(4);
  expect(calls[2]?.data).toMatchObject({
    matchId: 'm1',
    gen: 1,
    roundNumber: 1,
    slotId: 'b1',
    tool: 'final_guess',
    checkpointSaved: true,
    ok: false,
    result: { isError: true },
    args: { finding: '[REDACTED]' },
  });
}

test('a slot set to Detective that plays Intuit leaves one log record with the reason', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-runner-'));
  const logger = createServerLogger(path.join(dir, 'logs'));
  const events: EngineEvent[] = [];
  const runner = createBotRunner({
    runDir: path.join(dir, 'run'),
    childrenFile: path.join(dir, 'children.json'),
    fakeMode: true,
    fakeStepDelayMs: 5,
    logger,
    imageService: createBotImageService({
      serverKey: null,
      fakeMode: true,
      quotaManager: createQuotaManager(path.join(dir, 'quota.json')),
      thumbStore: createThumbStore(),
    }),
    locationService: createFakeLocationService(),
    dispatch: (event) => events.push(event),
  });
  try {
    runner.startRoundBots({
      ...(await roundParams()),
      bots: [makeSlot('b1'), makeSlot('b2')],
      styleFallbacks: { b1: 'budget' },
    });
    const logText = readFileSync(
      path.join(logger.getLogsDir(), `${new Date().toISOString().slice(0, 10)}.jsonl`),
      'utf8',
    );
    const records = logText
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { event: string; data: Record<string, unknown> })
      .filter((record) => record.event === 'bot_style_fallback');
    expect(records.map((record) => record.data)).toMatchObject([
      { matchId: 'm1', roundNumber: 1, slotId: 'b1', played: 'intuit', reason: 'budget' },
    ]);
  } finally {
    await runner.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=one Blink deadline across room and runner; fails_when=launch delays publication or a bot receives a late frame; why_new=queue tests bypass releaseObserve; seam=none; no_claim=live model behavior.
test('Blink publishes before launch and releases a late bot for guessing only', async () => {
  await withRunner(
    (dir) => path.join(dir, 'run'),
    async (runner, events) => {
      const settings = makeSettings({
        blink: true,
        blinkSeconds: 1,
        pauseEveryRounds: 2,
        bots: [makeSlot('b1')],
      });
      const state = makeRoom({ settings });
      const order: string[] = [];
      const shell = createRoomShell(state, {
        // The runner uses wall time, simulating startup after the viewing window.
        now: () => 10_000,
        onStateChange: (room) => {
          if (room.phase === 'ROUND_ACTIVE') order.push('publish');
        },
        startBotProcesses: (opts) => {
          order.push('launch');
          runner.startRoundBots(opts);
        },
        releaseBotObserve: (...args) => {
          order.push('release');
          runner.releaseObserve(...args);
        },
        saveSettings: () => undefined,
        confirmQuotaReset: () => Promise.resolve(state.quotaSummary),
        prepareRound: () => new Promise(() => {}),
        stopBotProcess: () => undefined,
        stopAllBots: () => undefined,
        clearRoundImages: () => undefined,
        clearThumbs: () => undefined,
        appendMatchRecord: () => Promise.resolve(),
        logRoundEnd: () => undefined,
      });
      try {
        shell.dispatch({
          type: 'player_join',
          playerId: 'h',
          secret: 's',
          name: 'Host',
          color: 'p-1',
          isHost: true,
        });
        expect(shell.dispatch({ type: 'start_match', playerId: 'h' })).toBe('ok');
        const { matchId, gen } = shell.getState();
        const target = makeTarget();
        shell.dispatch({ type: 'round_prepared', matchId, gen, roundNumber: 1, target });
        shell.dispatch({ type: 'pano_loaded', playerId: 'h', roundNumber: 1 });
        shell.dispatch({ type: 'countdown_done', matchId, gen });
        expect(shell.getView('h').active?.blinkEndsAt).toBe(11_000);
        expect(order).toEqual(['publish', 'launch', 'release']);
        while (!events.some((e) => e.type === 'bot_finished')) await Bun.sleep(5);
        expect(events.some((e) => e.type === 'bot_thumb_added')).toBe(false);
        expect(events.some((e) => e.type === 'bot_guess_recorded')).toBe(true);
      } finally {
        shell.dispose();
      }
    },
  );
});

function controlledShutdown() {
  const activeHandles = new Map<string, ActiveBotHandle>();
  const first = Promise.withResolvers<undefined>();
  const second = Promise.withResolvers<undefined>();
  const launched: string[] = [];
  const releases: (number | undefined)[] = [];
  const starts: number[] = [];
  const deadlines: number[] = [];
  const runner = createRoundRunner({
    activeHandles,
    isClosed: () => false,
    launch({ matchId, gen, roundNumber }, slot) {
      launched.push(`${gen}:${slot.id}`);
      activeHandles.set(slot.id, {
        matchId,
        gen,
        roundNumber,
        slotId: slot.id,
        workDir: '',
        token: slot.id,
        stopped: false,
        abortQueue: () => {},
        releaseObserve: (at) => releases.push(at),
        setStartedAt: (at) => starts.push(at),
        setRoundDeadline: (at) => deadlines.push(at),
      });
    },
    stop(handle) {
      // The monitor can remove the handle before process-group shutdown completes.
      activeHandles.delete(handle.slotId);
      return handle.slotId === 'b1' ? first.promise : second.promise;
    },
  });
  return { runner, first, second, launched, releases, starts, deadlines };
}

test('the next round waits for all stops and retains its original release and shortened deadline', async () => {
  const { runner, first, second, launched, releases, starts, deadlines } = controlledShutdown();
  const round = { ...(await roundParams()), bots: [makeSlot('b1'), makeSlot('b2')] };
  runner.startRoundBots(round);
  expect(launched).toEqual(['1:b1', '1:b2']);
  runner.stopBot('m1', 1, 'b1', 'budget');
  const stopped = runner.stopAll('timeout');
  runner.startRoundBots({ ...round, gen: 2, roundNumber: 2 });
  const before = Date.now();
  runner.releaseObserve('m1', 2, 2, before + 1000);
  const after = Date.now();
  runner.setRoundDeadline('m1', 2, 2, before + 5000);
  runner.stopBot('m1', 2, 'b2', 'budget');
  runner.releaseObserve('m1', 1, 1);
  runner.setRoundDeadline('m1', 1, 1, before);
  second.resolve(undefined);
  await second.promise;
  expect(launched).toEqual(['1:b1', '1:b2']);
  first.resolve(undefined);
  await stopped;
  expect(launched).toEqual(['1:b1', '1:b2', '2:b1']);
  expect(releases).toEqual([before + 1000]);
  expect(starts).toHaveLength(1);
  expect(starts[0]).toBeGreaterThanOrEqual(before);
  expect(starts[0]).toBeLessThanOrEqual(after);
  expect(deadlines).toEqual([before + 5000]);
});

test('a retry drains the old generation even without stopAll and only the latest retry launches', async () => {
  const { runner, first, launched, releases } = controlledShutdown();
  const round = { ...(await roundParams()), bots: [makeSlot('b1')] };
  runner.startRoundBots(round);
  runner.startRoundBots({ ...round, gen: 2 });
  runner.releaseObserve('m1', 2, 1);
  runner.startRoundBots({ ...round, gen: 3 });
  expect(launched).toEqual(['1:b1']);
  first.resolve(undefined);
  await first.promise;
  expect(launched).toEqual(['1:b1', '3:b1']);
  expect(releases).toEqual([]);
  runner.releaseObserve('m1', 3, 1);
  expect(releases).toEqual([undefined]);
});

test.each(['stopAll', 'close'])(
  '%s cancels a round queued behind an unfinished shutdown',
  async (action) => {
    let runDir = '';
    await withRunner(
      (dir) => (runDir = path.join(dir, 'run')),
      async (runner) => {
        const round = { ...(await roundParams()), bots: [makeSlot('b1')] };
        runner.startRoundBots(round);
        expect(existsSync(path.join(runDir, 'm1', 'r1-g1'))).toBe(true);
        const stopped = runner.stopAll('timeout');
        runner.startRoundBots({ ...round, gen: 2, roundNumber: 2 });
        if (action === 'close') await runner.close();
        else await runner.stopAll('match ended');
        await stopped;
        expect(existsSync(path.join(runDir, 'm1', 'r2-g2'))).toBe(false);
      },
    );
  },
);
