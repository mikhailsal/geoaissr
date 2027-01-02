import { expect, test } from 'bun:test';
import { readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { defaultAvatar } from '../../shared/avatar.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import { botLibrariesDir, botLibraryFile } from '../paths.ts';
import { Barrier } from './barrier.ts';
import { openBotLibrary } from './bot-library.ts';
import { validateFiles } from './preflight.ts';
import { claimed, disposable, pathsAt } from './recovery-fixture.ts';
import { installGuard } from './write-contract.ts';

function slot(id: string): BotSlotConfig {
  return {
    id,
    name: 'Original',
    avatar: defaultAvatar(true),
    color: 'p-1',
    enabled: true,
    harness: 'claude',
    model: 'brain',
    effort: 'medium',
    moveLimit: 2,
    imageSize: 400,
    budgetSec: 120,
    difficultyPreset: 'custom',
    personalityPreset: 'neutral',
    personalityText: '',
    playStyle: 'detective',
    eyes: { harness: 'codex', model: 'eyes' },
    eyesEffort: 'medium',
    winResetAt: '2026-12-23T08:00:00Z',
    lastVisionCheck: {
      checkedAt: '2026-12-23T08:00:00Z',
      elapsedMs: 123,
      effort: 'medium',
      imageSize: 400,
      model: 'brain',
      passed: true,
    },
  };
}

// Value: protects=one-time initialization; fails_when=provider slots leak or fields change; no_claim=runtime availability
test('profile seeds preserve order and disabled settings, filtering both API roles for nonowners', async () => {
  await disposable((root) => {
    const paths = pathsAt(root);
    const disabled = { ...slot('disabled'), enabled: false };
    const brain: BotSlotConfig = { ...slot('provider'), enabled: false, harness: 'api' };
    const eyes: BotSlotConfig = { ...slot('other'), eyes: { harness: 'api', model: 'private' } };
    const seed = [disabled, brain, slot('custom'), eyes];
    const owner = openBotLibrary(paths, 'owner', true, seed);
    expect(owner.bots).toEqual(seed);
    const profileId = '../legacy/id';
    expect(path.dirname(botLibraryFile(paths, profileId))).toBe(botLibrariesDir(paths));
    const host = openBotLibrary(paths, profileId, false, seed);
    expect(host.bots).toEqual([disabled, slot('custom')]);
    expect(() => {
      host.commit([eyes]);
    }).toThrow();
    expect(() => {
      host.commit([brain]);
    }).toThrow();
    expect(() => openBotLibrary(paths, 'owner', false, seed)).toThrow();
    host.commit([slot('custom')]);
    expect(openBotLibrary(paths, profileId, false, seed).bots).toEqual([slot('custom')]);
    expect(openBotLibrary(paths, 'owner', true, []).bots).toEqual(seed);
  });
});

// Value: protects=empty list and revision; fails_when=seeded bots return or a stale room wins; no_claim=server lifecycle
test('a committed empty library is durable and even ABA changes invalidate older writers', async () => {
  await disposable((root) => {
    const paths = pathsAt(root);
    const open = () => openBotLibrary(paths, 'profile', false, [slot('base')]);
    const stale = open();
    const current = open();
    current.commit([]);
    expect(open().bots).toEqual([]);
    current.commit(stale.bots);
    expect(() => {
      stale.commit([]);
    }).toThrow();
    expect(open().bots).toEqual([slot('base')]);
    current.commit([]);
    expect(open().bots).toEqual([]);
  });
});

// Value: protects=copy identity and capacity; fails_when=IDs collide or slots truncate; no_claim=lobby copy policy
test('distinct copies survive by value and invalid edits leave the prior bytes intact', async () => {
  await disposable((root) => {
    const paths = pathsAt(root);
    const original = slot('original');
    const open = () => openBotLibrary(paths, 'profile', true, [original]);
    const library = open();
    const next = Array.from({ length: 11 }, (_, i) => slot(`copy-${i}`));
    next.unshift(original);
    const expected = structuredClone(next);
    library.commit(next);
    if (original.eyes) original.eyes.model = 'other';
    expect(library.bots).toEqual([slot('original')]);
    const file = botLibraryFile(paths, 'profile');
    const before = readFileSync(file);
    expect(() => {
      library.commit([original, slot('original')]);
    }).toThrow();
    expect(() => {
      library.commit([...next, slot('overflow')]);
    }).toThrow();
    const eyes = { harness: 'api', model: 'm', token: 'invalid' } as const;
    expect(() => {
      library.commit([{ ...original, eyes }]);
    }).toThrow();
    expect(readFileSync(file)).toEqual(before);
    expect(open().bots).toEqual(expected);
    library.commit([original]);
    expect(open().bots).toEqual([original]);
  });
});

// Value: protects=profile-local failure; fails_when=an unreadable library is replaced or treated as missing; no_claim=UI errors
test('corrupt, future, misplaced and symlinked documents are neither followed nor overwritten', async () => {
  await disposable(async (root) => {
    const paths = pathsAt(root);
    const { owner, host } = await claimed(root);
    const open = () => openBotLibrary(paths, owner.profileId, true, [slot('a')]);
    const first = open();
    const file = botLibraryFile(paths, owner.profileId);
    const other = botLibraryFile(paths, host.profileId);
    expect(() => validateFiles(paths)).not.toThrow();
    const doc = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    for (const invalid of [
      '{',
      'null',
      JSON.stringify({ ...doc, version: 2 }),
      JSON.stringify({ ...doc, profileId: host.profileId }),
      JSON.stringify({ ...doc, bots: [slot('a'), slot('a')] }),
      JSON.stringify({ ...doc, bots: [{ ...slot('a'), credential: 'invalid' }] }),
    ]) {
      writeFileSync(file, invalid);
      expect(open).toThrow();
      expect(() => {
        first.commit([]);
      }).toThrow();
      expect(() => validateFiles(paths)).toThrow();
      expect(openBotLibrary(paths, host.profileId, false, [slot('b')]).bots).toEqual([slot('b')]);
      expect(readFileSync(file, 'utf8')).toBe(invalid);
    }
    unlinkSync(file);
    symlinkSync(other, file);
    expect(open).toThrow();
    expect(() => validateFiles(paths)).toThrow();
    expect(openBotLibrary(paths, host.profileId, false, []).bots).toEqual([slot('b')]);
  });
});

// Value: protects=owner-only API slots; fails_when=inventory trusts the library instead of the registry; no_claim=provider access
test('full inventory checks both disabled API roles against the registered installation owner', async () => {
  await disposable(async (root) => {
    const paths = pathsAt(root);
    const { owner, host } = await claimed(root);
    const brain: BotSlotConfig = { ...slot('brain'), enabled: false, harness: 'api' };
    const eyes: BotSlotConfig = {
      ...slot('eyes'),
      enabled: false,
      eyes: { harness: 'api', model: 'private' },
    };
    openBotLibrary(paths, owner.profileId, true, [brain, eyes]);
    openBotLibrary(paths, host.profileId, false, [slot('custom')]);
    expect(() => validateFiles(paths)).not.toThrow();
    const file = botLibraryFile(paths, host.profileId);
    const doc = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    for (const bot of [brain, eyes]) {
      writeFileSync(file, JSON.stringify({ ...doc, bots: [bot] }));
      expect(() => validateFiles(paths)).toThrow();
      expect(() => validateFiles(paths, false, 'startup')).not.toThrow();
    }
  });
});

// Value: protects=release write projection; fails_when=unknown sidecars bypass the stable adapter; no_claim=live migration
test('a stable reader that rejects libraries prevents any publication', async () => {
  await disposable((root) => {
    const paths = pathsAt(root);
    const open = () => openBotLibrary(paths, 'a', true, [slot('a')]);
    const library = open();
    const stores: string[] = [];
    const uninstall = installGuard(paths, {
      barrier: new Barrier(),
      beforeProfile: () => undefined,
      beforeEnrollment: () => Promise.resolve(),
      project: (store) => {
        stores.push(store);
        throw new Error('Unsupported document');
      },
    });
    try {
      expect(() => {
        library.commit([]);
      }).toThrow();
      expect(() => openBotLibrary(paths, 'b', false, [])).toThrow();
      expect(stores).toEqual(['botLibraries', 'botLibraries']);
    } finally {
      uninstall();
    }
    expect(open().bots).toEqual([slot('a')]);
    expect(openBotLibrary(paths, 'b', false, [slot('b')]).bots).toEqual([slot('b')]);
  });
});
