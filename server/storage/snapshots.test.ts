import { afterEach, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { emptyRegistry, privateProfilesSchema } from '../accounts/store-schema';
import { botLibrariesDir, botLibraryFile, resolveAppPaths } from '../paths';
import { openBotLibrary } from './bot-library';
import type { State } from './identity';
import { readMatchRecords } from './matches';
import { ProfileStore } from './profiles';
import { claimed, read } from './recovery-fixture';
import { player, record } from './statistics-fixtures';
import { copySnapshot, inventory, list, prune, remove, snapshot, verify } from './snapshots';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'geoaissr-snapshot-'));
  roots.push(root);
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(root, 'config'),
    GEOAISSR_DATA_DIR: path.join(root, 'data'),
  });
  mkdirSync(paths.configDir);
  mkdirSync(paths.dataDir);
  const state: State = {
    version: 1,
    installationId: randomUUID(),
    generation: randomUUID(),
    mode: 'live',
    stableBuild: 'a'.repeat(64),
    profileExpected: false,
    roots: { config: paths.configDir, data: paths.dataDir },
    applied: [],
  };
  return { root, paths, state };
}
function backup(f: ReturnType<typeof fixture>) {
  return snapshot(f.paths, f.state, 'a'.repeat(64), 'pre-adoption');
}

// Value: protects=complete recovery points; fails_when=valid backups cannot be verified; no_claim=live migration safety.
test('creates and verifies a snapshot', () => {
  const f = fixture();
  const m = backup(f);
  expect(verify(f.paths, m.id)).toEqual(m);
  expect(list(f.paths)).toHaveLength(1);
  expect(m.absent).toContain('data/profiles.json');
});
// Value: protects=integrity; fails_when=modified payload is accepted; no_claim=authenticity against a malicious operator.
test('rejects corrupted payload', () => {
  const f = fixture();
  mkdirSync(f.paths.logsDir);
  writeFileSync(path.join(f.paths.logsDir, '2020-01-02.jsonl'), 'original');
  const m = backup(f);
  writeFileSync(path.join(f.paths.backupRoot, m.id, 'data/logs/2020-01-02.jsonl'), 'changed');
  expect(() => verify(f.paths, m.id)).toThrow();
  expect(list(f.paths)).toHaveLength(0);
});
// Value: protects=path confinement; fails_when=traversal identifiers are accepted; no_claim=host filesystem security.
test('rejects traversal identifiers', () => {
  const f = fixture();
  expect(() => verify(f.paths, '../outside')).toThrow();
});
// Value: protects=manifest completeness; fails_when=undeclared files are accepted; no_claim=external backup durability.
test('rejects undeclared payloads', () => {
  const f = fixture();
  const m = backup(f);
  writeFileSync(path.join(f.paths.backupRoot, m.id, 'extra'), 'x');
  expect(() => verify(f.paths, m.id)).toThrow();
});
// Value: protects=private source boundaries; fails_when=symlinked payload is copied; no_claim=concurrent adversarial filesystem changes.
test('rejects a symlink in source', () => {
  const f = fixture();
  symlinkSync('/etc/passwd', f.paths.profilesFile);
  expect(() => backup(f)).toThrow();
  expect(list(f.paths)).toHaveLength(0);
});
// Value: protects=online time budget; fails_when=expired capture publishes a backup; no_claim=write barrier behavior.
test('expired deadline leaves no published snapshot', () => {
  const f = fixture();
  expect(() => snapshot(f.paths, f.state, 'a'.repeat(64), 'scheduled', -1)).toThrow();
  expect(list(f.paths)).toHaveLength(0);
});
// Value: protects=last recovery point; fails_when=the only verified backup is deleted; no_claim=offsite redundancy.
test('refuses deletion of the last verified backup', () => {
  const f = fixture();
  const m = backup(f);
  expect(() => {
    remove(f.paths, m.id, new Set());
  }).toThrow();
  expect(verify(f.paths, m.id).id).toBe(m.id);
});
// Value: protects=receipt references; fails_when=protected backup is removed; no_claim=receipt discovery.
test('honors protected backup identifiers', () => {
  const f = fixture();
  const m = backup(f);
  backup(f);
  expect(() => {
    remove(f.paths, m.id, new Set([m.id]));
  }).toThrow();
});
// Value: protects=recovery payloads; fails_when=copy differs from verified snapshot; no_claim=activation or metadata rebinding.
test('copies verified files into a separate staging pair', () => {
  const f = fixture();
  mkdirSync(f.paths.logsDir);
  writeFileSync(path.join(f.paths.logsDir, '2021-02-03.jsonl'), 'log');
  const m = backup(f);
  const dest = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(f.root, 'out/config'),
    GEOAISSR_DATA_DIR: path.join(f.root, 'out/data'),
  });
  copySnapshot(f.paths, m.id, dest);
  expect(readFileSync(path.join(dest.logsDir, '2021-02-03.jsonl'), 'utf8')).toBe('log');
  expect(inventory(dest)).toEqual(inventory(f.paths));
});
// Value: protects=manual backups; fails_when=retention expires manual snapshots; no_claim=scheduled retention by calendar.
test('prune preserves transition snapshots', () => {
  const f = fixture();
  backup(f);
  backup(f);
  prune(f.paths);
  expect(list(f.paths)).toHaveLength(2);
});
// Value: protects=failed backup isolation; fails_when=filesystem publication failure produces a recovery point; no_claim=all interruption points.
test('fails closed when backup root is a file', () => {
  const f = fixture();
  writeFileSync(f.paths.backupRoot, 'not a directory');
  expect(() => backup(f)).toThrow();
});

// Value: protects=retention coverage; fails_when=older scheduled backups displace daily recovery points; no_claim=offsite retention.
test('retains the latest scheduled backup for each day and week', () => {
  const f = fixture();
  const state: State = { ...f.state, controlRoot: path.join(f.root, 'control') };
  writeFileSync(f.paths.stateFile, JSON.stringify(state));
  writeFileSync(
    f.paths.pairFile,
    JSON.stringify({
      version: 1,
      installationId: state.installationId,
      generation: state.generation,
    }),
  );
  const ids: string[] = [];
  for (let day = 0; day < 17; day++) {
    const m = snapshot(f.paths, state, 'a'.repeat(64), 'scheduled');
    ids.push(m.id);
    const file = path.join(f.paths.backupRoot, m.id, 'manifest.json');
    const changed = { ...m, createdAtUtc: new Date(Date.UTC(2025, 0, 1 + day)).toISOString() };
    writeFileSync(file, JSON.stringify(changed));
  }
  prune(f.paths);
  const kept = new Set(list(f.paths).map((m) => m.id));
  for (const id of ids.slice(-14)) expect(kept.has(id)).toBe(true);
  expect(kept.size).toBeLessThan(17);
});

// Value: protects=stored replay; fails_when=restore loses a frozen comparison or rejects an old record; no_claim=live activation.
test('snapshot restores interrupted comparisons alongside records without evidence', async () => {
  const f = fixture();
  const profile = await new ProfileStore(f.paths.profilesFile).create({
    nick: 'Саша',
    color: 'p-1',
    role: 'host',
  });
  const old = record('10', [player('p', profile.profileId)]);
  const replay = record('11', [player('p', profile.profileId)]);
  replay.map = 'dejavu';
  replay.plannedRounds = 3;
  replay.completed = false;
  replay.stopReason = 'Общие панорамы закончились.';
  const answer = replay.rounds[0]?.answers?.[0];
  if (!answer) throw new Error('Expected archived answer');
  answer.previous = {
    seenAtMs: 9000,
    pin: { lat: 14, lng: 125 },
    distanceKm: 250,
    camera: { mode: 'nmpz' },
    outcome: 'automatic',
  };
  writeFileSync(f.paths.matchesFile, `${JSON.stringify(old)}\n${JSON.stringify(replay)}\n`);
  const saved = backup(f);
  const dest = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(f.root, 'out/config'),
    GEOAISSR_DATA_DIR: path.join(f.root, 'out/data'),
  });
  copySnapshot(f.paths, saved.id, dest);
  expect(new ProfileStore(dest.profilesFile).getById(profile.profileId)).toEqual(profile);
  const { records } = readMatchRecords(dest.matchesFile);
  expect(records).toHaveLength(2);
  expect(records[0]?.rounds[0]?.answers?.[0]?.previous).toBeUndefined();
  expect(records[1]?.rounds[0]?.answers?.[0]?.previous).toEqual(answer.previous);
  expect(records[1]?.stopReason).toBe(replay.stopReason);
});

// Value: protects=validated restore and legacy inventory; fails_when=a library vanishes or changes undetected; no_claim=room restart
test('snapshot inventory includes only published libraries, with no new fixed absent entries', async () => {
  const f = fixture();
  const { owner, host } = await claimed(f.root);
  const old = backup(f);
  const oldInventory = inventory(f.paths);
  const dir = botLibrariesDir(f.paths);
  mkdirSync(dir);
  writeFileSync(path.join(dir, `.${randomUUID()}.tmp`), 'unpublished');
  expect(inventory(f.paths)).toEqual(oldInventory);
  openBotLibrary(f.paths, owner.profileId, true, []);
  openBotLibrary(f.paths, host.profileId, false, []);
  const current = backup(f);
  expect(current.absent).toEqual(old.absent);
  expect(verify(f.paths, old.id)).toEqual(old);
  const dest = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(f.root, 'restored-config'),
    GEOAISSR_DATA_DIR: path.join(f.root, 'restored-data'),
  });
  copySnapshot(f.paths, current.id, dest);
  expect(inventory(dest)).toEqual(inventory(f.paths));
  for (const id of [owner.profileId, host.profileId]) {
    const name = path.basename(botLibraryFile(f.paths, id));
    expect(current.storageVersions[`data/bot-libraries/${name}`]).toBe(1);
    expect(readFileSync(botLibraryFile(dest, id))).toEqual(
      readFileSync(botLibraryFile(f.paths, id)),
    );
  }
  const name = path.basename(botLibraryFile(f.paths, owner.profileId));
  writeFileSync(path.join(f.paths.backupRoot, current.id, 'data', 'bot-libraries', name), '{}');
  expect(() => verify(f.paths, current.id)).toThrow();
});

// Value: protects=backup validation; fails_when=a corrupt or misfiled profile library passes; no_claim=room admission
test('invalid library content or unexpected files block snapshot publication', async () => {
  const f = fixture();
  const { owner, host } = await claimed(f.root);
  openBotLibrary(f.paths, host.profileId, false, []);
  const file = botLibraryFile(f.paths, host.profileId);
  const bytes = readFileSync(file);
  const doc = JSON.parse(bytes.toString()) as Record<string, unknown>;
  for (const invalid of [
    { ...doc, version: 2 },
    { ...doc, profileId: owner.profileId },
    { ...doc, extra: true },
  ]) {
    writeFileSync(file, JSON.stringify(invalid));
    expect(() => backup(f)).toThrow();
    expect(list(f.paths)).toHaveLength(0);
  }
  writeFileSync(file, bytes);
  writeFileSync(path.join(botLibrariesDir(f.paths), 'unexpected.json'), bytes);
  expect(() => backup(f)).toThrow();
  expect(list(f.paths)).toHaveLength(0);
});

// Value: protects=library ownership on restore; fails_when=an orphaned list can be backed up; no_claim=room admission
test('even empty libraries require a valid account claim, not just a matching profile', async () => {
  const f = fixture();
  const { host } = await claimed(f.root);
  const file = f.paths.profilesFile;
  const accounts = privateProfilesSchema.parse(read(file));
  const unclaimed = {
    ...accounts,
    registry: {
      ...emptyRegistry(),
      accounts: accounts.registry.accounts.filter((a) => a.profileId !== host.profileId),
    },
  };
  expect(privateProfilesSchema.safeParse(unclaimed).success).toBe(true);
  openBotLibrary(f.paths, host.profileId, false, []);
  unlinkSync(file);
  expect(() => backup(f)).toThrow();
  expect(list(f.paths)).toHaveLength(0);
  for (const invalid of [
    { version: 1, profiles: accounts.profiles },
    { ...accounts, registry: emptyRegistry() },
    unclaimed,
  ]) {
    writeFileSync(file, JSON.stringify(invalid));
    expect(() => backup(f)).toThrow();
    expect(list(f.paths)).toHaveLength(0);
  }
  writeFileSync(file, JSON.stringify(accounts));
  const saved = backup(f);
  expect(verify(f.paths, saved.id)).toEqual(saved);
});
