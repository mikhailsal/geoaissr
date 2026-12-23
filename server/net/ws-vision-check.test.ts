// Value: protects=a vision check of a Detective counts for its eyes: a change of the brain mid-check keeps the result and stores the eyes' model and effort, a change of the eyes drops it; fails_when=the live slot is compared by the brain's fields or the stored check carries the brain's model; why_new=ws-security only edits the effort of an Intuit bot; seam=none; no_claim=a real check run (runVisionCheck is a stub; shell and runner are hand-built fakes).
import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MAX_BOTS, type ServerMessage } from '../../shared/protocol.ts';
import type { BotSlotConfig, SettingsFile } from '../../shared/storage-schemas.ts';
import type { BotRunner } from '../bots/runner.ts';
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

function visionLobby(file: string, writes: SettingsFile[]) {
  const settings = makeSettings({ bots: [DETECTIVE] });
  const initial = makeRoom({ settings });
  const shell = createRoomShell(initial, {
    saveSettings: (next) => {
      saveSettings(file, next);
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
