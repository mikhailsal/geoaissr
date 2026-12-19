import { afterEach, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveAppPaths } from '../paths';
import type { State } from './identity';
import { list, prune, remove, snapshot, verify, type SnapshotPoint } from './snapshots';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'geoaissr-snapshot-fault-'));
  roots.push(root);
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(root, 'config'),
    GEOAISSR_DATA_DIR: path.join(root, 'data'),
  });
  mkdirSync(paths.configDir);
  mkdirSync(paths.dataDir);
  mkdirSync(paths.logsDir);
  const log = path.join(paths.logsDir, '2025-01-01.jsonl');
  writeFileSync(log, 'unchanged');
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
  return { paths, state, log };
}
const points: SnapshotPoint[] = [
  'before-file-sync',
  'after-file-sync',
  'before-verification',
  'after-verification',
  'before-rename',
  'after-rename',
  'before-directory-sync',
  'after-directory-sync',
];
for (const point of points) {
  // Value: protects=complete recovery points; fails_when=interruption publishes partial data or changes source; no_claim=power-loss durability of the filesystem.
  test(`interruption at ${point} leaves source or verified snapshot`, () => {
    const f = fixture();
    let reached = false;
    expect(() =>
      snapshot(f.paths, f.state, 'a'.repeat(64), 'pre-adoption', undefined, (current) => {
        if (current === point) {
          reached = true;
          throw new Error('interrupted');
        }
      }),
    ).toThrow();
    expect(reached).toBe(true);
    expect(readFileSync(f.log, 'utf8')).toBe('unchanged');
    const published = list(f.paths);
    const afterRename = ['after-rename', 'before-directory-sync', 'after-directory-sync'];
    expect(published).toHaveLength(afterRename.includes(point) ? 1 : 0);
    for (const item of published) expect(verify(f.paths, item.id)).toEqual(item);
  });
}
// Value: protects=mandatory backup; fails_when=out-of-space is accepted as success; no_claim=kernel filesystem behavior.
test('ENOSPC while writing prevents publication', () => {
  const f = fixture();
  expect(() =>
    snapshot(f.paths, f.state, 'a'.repeat(64), 'pre-adoption', undefined, (point) => {
      if (point === 'before-file-sync') throw Object.assign(new Error('full'), { code: 'ENOSPC' });
    }),
  ).toThrow();
  expect(list(f.paths)).toHaveLength(0);
  expect(readFileSync(f.log, 'utf8')).toBe('unchanged');
});
// Value: protects=manifest consistency; fails_when=declared storage versions disagree with payload; no_claim=manifest authenticity.
test('rejects changed storage version inventory', () => {
  const f = fixture();
  const m = snapshot(f.paths, f.state, 'a'.repeat(64), 'pre-adoption');
  writeFileSync(
    path.join(f.paths.backupRoot, m.id, 'manifest.json'),
    JSON.stringify({
      ...m,
      storageVersions: { 'data/profiles.json': 99 },
    }),
  );
  expect(() => verify(f.paths, m.id)).toThrow();
});
// Value: protects=private backups; fails_when=world-readable payloads qualify as verified; no_claim=protection from privileged users.
test('rejects a snapshot with a public payload', () => {
  const f = fixture();
  const m = snapshot(f.paths, f.state, 'a'.repeat(64), 'pre-adoption');
  chmodSync(path.join(f.paths.backupRoot, m.id, 'data/logs/2025-01-01.jsonl'), 0o644);
  expect(() => verify(f.paths, m.id)).toThrow();
});
// Value: protects=each installation recovery point; fails_when=another installation permits deleting the last backup; no_claim=receipt discovery.
test('last snapshot is protected per installation', () => {
  const f = fixture();
  const first = snapshot(f.paths, f.state, 'a'.repeat(64), 'pre-adoption');
  snapshot(f.paths, { ...f.state, installationId: randomUUID() }, 'a'.repeat(64), 'pre-adoption');
  expect(() => {
    remove(f.paths, first.id, new Set());
  }).toThrow();
  expect(verify(f.paths, first.id)).toEqual(first);
});
// Value: protects=per-installation retention; fails_when=another installation consumes the daily and weekly slots; no_claim=scheduled backup timing.
test('retention tracks dates separately for each installation', () => {
  const f = fixture();
  const first = { ...f.state, controlRoot: path.join(f.paths.dataDir + '.control') };
  const other = { ...first, installationId: randomUUID() };
  function bind(state: State) {
    writeFileSync(f.paths.stateFile, JSON.stringify(state));
    writeFileSync(
      f.paths.pairFile,
      JSON.stringify({
        version: 1,
        installationId: state.installationId,
        generation: state.generation,
      }),
    );
  }
  bind(first);
  const old = snapshot(f.paths, first, 'a'.repeat(64), 'scheduled');
  const oldFile = path.join(f.paths.backupRoot, old.id, 'manifest.json');
  writeFileSync(oldFile, JSON.stringify({ ...old, createdAtUtc: '2024-01-01T00:00:00.000Z' }));
  bind(other);
  for (let day = 1; day <= 16; day++) {
    const m = snapshot(f.paths, other, 'a'.repeat(64), 'scheduled');
    const file = path.join(f.paths.backupRoot, m.id, 'manifest.json');
    writeFileSync(
      file,
      JSON.stringify({ ...m, createdAtUtc: new Date(Date.UTC(2025, 0, day)).toISOString() }),
    );
  }
  prune(f.paths);
  expect(verify(f.paths, old.id).id).toBe(old.id);
});
