import { expect, test } from 'bun:test';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDefaultSettings } from '../../shared/storage-schemas.ts';
import { readPair, activeBuild } from './installation.ts';
import { transition } from './migrations/registry.ts';
import { command, disposable, pathsAt, snapshot } from './recovery-fixture.ts';
import { activate } from './staging.ts';
import { canonical } from './identity.ts';
import { openStorage } from './online.ts';
import { ProfileStore } from './profiles.ts';
import { AccountStore } from '../accounts/store.ts';
import { normalizedInventory, validateFiles } from './preflight.ts';
import { checkWrite, installGuard } from './write-contract.ts';
import { Barrier } from './barrier.ts';

const cli = { fake: true, noTunnel: true, noOpen: true, port: 0, publicUrl: null };
const step = { id: 'map-v2', from: 1, to: 2, digest: 'a'.repeat(64) };

// Value: protects=immutable migration history; fails_when=the same number is trusted despite a changed ID or digest; no_claim=module semantics.
test('divergent histories cannot be joined', () => {
  expect(() => transition([step], [{ ...step, digest: 'b'.repeat(64) }])).toThrow();
  expect(() => transition([step], [{ ...step, id: 'other' }])).toThrow();
  expect(() => transition([], [step, step])).toThrow();
  const second = { ...step, from: 2, to: 3, id: 'next' };
  expect(transition([step, second], [])).toEqual({ reverse: true, steps: [second, step] });
});

// Value: protects=canonical digests; fails_when=integer-like or unicode keys sort differently; no_claim=duplicate key support.
test('canonical keys use UTF-8 byte order and arrays retain multiplicity', () => {
  expect(canonical({ '2': 1, '10': true, '😀': 1, я: [2, 1, 1] })).toBe(
    '{"10":true,"2":1,"я":[2,1,1],"😀":1}',
  );
});

// Value: protects=legacy map semantics; fails_when=equivalent v1 and v2 values compare unequal; no_claim=permission to discard the original representation.
test('normalize only the supported legacy map encoding', async () => {
  await disposable((root) => {
    const paths = pathsAt(root);
    mkdirSync(paths.configDir);
    const { map: _map, ...settings } = createDefaultSettings();
    writeFileSync(
      paths.settingsFile,
      JSON.stringify({ ...settings, version: 1, region: 'airports' }),
    );
    const before = normalizedInventory(paths);
    const raw = validateFiles(paths);
    writeFileSync(
      paths.settingsFile,
      JSON.stringify({ ...settings, map: 'airports', region: 'world' }),
    );
    expect(normalizedInventory(paths)).toEqual(before);
    expect(validateFiles(paths)).not.toEqual(raw);
  });
});

// Value: protects=one active generation after interruption; fails_when=both or neither can serve around pointer publication; no_claim=hardware write ordering.
test.each(['before-pointer', 'after-pointer'])(
  'interruption at %s leaves one active pair',
  async (point) => {
    await disposable((root) => {
      const source = join(root, 'source'),
        out = join(root, 'out');
      command(source, 'init');
      command(source, 'restore', snapshot(source), '--out', out);
      const paths = pathsAt(source);
      const previous = readPair(paths);
      expect(() =>
        activate(paths, previous, out, (stage) => {
          if (stage === point) throw new Error('interrupted');
        }),
      ).toThrow('interrupted');
      const live = point === 'before-pointer' ? source : out;
      const retired = live === source ? out : source;
      expect(activeBuild(readPair(pathsAt(live)))).toBe(previous.stableBuild);
      expect(() => openStorage(pathsAt(retired), cli)).toThrow();
      openStorage(pathsAt(live), cli).release();
    });
  },
);

// Value: protects=replay log visibility; fails_when=log differences go unreported or prevent lossless account recovery; no_claim=log merging.
test('log-only changes produce an explicit warning', async () => {
  await disposable((root) => {
    const paths = pathsAt(join(root, 'base'));
    command(join(root, 'base'), 'init');
    const id = snapshot(join(root, 'base'));
    mkdirSync(paths.logsDir);
    appendFileSync(join(paths.logsDir, '2025-01-01.jsonl'), 'log');
    const result = command(join(root, 'base'), 'restore', id, '--out', join(root, 'next'));
    expect(result.warnings).toEqual(['logs_changed']);
    expect(result.blockers).toEqual([]);
  });
});

// Value: protects=first enrollment; fails_when=a failed mandatory snapshot permits a v2 write; no_claim=scheduled retries.
test('failed mandatory backup leaves the legacy registry untouched', async () => {
  await disposable(async (root) => {
    const paths = pathsAt(root);
    const profiles = new ProfileStore(paths.profilesFile);
    const profile = await profiles.create({ nick: 'Account', color: 'p-1', role: 'host' });
    command(root, 'init');
    const before = readFileSync(paths.profilesFile, 'utf8');
    paths.backupRoot = join(root, 'unavailable');
    writeFileSync(paths.backupRoot, 'blocked');
    const lock = openStorage(paths, cli);
    try {
      const accounts = new AccountStore(profiles, 'bootstrap');
      const result = await accounts
        .enroll({
          bootstrap: 'bootstrap',
          login: 'host',
          code: profile.profileToken,
          password: 'password-2026',
        })
        .catch((e: unknown) => e);
      expect(result).toMatchObject({ code: 'GEO_BACKUP_FAILED' });
      expect(readFileSync(paths.profilesFile, 'utf8')).toBe(before);
      expect(profiles.getByToken(profile.profileToken)).toBeDefined();
    } finally {
      lock.release();
    }
  });
});

// Value: protects=writer projection; fails_when=an omitted field reaches publication; no_claim=adapter process deadlines.
test('a lossy target projection is rejected before publication', async () => {
  await disposable((root) => {
    const paths = pathsAt(root);
    const release = installGuard(paths, {
      barrier: new Barrier(),
      beforeProfile() {},
      async beforeEnrollment() {
        await Promise.resolve();
      },
      project: () => ({ version: 1 }),
    });
    try {
      expect(() => {
        checkWrite(paths.profilesFile, 'profiles', { version: 1, profiles: [] });
      }).toThrow();
    } finally {
      release();
    }
  });
});
