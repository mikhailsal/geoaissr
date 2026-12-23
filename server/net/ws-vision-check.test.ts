// Value: protects=a vision check of a Detective counts for its eyes: a change of the brain mid-check keeps the result and stores the eyes' model and effort, a change of the eyes drops it; fails_when=the live slot is compared by the brain's fields or the stored check carries the brain's model; why_new=ws-security only edits the effort of an Intuit bot; seam=none; no_claim=a real check run (runVisionCheck is a stub; shell and runner are hand-built fakes).
import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { MAX_BOTS, type ApiModelInfo, type ServerMessage } from '../../shared/protocol.ts';
import type { BotSlotConfig, SettingsFile } from '../../shared/storage-schemas.ts';
import type { BotRunner, VisionCheckOutcome } from '../bots/runner-types.ts';
import { makeRoom, makeSettings, makeTarget } from '../engine/reduce-test-fixtures.ts';
import { createRoomShell, type RoomShell } from '../engine/shell.ts';
import { limitRunner } from '../rooms/limit-runner.ts';
import { createRoomQuota } from '../rooms/runtime-quota.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { loadSettings, saveSettings } from '../storage/settings.ts';
import { handleVisionCheckMsg } from './ws-actions.ts';

type VisionResult = Extract<ServerMessage, { type: 'vision_check_result' }>;

const DETECTIVE: BotSlotConfig = {
  id: 'bot-1',
  name: 'Сыщик',
  color: 'p-4',
  harness: 'claude',
  model: 'brain-model',
  effort: 'high',
  moveLimit: 4,
  imageSize: 400,
  budgetSec: 120,
  playStyle: 'detective',
  eyes: { harness: 'codex', model: 'eyes-model' },
  personalityPreset: 'neutral',
  personalityText: '',
  difficultyPreset: 'amateur',
  enabled: true,
};

/** Runs one check; `edit` changes the slot while the check is in flight. */
async function checkWhileEditing(edit: Partial<BotSlotConfig>): Promise<{
  tested: BotSlotConfig[];
  stored: unknown[];
  result: VisionResult | undefined;
}> {
  let slot = DETECTIVE;
  const tested: BotSlotConfig[] = [];
  const stored: unknown[] = [];
  let result: VisionResult | undefined;
  const shell = {
    getState: () => ({
      phase: 'LOBBY',
      players: { host: { isHost: true } },
      settings: { bots: [slot] },
    }),
    dispatch: (e: unknown) => void stored.push(e),
  } as unknown as RoomShell;
  const botRunner = {
    runVisionCheck: (s: BotSlotConfig) => {
      tested.push(s);
      slot = { ...slot, ...edit };
      return Promise.resolve({ passed: true, elapsedMs: 5, message: 'OK' });
    },
  } as unknown as BotRunner;
  handleVisionCheckMsg({
    shell,
    botRunner,
    inflightVisionChecks: new Set(),
    playerId: 'host',
    msg: { type: 'check_bot_vision', seq: 1, botId: 'bot-1' },
    sendAck: () => undefined,
    onVisionResult: (m) => {
      result = m;
    },
  });
  const deadline = Date.now() + 2_000;
  while (!result && Date.now() < deadline) await Bun.sleep(5);
  return { tested, stored, result };
}

test('a vision check of a Detective follows its eyes: a brain edit keeps it, an eyes edit drops it', async () => {
  const { tested, stored, result } = await checkWhileEditing({ effort: 'low', model: 'other' });
  expect(tested[0]).toMatchObject({ playStyle: 'detective', eyes: DETECTIVE.eyes });
  expect(result).toMatchObject({ passed: true, message: 'OK' });
  expect(stored).toHaveLength(1);
  // The stored check names the process that was tested: the eyes at their own effort.
  expect(stored[0]).toMatchObject({
    type: 'update_bot_vision_check',
    check: { passed: true, model: 'eyes-model', effort: 'low' },
  });

  for (const eyes of [
    { harness: 'codex', model: 'eyes-model-2' },
    { harness: 'agy', model: 'eyes-model' },
  ] as const) {
    const { stored, result } = await checkWhileEditing({ eyes });
    expect(result).toMatchObject({ passed: false });
    expect(result?.message).toContain('изменились');
    expect(stored).toEqual([]);
  }
});

function visionLobby(
  file: string | undefined,
  writes: SettingsFile[],
  initial = makeRoom({ settings: makeSettings({ bots: [DETECTIVE] }) }),
) {
  const shell = createRoomShell(initial, {
    saveSettings: (next) => {
      if (file) saveSettings(file, next);
      writes.push(next);
    },
    confirmQuotaReset: () => Promise.resolve(initial.quotaSummary),
    prepareRound: () => Promise.resolve(makeTarget()),
    startBotProcesses: () => undefined,
    releaseBotObserve: () => undefined,
    stopBotProcess: () => undefined,
    stopAllBots: () => undefined,
    clearRoundImages: () => undefined,
    clearThumbs: () => undefined,
    appendMatchRecord: () => Promise.resolve(),
    logRoundEnd: () => undefined,
  });
  shell.dispatch({
    type: 'player_join',
    playerId: 'host',
    secret: 's',
    name: 'Host',
    color: 'p-1',
    isHost: true,
  });
  return shell;
}

function visionRunner(nextElapsedMs: () => number): BotRunner {
  return {
    startRoundBots: () => undefined,
    releaseObserve: () => undefined,
    setRoundDeadline: () => undefined,
    stopBot: () => undefined,
    stopAll: () => Promise.resolve(),
    runVisionCheck: () =>
      Promise.resolve({ passed: true, elapsedMs: nextElapsedMs(), message: 'OK' }),
    getApiBaseUrl: () => '',
    close: () => Promise.resolve(),
  };
}

for (const mode of ['standalone', 'pooled'] as const) {
  test(`${mode} vision refusal notifies the host without replacing a saved success and permits retry`, async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'geo-vision-admission-'));
    const file = path.join(dir, 'settings.json');
    const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now);
    const quota = createRoomQuota(ledger, () => undefined, mode);
    const busy = mode === 'pooled' ? createRoomQuota(ledger, () => undefined) : quota;
    const writes: SettingsFile[] = [];
    const shell = visionLobby(file, writes);
    let launches = 0;
    const botRunner = limitRunner(
      visionRunner(() => ++launches),
      quota,
    );
    const inflightVisionChecks = new Set<string>();
    const request = (seq: number) =>
      new Promise<VisionResult>((resolve) => {
        handleVisionCheckMsg({
          shell,
          botRunner,
          inflightVisionChecks,
          playerId: 'host',
          msg: { type: 'check_bot_vision', seq, botId: DETECTIVE.id },
          sendAck: (ack) => {
            expect(ack).toBe('ok');
          },
          onVisionResult: resolve,
        });
      });
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      expect((await request(1)).passed).toBe(true);
      const saved = loadSettings(file).value.bots[0]?.lastVisionCheck;
      expect(saved).toMatchObject({ passed: true, elapsedMs: 1 });
      const jobs = Array.from({ length: MAX_BOTS }, () => busy.vision(() => pending, undefined));
      const denied = await request(2);
      expect(denied).toMatchObject({ botId: DETECTIVE.id, passed: false });
      expect(denied.message).toContain('Повторите проверку позже');
      expect(inflightVisionChecks.size).toBe(0);
      expect(launches).toBe(1);
      expect(writes).toHaveLength(1);
      expect(shell.getState().settings.bots[0]?.lastVisionCheck).toEqual(saved);
      expect(loadSettings(file).value.bots[0]?.lastVisionCheck).toEqual(saved);
      release();
      await Promise.all(jobs);
      expect((await request(3)).passed).toBe(true);
      expect(loadSettings(file).value.bots[0]?.lastVisionCheck?.elapsedMs).toBe(2);
    } finally {
      release();
      shell.dispose();
      if (busy !== quota) busy.dispose();
      quota.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

const apiSubject: BotSlotConfig = {
  ...DETECTIVE,
  harness: 'api',
  playStyle: 'intuit',
  eyes: undefined,
  model: 'sample:free',
};

function apiVisionLobby(slot: BotSlotConfig = apiSubject) {
  const model: ApiModelInfo = { id: apiSubject.model, source: 'free', checkId: 'route-A' };
  const settings = makeSettings({ bots: [slot] });
  const state = makeRoom({ settings });
  state.availableHarnesses.push({
    id: 'api',
    available: true,
    readsOwnerFiles: false,
    models: [model.id],
    apiModels: [model],
  });
  const writes: SettingsFile[] = [];
  const shell = visionLobby(undefined, writes, state);
  const inflightVisionChecks = new Set<string>();
  const results: VisionResult[] = [];
  const request = (
    botRunner: BotRunner,
    identity: { apiCheckId?: string } = { apiCheckId: model.checkId },
  ) =>
    new Promise<VisionResult | string>((resolve) => {
      handleVisionCheckMsg({
        shell,
        botRunner,
        inflightVisionChecks,
        playerId: 'host',
        msg: { type: 'check_bot_vision', botId: slot.id, seq: 1, ...identity },
        sendAck: (status) => {
          if (status !== 'ok') resolve(status);
        },
        onVisionResult: (result) => {
          results.push(result);
          resolve(result);
        },
      });
    });
  return { shell, model, writes, request, results };
}

test('API vision writes the server route ID only for an unchanged subject and route', async () => {
  const lobby = apiVisionLobby();
  expect(await lobby.request(visionRunner(() => 7))).toMatchObject({ passed: true });
  expect(lobby.writes.at(-1)?.bots[0]?.lastVisionCheck).toMatchObject({
    model: apiSubject.model,
    passed: true,
    apiCheckId: 'route-A',
  });
  const changed = apiVisionLobby();
  const result = await changed.request(
    visionRunner(() => {
      changed.model.checkId = 'route-B';
      return 7;
    }),
  );
  expect(result).toMatchObject({ passed: false });
  expect(changed.writes).toHaveLength(0);
});

test('the socket refuses unlisted API models and either Detective role before any request', async () => {
  let launches = 0;
  for (const slot of [
    { ...apiSubject, model: 'not-allowed' },
    { ...apiSubject, playStyle: 'detective' as const },
    { ...DETECTIVE, eyes: { harness: 'api' as const, model: apiSubject.model } },
  ]) {
    const { request } = apiVisionLobby(slot);
    expect(await request(visionRunner(() => ++launches))).toBe('invalid');
  }
  expect(launches).toBe(0);
});

test('API launch errors never leak into a socket response or saved vision result', async () => {
  const { request, writes } = apiVisionLobby();
  const result = await request(
    visionRunner(() => {
      throw new Error('private launch diagnostic');
    }),
  );
  expect(result).toMatchObject({ passed: false });
  expect(writes.at(-1)?.bots[0]?.lastVisionCheck?.passed).toBe(false);
  expect(JSON.stringify({ writes, result })).not.toContain('private launch diagnostic');
});

test('an accepted API recheck revokes the pass before launch and blocks start through failure', async () => {
  const { shell, request, writes } = apiVisionLobby();
  const gate = Promise.withResolvers<VisionCheckOutcome>();
  const start = () => shell.dispatch({ type: 'start_match', playerId: 'host' });
  const runner = visionRunner(() => 7);
  let passedAtLaunch: boolean | undefined;
  try {
    expect(await request(runner)).toMatchObject({ passed: true });
    expect(shell.getView('host').startBlockedReasons).toEqual([]);
    const recheck = request({
      ...runner,
      runVisionCheck: () => {
        passedAtLaunch = shell.getState().settings.bots[0]?.lastVisionCheck?.passed;
        return gate.promise;
      },
    });
    expect(passedAtLaunch).toBe(false);
    expect(start()).toBe('invalid');
    expect(shell.getState().phase).toBe('LOBBY');
    gate.resolve({ passed: false, elapsedMs: 8, message: 'Не удалось прочитать код' });
    expect(await recheck).toMatchObject({ passed: false, elapsedMs: 8 });
    expect(shell.getState().settings.bots[0]?.lastVisionCheck).toMatchObject({
      passed: false,
      elapsedMs: 8,
    });
    // The socket reports the result synchronously after dispatch. Let the shell's
    // serialized settings writes drain behind the pending revocation before reading them.
    await setImmediate();
    expect(writes.at(-1)?.bots[0]?.lastVisionCheck).toMatchObject({ passed: false, elapsedMs: 8 });
    expect(start()).toBe('invalid');
    expect(await request(runner)).toMatchObject({ passed: true });
    expect(shell.getView('host').startBlockedReasons).toEqual([]);
  } finally {
    shell.dispose();
  }
});

test('a stale free listing or missing API identity cannot launch a now chargeable check', async () => {
  const { shell, model, request, writes, results } = apiVisionLobby();
  const hostModel = () =>
    shell.getView('host').availableHarnesses.find((entry) => entry.id === 'api')?.apiModels?.[0];
  const displayed = hostModel()?.checkId;
  expect(displayed).toBe('route-A');
  model.source = 'configured';
  model.inputUsdPerMillion = 2;
  model.checkId = 'route-B';
  let launches = 0;
  const runner = visionRunner(() => ++launches);
  try {
    for (const identity of [{ apiCheckId: displayed }, {}]) {
      const version = shell.getVersion();
      expect(await request(runner, identity)).toBe('invalid');
      expect(results.at(-1)?.message).toContain('стоимость');
      expect(shell.getVersion()).toBeGreaterThan(version);
      expect(hostModel()).toMatchObject({ source: 'configured', checkId: 'route-B' });
    }
    expect(launches).toBe(0);
    expect(writes).toHaveLength(0);
    expect(await request(runner, { apiCheckId: 'route-B' })).toMatchObject({ passed: true });
    expect(launches).toBe(1);
  } finally {
    shell.dispose();
  }
});

test('stale vision requests cannot launch after switching from API to CLI or back', async () => {
  const { shell, model, request } = apiVisionLobby();
  let launches = 0;
  const runner = visionRunner(() => ++launches);
  const switchTo = (harness: 'claude' | 'api', model: string) => {
    shell.dispatch({
      type: 'update_bot',
      playerId: 'host',
      botId: apiSubject.id,
      patch: { harness, model },
    });
    expect(shell.getState().settings.bots[0]).toMatchObject({ harness, model });
  };
  try {
    const apiIdentity = { apiCheckId: model.checkId };
    switchTo('claude', 'haiku');
    expect(await request(runner, apiIdentity)).toBe('invalid');
    const cliIdentity = {};
    switchTo('api', model.id);
    expect(await request(runner, cliIdentity)).toBe('invalid');
    expect(launches).toBe(0);
  } finally {
    shell.dispose();
  }
});

const launchLimit: VisionCheckOutcome = {
  passed: false,
  elapsedMs: 0,
  skipped: 'launch_limit',
  message: 'Повторите проверку позже',
};

test('a launch-limited API recheck restores the exact current pass and permits start', async () => {
  const { shell, request, writes } = apiVisionLobby();
  const runner = visionRunner(() => 17);
  try {
    expect(await request(runner)).toMatchObject({ passed: true });
    const saved = shell.getState().settings.bots[0]?.lastVisionCheck;
    expect(saved).toMatchObject({ passed: true, elapsedMs: 17, apiCheckId: 'route-A' });
    const recheck = request({ ...runner, runVisionCheck: () => Promise.resolve(launchLimit) });
    expect(shell.dispatch({ type: 'start_match', playerId: 'host' })).toBe('invalid');
    expect(await recheck).toMatchObject({ passed: false, message: launchLimit.message });
    expect(shell.getState().settings.bots[0]?.lastVisionCheck).toEqual(saved);
    await setImmediate();
    expect(writes.at(-1)?.bots[0]?.lastVisionCheck).toEqual(saved);
    expect(shell.getView('host').startBlockedReasons).toEqual([]);
    shell.dispatch({ type: 'start_match', playerId: 'host' });
    expect(shell.getState().phase).not.toBe('LOBBY');
  } finally {
    shell.dispose();
  }
});

test('a launch limit cannot restore a stale pass, changed route or replaced pending check', async () => {
  for (const change of ['before', 'during', 'replaced'] as const) {
    const { shell, request, model } = apiVisionLobby();
    const runner = visionRunner(() => 17);
    try {
      expect(await request(runner)).toMatchObject({ passed: true });
      if (change === 'before') model.checkId = 'route-B';
      const recheck = request({ ...runner, runVisionCheck: () => Promise.resolve(launchLimit) });
      if (change === 'during') model.checkId = 'route-B';
      if (change === 'replaced') {
        const pending = shell.getState().settings.bots[0]?.lastVisionCheck;
        if (!pending) throw new Error('Expected pending revocation');
        shell.dispatch({
          type: 'update_bot_vision_check',
          botId: apiSubject.id,
          check: { ...pending, elapsedMs: 9 },
        });
      }
      expect(await recheck).toMatchObject({ passed: false });
      expect(shell.getState().settings.bots[0]?.lastVisionCheck?.passed).toBe(false);
      expect(shell.dispatch({ type: 'start_match', playerId: 'host' })).toBe('invalid');
    } finally {
      shell.dispose();
    }
  }
});
