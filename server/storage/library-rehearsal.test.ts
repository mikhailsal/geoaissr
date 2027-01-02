import { expect, spyOn, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultAvatar } from '../../shared/avatar.ts';
import type { ClientViewState } from '../../shared/protocol.ts';
import type { BotSlotConfig, StoredProfile } from '../../shared/storage-schemas.ts';
import {
  claim,
  connectRoom,
  createRoom,
  disposable,
  login,
  select,
} from '../cli/bot-library-rehearsal.ts';
import { parseStartArgs } from '../cli/preflight.ts';
import { startGeoServer } from '../cli/start.ts';
import { candidate, stable } from './admission-fixture.ts';
import { buildId } from './identity.ts';
import { ProfileStore } from './profiles.ts';

const first: BotSlotConfig = {
  id: 'legacy-one',
  name: 'Old1',
  color: 'p-5',
  enabled: true,
  harness: 'codex',
  model: 'gpt-5.4',
  effort: 'medium',
  moveLimit: 4,
  imageSize: 400,
  budgetSec: 110,
  difficultyPreset: 'custom',
  personalityPreset: 'scientist',
  personalityText: 'Check the road signs.',
};
const legacy: BotSlotConfig[] = [
  first,
  {
    ...first,
    id: 'legacy-two',
    name: 'Old2',
    avatar: defaultAvatar(true),
    color: 'p-6',
    enabled: false,
    winResetAt: '2026-08-03T15:00:00.000Z',
  },
  {
    ...first,
    id: 'legacy-three',
    name: 'Old3',
    color: 'p-7',
    playStyle: 'detective',
    eyes: { harness: 'codex', model: 'gpt-5.4-mini' },
    eyesEffort: 'high',
    lastVisionCheck: {
      passed: true,
      elapsedMs: 123,
      model: 'gpt-5.4-mini',
      effort: 'high',
      imageSize: 400,
      checkedAt: '2026-08-03T15:05:00.000Z',
    },
  },
];

// Write the v0.7.47 wire format, not the current defaults or settings writer.
async function installation(source: string, backup: string, names: string[]) {
  const paths = select(source);
  mkdirSync(paths.configDir, { recursive: true, mode: 0o700 });
  const settings = {
    version: 2,
    rounds: 5,
    roundDurationSec: 120,
    moveEnabled: true,
    map: 'standard',
    region: 'world',
    replyLanguage: 'en',
    aiWaitWindowSec: 20,
    showMatchStandings: true,
    pauseEveryRounds: 1,
    pushEnabled: false,
    pushSeconds: 15,
    allowBotPush: true,
    countryBonusEnabled: false,
    countryMultiplier: 1.3,
    countryScoreCap: 4000,
    roundGrowthEnabled: false,
    roundGrowthPercent: 5,
    roundGrowthStartRound: 2,
    bots: legacy,
  };
  writeFileSync(paths.settingsFile, JSON.stringify(settings), { mode: 0o600 });
  const store = new ProfileStore(paths.profilesFile);
  const hosts: StoredProfile[] = [];
  for (const nick of names) {
    hosts.push(await store.create({ nick, color: 'p-2', role: 'host', diagnosticsAccepted: true }));
  }
  stable(source, backup, 'init');
  return hosts;
}

// Use the live admission protocol on disposable roots only. Rehearsal-mode
// installations cannot prove or promote another build.
async function serve<T>(
  root: string,
  backupRoot: string,
  run: (origin: string) => Promise<T>,
  start = startGeoServer,
) {
  select(root);
  const cli = parseStartArgs(['--fake', '--rooms', '--no-open', '--no-tunnel']);
  const banner = spyOn(console, 'log').mockImplementation(() => {});
  try {
    const server = await start(
      { ...cli, port: 0, backupRoot },
      { skipClientBuild: true, installProcessHandlers: false },
    );
    try {
      return await run(server.baseUrl);
    } finally {
      await server.stop();
    }
  } finally {
    banner.mockRestore();
  }
}

function slots(view: ClientViewState): BotSlotConfig[] {
  expect(view.viewerIsHost).toBe(true);
  return view.bots.map(({ wins6h: _wins, preferredColor, ...bot }) => ({
    ...bot,
    color: preferredColor ?? bot.color,
  }));
}

type HostRoom = Awaited<ReturnType<typeof connectRoom>>;

async function withHost<T>(
  origin: string,
  name: string,
  profile: StoredProfile | undefined,
  run: (room: HostRoom) => T | Promise<T>,
) {
  const cookie = profile ? await claim(origin, profile, name) : await login(origin, name);
  const roomId = await createRoom(origin, cookie, `${name} room`);
  const room = await connectRoom(origin, cookie, roomId);
  try {
    return await run(room);
  } finally {
    room.disconnect();
  }
}

async function saveFourth(room: HostRoom) {
  expect(slots(room.view)).toEqual(legacy);
  await room.act({ type: 'add_bot' });
  const added = await room.until((view) => view.bots.length === 4);
  const fourth = added.bots[3];
  if (!fourth) throw new Error('Missing fourth slot');
  expect(legacy.map((slot) => slot.id)).not.toContain(fourth.id);
  const patch = {
    name: 'New4',
    enabled: false,
    harness: 'codex',
    model: 'gpt-5.4',
    budgetSec: 144,
    personalityText: 'Start with the terrain.',
  } as const;
  await room.act({ type: 'update_bot', botId: fourth.id, patch });
  const saved = slots(await room.until((view) => view.bots[3]?.name === patch.name));
  expect(saved.slice(0, 3)).toEqual(legacy);
  expect(saved[3]).toMatchObject({ id: fourth.id, ...patch });
  return saved;
}

async function reopen(origin: string, name: string, expected: BotSlotConfig[]) {
  await withHost(origin, name, undefined, (room) => {
    expect(slots(room.view)).toEqual(expected);
  });
}

function verifiedBackup(source: string, backup: string) {
  const { snapshotId } = stable(source, backup, 'backup');
  if (!snapshotId) throw new Error('Backup did not return a snapshot ID');
  expect(stable(source, backup, 'verify', snapshotId).snapshotId).toBe(snapshotId);
  return snapshotId;
}

// Value: protects=claimed host's full list across release promotion; fails_when=legacy IDs or acknowledged edits change on upgrade; no_claim=old room file recovery.
test('v0.7.47 installation slots plus New4 survive promotion to another library-aware build', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    const backup = join(root, 'backups');
    const next = join(root, 'promoted');
    const [host] = await installation(source, backup, ['Returning host']);
    const expected = await serve(source, backup, (origin) =>
      withHost(origin, 'returning', host, saveFourth),
    );
    verifiedBackup(source, backup);
    const build = candidate(root, 'reversible');
    expect(buildId(build)).not.toBe(buildId());
    stable(source, backup, 'migrate', '--target', build, '--out', next, '--promote-stable');
    stable(source, backup, 'activate', '--out', next);
    // Run the promoted server itself: the original build must not open this generation.
    const promoted = (await import(
      join(build, 'server/cli/start.ts')
    )) as typeof import('../cli/start.ts');
    await serve(
      next,
      backup,
      (origin) => reopen(origin, 'returning', expected),
      promoted.startGeoServer,
    );
  });
});

// Value: protects=private lists in a validated snapshot; fails_when=restore reseeds either host or shares edits by legacy ID; no_claim=restoring live rooms.
test('both hosts sign in to their exact saved lists after backup, verify, restore and activate', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    const backup = join(root, 'backups');
    const restored = join(root, 'restored');
    const [alpha, beta] = await installation(source, backup, ['First host', 'Second host']);
    const second = [{ ...first, name: 'Private' }, ...legacy.slice(1)];
    const saved = await serve(source, backup, async (origin) => {
      const list = await withHost(origin, 'alpha', alpha, saveFourth);
      await withHost(origin, 'beta', beta, async (room) => {
        expect(slots(room.view)).toEqual(legacy);
        await room.act({ type: 'update_bot', botId: first.id, patch: { name: 'Private' } });
        expect(slots(await room.until((v) => v.bots[0]?.name === 'Private'))).toEqual(second);
      });
      return list;
    });
    const id = verifiedBackup(source, backup);
    // Activation requires a lossless restore, so leave the source closed after backup.
    expect(stable(source, backup, 'restore', id, '--out', restored).blockers).toEqual([]);
    stable(source, backup, 'activate', '--out', restored);
    await serve(restored, backup, async (origin) => {
      await reopen(origin, 'alpha', saved);
      await reopen(origin, 'beta', second);
    });
  });
});
