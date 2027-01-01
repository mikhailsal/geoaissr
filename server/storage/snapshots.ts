import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { version } from '../../package.json';
import { resolveAppPaths, type AppPaths } from '../paths';
import {
  descriptorSchema,
  digest,
  fail,
  pairSchema,
  sha256,
  stateSchema,
  syncDir,
  type State,
} from './identity';
import { botLibraryNames, validateFiles } from './preflight';

const fixed = [
  'config/settings.json',
  'config/harness-verified.json',
  'config/storage-pair.json',
  'data/storage-state.json',
  'data/profiles.json',
  'data/matches.jsonl',
  'data/legacy-answers.json',
  'data/legacy-journals.json',
  'data/quota.json',
  'data/quota.json.reset-pending',
  'data/api-usage.jsonl',
];
const libraryPath = /^data\/bot-libraries\/[0-9a-f]{64}\.json$/;
const logPath = /^data\/logs\/\d{4}-\d{2}-\d{2}\.jsonl$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const entrySchema = z
  .object({
    path: z.string(),
    size: z.number().int().nonnegative(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
const manifestSchema = z
  .object({
    version: z.literal(1),
    id: z.string().regex(uuid),
    kind: z.enum(['manual', 'scheduled', 'pre-migration', 'pre-restore', 'pre-adoption']),
    createdAtUtc: z.string().datetime(),
    appVersion: z.string(),
    build: z.string().regex(/^[a-f0-9]{64}$/),
    installationId: z.string().uuid(),
    storageVersions: z.record(z.string(), z.number().int()),
    applied: z.array(descriptorSchema),
    files: z.array(entrySchema),
    absent: z.array(z.string()),
  })
  .strict();
export type Manifest = z.infer<typeof manifestSchema>;
type Entry = Manifest['files'][number];
export type SnapshotPoint =
  | 'before-file-sync'
  | 'after-file-sync'
  | 'before-verification'
  | 'after-verification'
  | 'before-rename'
  | 'after-rename'
  | 'before-directory-sync'
  | 'after-directory-sync';
export type SnapshotFault = (point: SnapshotPoint, file: string) => void;

function sorted(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}
function allowed(p: string): boolean {
  return fixed.includes(p) || logPath.test(p) || libraryPath.test(p);
}
function source(paths: AppPaths, p: string): string {
  const [root, ...parts] = p.split('/');
  return path.join(root === 'config' ? paths.configDir : paths.dataDir, ...parts);
}
function regular(file: string): boolean {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) fail('invalid_file', 'GEO_BACKUP_INVALID');
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}
function checkDeadline(deadline?: number): void {
  if (deadline !== undefined && performance.now() >= deadline)
    fail('deadline', 'GEO_BACKUP_FAILED');
}
function entries(paths: AppPaths): string[] {
  const result = [...fixed, ...botLibraryNames(paths).map((name) => `data/bot-libraries/${name}`)];
  try {
    const stat = lstatSync(paths.logsDir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) fail('invalid_file', 'GEO_BACKUP_INVALID');
    for (const name of readdirSync(paths.logsDir))
      if (logPath.test(`data/logs/${name}`)) result.push(`data/logs/${name}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return result.sort(sorted);
}
function readEntry(file: string, p: string): { entry: Entry; bytes: Buffer } {
  const bytes = readFileSync(file);
  return { entry: { path: p, size: bytes.length, sha256: sha256(bytes) }, bytes };
}
export function inventory(paths: AppPaths): Pick<Manifest, 'files' | 'absent'> {
  const files: Entry[] = [];
  const absent: string[] = [];
  for (const p of entries(paths)) {
    const file = source(paths, p);
    if (regular(file)) files.push(readEntry(file, p).entry);
    else if (fixed.includes(p)) absent.push(p);
  }
  return { files, absent };
}
function durableFile(file: string, bytes: string | Buffer, fault?: SnapshotFault): void {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const fd = openSync(file, 'wx', 0o600);
  try {
    writeFileSync(fd, bytes);
    fault?.('before-file-sync', file);
    fsyncSync(fd);
    fault?.('after-file-sync', file);
  } finally {
    closeSync(fd);
  }
}
function syncTree(dir: string): void {
  for (const name of readdirSync(dir)) {
    const child = path.join(dir, name);
    if (lstatSync(child).isDirectory()) syncTree(child);
  }
  syncDir(dir);
}
function versions(paths: AppPaths): Record<string, number> {
  const result: Record<string, number> = {};
  for (const p of entries(paths).filter((item) => item.endsWith('.json'))) {
    const file = source(paths, p);
    if (!regular(file)) continue;
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'version' in parsed &&
      typeof parsed.version === 'number'
    )
      result[p] = parsed.version;
  }
  return result;
}
function checkLayout(dir: string, manifest: Manifest): void {
  const names = [...manifest.files.map((f) => f.path), ...manifest.absent];
  if (new Set(names).size !== names.length || names.some((p) => !allowed(p)))
    fail('manifest', 'GEO_BACKUP_INVALID');
  if (fixed.some((p) => !names.includes(p)) || manifest.absent.some((p) => !fixed.includes(p)))
    fail('manifest', 'GEO_BACKUP_INVALID');
  const actual: string[] = [];
  function walk(base: string, prefix: string): void {
    for (const name of readdirSync(base)) {
      const rel = prefix ? `${prefix}/${name}` : name;
      const full = path.join(base, name);
      const stat = lstatSync(full);
      if (stat.isSymbolicLink() || (stat.mode & 0o077) !== 0)
        fail('permissions', 'GEO_BACKUP_INVALID');
      if (stat.isDirectory()) {
        if (!manifest.files.some((f) => f.path.startsWith(`${rel}/`)))
          fail('manifest', 'GEO_BACKUP_INVALID');
        walk(full, rel);
      } else if (stat.isFile()) actual.push(rel);
      else fail('manifest', 'GEO_BACKUP_INVALID');
    }
  }
  walk(dir, '');
  if (
    actual.sort(sorted).join('\n') !==
    ['manifest.json', ...manifest.files.map((f) => f.path)].sort(sorted).join('\n')
  )
    fail('manifest', 'GEO_BACKUP_INVALID');
  for (const f of manifest.files) {
    const got = readEntry(path.join(dir, f.path), f.path).entry;
    if (got.size !== f.size || got.sha256 !== f.sha256) fail('checksum', 'GEO_BACKUP_INVALID');
  }
}
function verifyDir(dir: string, id: string): Manifest {
  if (!regular(path.join(dir, 'manifest.json'))) fail('manifest', 'GEO_BACKUP_INVALID');
  const manifest = manifestSchema.parse(
    JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')),
  );
  if (manifest.id !== id) fail('manifest', 'GEO_BACKUP_INVALID');
  checkLayout(dir, manifest);
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(dir, 'config'),
    GEOAISSR_DATA_DIR: path.join(dir, 'data'),
  });
  const hasState = regular(paths.stateFile);
  const hasPair = regular(paths.pairFile);
  if (hasState !== hasPair || (!hasState && manifest.kind !== 'pre-adoption'))
    fail('manifest', 'GEO_BACKUP_INVALID');
  if (hasState && hasPair) {
    const state = stateSchema.parse(JSON.parse(readFileSync(paths.stateFile, 'utf8')));
    const pair = pairSchema.parse(JSON.parse(readFileSync(paths.pairFile, 'utf8')));
    if (
      state.installationId !== pair.installationId ||
      state.generation !== pair.generation ||
      state.installationId !== manifest.installationId ||
      digest(state.applied) !== digest(manifest.applied) ||
      (state.profileExpected && !manifest.files.some((f) => f.path === 'data/profiles.json'))
    )
      fail('manifest', 'GEO_BACKUP_INVALID');
  }
  if (digest(versions(paths)) !== digest(manifest.storageVersions))
    fail('manifest', 'GEO_BACKUP_INVALID');
  validateFiles(paths);
  return manifest;
}
export function verify(paths: AppPaths, id: string): Manifest {
  if (!uuid.test(id)) return fail('manifest', 'GEO_BACKUP_INVALID');
  try {
    const dir = path.join(paths.backupRoot, id);
    if (
      !lstatSync(dir).isDirectory() ||
      lstatSync(dir).isSymbolicLink() ||
      (lstatSync(dir).mode & 0o077) !== 0
    )
      return fail('manifest', 'GEO_BACKUP_INVALID');
    return verifyDir(dir, id);
  } catch {
    return fail('manifest', 'GEO_BACKUP_INVALID');
  }
}
export function snapshot(
  paths: AppPaths,
  state: State,
  build: string,
  kind: Manifest['kind'],
  deadline?: number,
  fault?: SnapshotFault,
): Manifest {
  const id = randomUUID();
  const tmp = path.join(paths.backupRoot, `.${id}.tmp`);
  const final = path.join(paths.backupRoot, id);
  let published = false;
  try {
    checkDeadline(deadline);
    mkdirSync(paths.backupRoot, { recursive: true, mode: 0o700 });
    const rootStat = lstatSync(paths.backupRoot);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink() || (rootStat.mode & 0o077) !== 0)
      fail('permissions', 'GEO_BACKUP_FAILED');
    mkdirSync(tmp, { mode: 0o700 });
    const files: Entry[] = [];
    const absent: string[] = [];
    for (const p of entries(paths)) {
      checkDeadline(deadline);
      const file = source(paths, p);
      if (!regular(file)) {
        if (fixed.includes(p)) absent.push(p);
        continue;
      }
      const item = readEntry(file, p);
      durableFile(path.join(tmp, p), item.bytes, fault);
      files.push(item.entry);
    }
    const manifest: Manifest = {
      version: 1,
      id,
      kind,
      createdAtUtc: new Date().toISOString(),
      appVersion: version,
      build,
      installationId: state.installationId,
      storageVersions: versions(paths),
      applied: state.applied,
      files,
      absent,
    };
    durableFile(path.join(tmp, 'manifest.json'), JSON.stringify(manifest), fault);
    syncTree(tmp);
    fault?.('before-verification', tmp);
    verifyDir(tmp, id);
    fault?.('after-verification', tmp);
    checkDeadline(deadline);
    fault?.('before-rename', tmp);
    renameSync(tmp, final);
    published = true;
    fault?.('after-rename', final);
    fault?.('before-directory-sync', paths.backupRoot);
    syncDir(paths.backupRoot);
    fault?.('after-directory-sync', paths.backupRoot);
    return manifest;
  } catch {
    if (!published) {
      try {
        rmSync(tmp, { recursive: true, force: true });
      } catch {
        /* Preserve the backup error. */
      }
    }
    return fail('snapshot', 'GEO_BACKUP_FAILED');
  }
}
export function list(paths: AppPaths): Manifest[] {
  if (!existsSync(paths.backupRoot)) return [];
  const result: Manifest[] = [];
  for (const id of readdirSync(paths.backupRoot)) {
    if (!uuid.test(id)) continue;
    try {
      result.push(verify(paths, id));
    } catch {
      /* Invalid snapshots are not recovery points. */
    }
  }
  return result.sort((a, b) => sorted(b.createdAtUtc, a.createdAtUtc) || sorted(b.id, a.id));
}
function week(date: string): string {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const year = d.getUTCFullYear();
  const start = Date.UTC(year, 0, 1);
  return `${year}-${Math.ceil(((d.getTime() - start) / 86400000 + 1) / 7)}`;
}
export function remove(paths: AppPaths, id: string, protectedIds: Set<string>): void {
  const target = verify(paths, id);
  if (
    protectedIds.has(id) ||
    list(paths).filter((m) => m.installationId === target.installationId).length <= 1
  )
    return fail('last_snapshot', 'GEO_BACKUP_INVALID');
  rmSync(path.join(paths.backupRoot, id), { recursive: true });
  syncDir(paths.backupRoot);
}
export function prune(paths: AppPaths, protectedIds: Set<string> = new Set()): void {
  const all = list(paths);
  const calendars = new Map<string, { days: Set<string>; weeks: Set<string> }>();
  for (const item of all) {
    const calendar = calendars.get(item.installationId) ?? {
      days: new Set<string>(),
      weeks: new Set<string>(),
    };
    calendars.set(item.installationId, calendar);
    const { days, weeks } = calendar;
    if (item.kind !== 'scheduled') continue;
    const day = item.createdAtUtc.slice(0, 10);
    const w = week(item.createdAtUtc);
    const keepDay = !days.has(day) && days.size < 14;
    const keepWeek = !weeks.has(w) && weeks.size < 8;
    days.add(day);
    weeks.add(w);
    if (!keepDay && !keepWeek && !protectedIds.has(item.id)) remove(paths, item.id, protectedIds);
  }
}
export function copySnapshot(paths: AppPaths, id: string, dest: AppPaths): void {
  const manifest = verify(paths, id);
  const dir = path.join(paths.backupRoot, id);
  for (const root of [dest.configDir, dest.dataDir]) {
    if (
      existsSync(root) &&
      (!lstatSync(root).isDirectory() ||
        lstatSync(root).isSymbolicLink() ||
        readdirSync(root).length)
    )
      fail('staging', 'GEO_BACKUP_INVALID');
    mkdirSync(root, { recursive: true, mode: 0o700 });
  }
  for (const f of manifest.files) {
    const bytes = readFileSync(path.join(dir, f.path));
    if (bytes.length !== f.size || sha256(bytes) !== f.sha256)
      fail('checksum', 'GEO_BACKUP_INVALID');
    durableFile(source(dest, f.path), bytes);
  }
  for (const root of [dest.configDir, dest.dataDir]) if (existsSync(root)) syncTree(root);
}
