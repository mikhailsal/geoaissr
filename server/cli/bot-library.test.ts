import { expect, test } from 'bun:test';
import { mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { defaultAvatar } from '../../shared/avatar.ts';
import { wire } from '../../shared/i18n/wire.ts';
import type { ClientViewState } from '../../shared/protocol.ts';
import {
  botSlotConfigSchema,
  createDefaultSettings,
  type BotSlotConfig,
} from '../../shared/storage-schemas.ts';
import { botLibraryFile } from '../paths.ts';
import { initInstallation } from '../storage/installation.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { saveSettings } from '../storage/settings.ts';
import {
  claim,
  closeRoom,
  connectRoom,
  createRoom,
  disposable,
  enrollOwner,
  login,
  roomRequest,
  running,
  select,
} from './bot-library-rehearsal.ts';

const vision = {
  passed: true,
  elapsedMs: 500,
  model: 'gpt-5.4',
  effort: 'medium',
  imageSize: 400,
  checkedAt: '2026-07-01T12:00:00Z',
} as const;
const avatar = { ...defaultAvatar(true), outfit: 'hoodie' } as const;

function slot(id: string, color: BotSlotConfig['color']): BotSlotConfig {
  return {
    id,
    name: id,
    color,
    enabled: false,
    harness: 'codex',
    model: vision.model,
    effort: vision.effort,
    moveLimit: 6,
    imageSize: vision.imageSize,
    budgetSec: 180,
    difficultyPreset: 'custom',
    personalityPreset: 'scientist',
    personalityText: 'Compare road markings.',
  };
}

const legacy = [
  { ...slot('Old1', 'p-5'), enabled: true, lastVisionCheck: vision },
  slot('Old2', 'p-6'),
  slot('Old3', 'p-7'),
];

async function installation(root: string, bots: BotSlotConfig[] = legacy) {
  const paths = select(root);
  saveSettings(paths.settingsFile, { ...createDefaultSettings(), rounds: 3, bots });
  const profiles = new ProfileStore(paths.profilesFile);
  const host = await profiles.create({
    nick: 'First host',
    color: 'p-2',
    role: 'host',
    diagnosticsAccepted: true,
  });
  const other = await profiles.create({
    nick: 'Second host',
    color: 'p-3',
    role: 'host',
    diagnosticsAccepted: true,
  });
  initInstallation(paths, 'rehearsal');
  return { paths, host, other, file: botLibraryFile(paths, host.profileId) };
}

// Read the actual file at ack time, before any state wait, reconnect or teardown can flush a write.
function committed(file: string) {
  return (JSON.parse(readFileSync(file, 'utf8')) as { bots: BotSlotConfig[] }).bots;
}
function savedFields(view: ClientViewState) {
  return view.bots.map((bot) =>
    botSlotConfigSchema.parse({ ...bot, color: bot.preferredColor ?? bot.color }),
  );
}
function ids(view: ClientViewState) {
  return view.bots.map((bot) => bot.id);
}
async function lobby(origin: string, cookie: string, name?: string) {
  const id = await createRoom(origin, cookie, name);
  const room = await connectRoom(origin, cookie, id);
  expect(room.view.viewerIsHost).toBe(true);
  return { room, id };
}

// Value: protects=the full list at a room boundary; fails_when=only enabled seats or installation
// defaults return; seam=HTTP and WS against a migrated fake installation; no_claim=real AI execution.
test('a reconnect and immediate close/recreate retain the acknowledged fourth slot, not room options', async () => {
  await disposable(async (root) => {
    const { host, paths, file } = await installation(root);
    const defaults = readFileSync(paths.settingsFile);
    await running(true, async ({ baseUrl: origin }) => {
      const cookie = await claim(origin, host);
      const { room, id } = await lobby(origin, cookie);
      expect(ids(room.view)).toEqual(['Old1', 'Old2', 'Old3']);
      expect(committed(file)).toEqual(legacy);
      await room.act({ type: 'update_lobby', patch: { rounds: 5 } });
      await room.act({ type: 'add_bot' });
      const { bots } = await room.until((v) => v.bots.length === 4);
      const fourth = bots[3];
      if (!fourth) throw new Error('Missing added slot');
      const patch = {
        name: 'New4',
        color: 'p-9',
        enabled: false,
        harness: 'codex',
        model: 'gpt-5.4-mini',
        playStyle: 'detective',
        eyes: { harness: 'agy', model: 'gemini-3-pro' },
        eyesEffort: 'low',
        effort: 'high',
        moveLimit: 8,
        imageSize: 640,
        budgetSec: 150,
        personalityPreset: 'humble',
        personalityText: 'State a confidence interval.',
      } as const;
      await room.act({ type: 'update_bot', botId: fourth.id, patch });
      const saved = committed(file);
      if (!saved[3]) throw new Error('Missing fourth slot after update ack');
      expect(saved[3]).toMatchObject({ id: fourth.id, difficultyPreset: 'custom', ...patch });
      room.disconnect();
      const resumed = await connectRoom(origin, cookie, id);
      expect(resumed.view.totalRounds).toBe(5);
      expect(savedFields(resumed.view)).toEqual(saved);
      await resumed.act({ type: 'update_bot', botId: fourth.id, patch: { avatar } });
      await closeRoom(origin, cookie, id);
      const next = await lobby(origin, cookie);
      expect(next.room.view.totalRounds).toBe(3);
      expect(savedFields(next.room.view)).toEqual([...legacy, { ...saved[3], avatar }]);
      expect(ids(next.room.view)).toEqual(['Old1', 'Old2', 'Old3', fourth.id]);
      next.room.disconnect();
    });
    expect(readFileSync(paths.settingsFile)).toEqual(defaults);
  });
});

// Value: protects=immediate durability across restart and fresh authentication; fails_when=IDs,
// copied fields, reset time or removal are lost; no_claim=restoring an active room.
test('restart after acknowledged edits preserves the copy, reset and preset and does not resurrect removals', async () => {
  await disposable(async (root) => {
    const { host, file } = await installation(root);
    const saved = await running(true, async ({ baseUrl: origin }) => {
      const { room } = await lobby(origin, await claim(origin, host));
      await room.act({ type: 'reset_bot_wins', botId: 'Old1' });
      const source = committed(file)[0];
      expect(source?.winResetAt).toBeString();
      expect(source?.lastVisionCheck).toEqual(vision);
      await room.act({ type: 'copy_bot', botId: 'Old1' });
      const copy = committed(file)[3];
      if (!copy) throw new Error('Missing copy after ack');
      expect(legacy.map((bot) => bot.id)).not.toContain(copy.id);
      expect(copy.enabled).toBe(false);
      expect(copy.winResetAt).toBeUndefined();
      expect(copy.lastVisionCheck).toBeUndefined();
      await room.act({ type: 'apply_bot_preset', botId: 'Old2', preset: 'master' });
      expect(committed(file)[1]?.difficultyPreset).toBe('master');
      await room.act({ type: 'update_bot', botId: 'Old2', patch: { enabled: true } });
      expect(committed(file)[1]?.enabled).toBe(true);
      await room.act({ type: 'remove_bot', botId: 'Old3' });
      const bots = committed(file);
      expect(bots.map((bot) => bot.id)).toEqual(['Old1', 'Old2', copy.id]);
      expect(bots[0]).toEqual(source);
      expect(bots[2]).toEqual(copy);
      room.disconnect();
      return bots;
    });
    await running(true, async ({ baseUrl: origin }) => {
      const { room } = await lobby(origin, await login(origin), 'Different room');
      expect(savedFields(room.view)).toEqual(saved);
      expect(committed(file)).toEqual(saved);
      room.disconnect();
    });
  });
});

// Value: protects=profile ownership, not room name or shared legacy ID; fails_when=one host can
// overwrite another host's edits or inherit a reset timestamp; no_claim=separate installations.
test('two hosts independently edit the same legacy ID and trade room names', async () => {
  await disposable(async (root) => {
    const { host, other } = await installation(root);
    await running(true, async ({ baseUrl: origin }) => {
      const first = await claim(origin, host);
      const second = await claim(origin, other, 'second');
      const a = await lobby(origin, first, 'North');
      await a.room.act({
        type: 'update_bot',
        botId: 'Old1',
        patch: { name: 'North star', enabled: false },
      });
      await a.room.act({ type: 'reset_bot_wins', botId: 'Old1' });
      await a.room.act({ type: 'add_bot' });
      const added = (await a.room.until((v) => v.bots.length === 4)).bots[3];
      if (!added) throw new Error('Missing private slot');
      const b = await lobby(origin, second, 'South');
      expect(savedFields(b.room.view)).toEqual(legacy);
      await b.room.act({
        type: 'update_bot',
        botId: 'Old1',
        patch: { name: 'Southern cross', model: 'gpt-5.4-mini' },
      });
      await b.room.act({ type: 'remove_bot', botId: 'Old2' });
      await closeRoom(origin, first, a.id);
      await closeRoom(origin, second, b.id);
      const { room: north } = await lobby(origin, second, 'North');
      const { room: south } = await lobby(origin, first, 'South');
      expect(ids(north.view)).toEqual(['Old1', 'Old3']);
      expect(north.view.bots[0]).toMatchObject({
        name: 'Southern cross',
        enabled: true,
        model: 'gpt-5.4-mini',
      });
      expect(north.view.bots[0]?.lastVisionCheck).toBeUndefined();
      expect(north.view.bots[0]?.winResetAt).toBeUndefined();
      expect(ids(south.view)).toEqual(['Old1', 'Old2', 'Old3', added.id]);
      expect(south.view.bots[0]).toMatchObject({
        name: 'North star',
        enabled: false,
        lastVisionCheck: vision,
      });
      expect(south.view.bots[0]?.winResetAt).toBeString();
      north.disconnect();
      south.disconnect();
    });
  });
});

// Value: protects=non-owner seed, guest visibility and the empty-list sentinel;
// fails_when=API slots leak, a guest saves changes or installation defaults repopulate a profile.
test('only the owner gets API slots, guests are read-only, and an emptied host list stays empty', async () => {
  await disposable(async (root) => {
    const api = { harness: 'api', model: 'private-model' } as const;
    const slots: [BotSlotConfig, BotSlotConfig, BotSlotConfig] = [
      { ...slot('Unavailable', 'p-6'), ...api, enabled: true },
      slot('Shared', 'p-7'),
      { ...slot('Detective', 'p-8'), playStyle: 'detective', eyes: api },
    ];
    const { host, file, paths } = await installation(root, slots);
    await running(true, async ({ baseUrl: origin, hostToken }) => {
      const owner = await enrollOwner(origin, hostToken);
      const cookie = await claim(origin, host);
      const { id, room } = await lobby(origin, owner);
      expect(ids(room.view)).toEqual(['Unavailable', 'Shared', 'Detective']);
      expect(room.view.bots[0]).toMatchObject({ ...api, enabled: false });
      expect(room.view.bots[2]?.eyes).toEqual(api);
      const me = await fetch(`${origin}/api/account/me`, { headers: { cookie: owner } });
      const { account } = (await me.json()) as { account: { profileId: string } };
      const ownerFile = botLibraryFile(paths, account.profileId);
      await room.act({ type: 'update_bot', botId: 'Shared', patch: { color: 'p-4' } });
      expect(committed(ownerFile)[0]).toEqual(slots[0]);
      await room.act({ type: 'update_bot', botId: 'Unavailable', patch: { enabled: false } });
      expect(committed(ownerFile)[0]).toEqual({ ...slots[0], enabled: false });
      const joined = await roomRequest(origin, cookie, 'join', { roomId: id });
      expect(joined.status).toBe(200);
      const guest = await connectRoom(origin, cookie, id);
      expect(guest.view.viewerIsHost).toBe(false);
      expect(guest.view.bots[0]?.model).toBe('API');
      expect(guest.view.bots[2]?.eyes).toBeUndefined();
      expect(
        (await guest.request({ type: 'update_bot', botId: 'Shared', patch: { name: 'Hijacked' } }))
          .result,
      ).toBe('forbidden');
      expect((await guest.request({ type: 'remove_bot', botId: 'Shared' })).result).toBe(
        'forbidden',
      );
      await closeRoom(origin, owner, id);
      const reopened = await lobby(origin, owner);
      expect(reopened.room.view.bots[1]?.name).toBe('Shared');
      const mine = await lobby(origin, cookie, 'Filtered');
      expect(ids(mine.room.view)).toEqual(['Shared']);
      for (const patch of [api, { playStyle: 'detective', eyes: api } as const]) {
        const rejected = await mine.room.request({ type: 'update_bot', botId: 'Shared', patch });
        expect(rejected.result).toBe('invalid');
      }
      expect(committed(file)).toEqual([slots[1]]);
      await mine.room.act({ type: 'remove_bot', botId: 'Shared' });
      await closeRoom(origin, cookie, mine.id);
      const empty = await lobby(origin, cookie, 'Filtered');
      expect(empty.room.view.bots).toEqual([]);
      expect(committed(file)).toEqual([]);
      empty.room.disconnect();
      reopened.room.disconnect();
    });
  });
});

// Value: protects=the durable acknowledgement boundary, including async avatar writes;
// fails_when=a failed write returns ok, alters state, or poisons a later retry; no_claim=disk crash recovery.
test('failed writes reject the WS command and leave the committed lobby intact for retry', async () => {
  await disposable(async (root) => {
    const { host, file } = await installation(root);
    await running(true, async ({ baseUrl: origin }) => {
      const cookie = await claim(origin, host);
      const { id, room } = await lobby(origin, cookie);
      await room.act({ type: 'update_bot', botId: 'Old1', patch: { name: 'Saved' } });
      const before = committed(file);
      if (!before[0]) throw new Error('Missing first slot before failed writes');
      expect(before[0].name).toBe('Saved');
      const blocked = `${file}.saved`;
      renameSync(file, blocked);
      mkdirSync(file);
      try {
        for (const action of [
          { type: 'add_bot' },
          { type: 'copy_bot', botId: 'Old1' },
          { type: 'remove_bot', botId: 'Old2' },
          { type: 'update_bot', botId: 'Old1', patch: { name: 'Lost' } },
          { type: 'update_bot', botId: 'Old1', patch: { avatar } },
          { type: 'reset_bot_wins', botId: 'Old1' },
          { type: 'apply_bot_preset', botId: 'Old2', preset: 'master' },
        ] as const) {
          expect(await room.request(action)).toMatchObject({
            result: 'invalid',
            message: wire.en.botLibrarySaveFailed,
          });
        }
      } finally {
        rmdirSync(file);
        renameSync(blocked, file);
      }
      room.disconnect();
      const resumed = await connectRoom(origin, cookie, id);
      expect(savedFields(resumed.view)).toEqual(before);
      await resumed.act({ type: 'update_bot', botId: 'Old1', patch: { name: 'Retry' } });
      expect(committed(file)).toEqual([{ ...before[0], name: 'Retry' }, ...before.slice(1)]);
      resumed.disconnect();
    });
  });
});

// Value: protects=per-host refusal, including after startup; fails_when=bad data is silently
// replaced, every room fails, or retry cannot recover; no_claim=repair of damaged storage.
test('a corrupt library refuses only its host and leaves the bytes untouched', async () => {
  await disposable(async (root) => {
    const { host, other, file } = await installation(root);
    await running(true, async ({ baseUrl: origin }) => {
      const cookie = await claim(origin, host);
      const { room } = await lobby(origin, cookie);
      await room.act({ type: 'remove_bot', botId: 'Old3' });
      room.disconnect();
    });
    const saved = readFileSync(file);
    const broken = '{"version":1,"bots":[';
    writeFileSync(file, broken);
    await running(true, async ({ baseUrl: origin }) => {
      const cookie = await login(origin);
      const denied = await roomRequest(origin, cookie, 'create', { name: 'Broken' });
      expect(denied.status).toBe(500);
      expect(await denied.json()).toEqual({ error: wire.en.botLibraryOpenFailed });
      const healthy = await lobby(origin, await claim(origin, other, 'second'));
      expect(savedFields(healthy.room.view)).toEqual(legacy);
      expect(readFileSync(file, 'utf8')).toBe(broken);
      writeFileSync(file, saved);
      const restored = await lobby(origin, cookie, 'Broken');
      expect(ids(restored.room.view)).toEqual(['Old1', 'Old2']);
      restored.room.disconnect();
      healthy.room.disconnect();
    });
  });
});
