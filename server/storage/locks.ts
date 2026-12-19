import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { GeoError } from '../errors.ts';
import { resolveAppPaths, type AppPaths } from '../paths.ts';
import { acquireDataDirLock, type DataDirLock } from '../proc/lock.ts';
import { fail, readJson, recovery, stateSchema } from './identity.ts';

export function present(file: string): boolean {
  try {
    lstatSync(file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    return recovery('corrupt');
  }
}

// Resolve the existing ancestor even when the destination does not exist yet.
export function canonicalPath(input: string): string {
  const absolute = path.resolve(input);
  if (present(absolute)) {
    try {
      return realpathSync(absolute);
    } catch {
      return fail('path_overlap');
    }
  }
  return path.join(canonicalPath(path.dirname(absolute)), path.basename(absolute));
}

export function separate(...dirs: string[]): void {
  const canonical = dirs.map(canonicalPath);
  for (const root of canonical) {
    if (
      root === path.parse(root).root ||
      canonical.filter((d) => d === root || d.startsWith(root + path.sep)).length !== 1
    )
      fail('path_overlap');
  }
}

export function storagePaths(input: AppPaths, backupRoot?: string): AppPaths {
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: canonicalPath(input.configDir),
    GEOAISSR_DATA_DIR: canonicalPath(input.dataDir),
  });
  if (backupRoot) paths.backupRoot = path.resolve(backupRoot);
  if (canonicalPath(paths.backupRoot) !== paths.backupRoot) fail('path_overlap');
  separate(paths.dataDir, paths.configDir, paths.controlRoot, paths.backupRoot);
  return paths;
}

export function roots(paths: AppPaths) {
  return { config: paths.configDir, data: paths.dataDir };
}

function control(paths: AppPaths, mode: 'live' | 'rehearsal'): string | undefined {
  if (!present(paths.stateFile)) return mode === 'live' ? paths.controlRoot : undefined;
  const state = readJson(paths.stateFile, stateSchema);
  if (state.controlRoot) {
    if (canonicalPath(state.controlRoot) !== state.controlRoot) fail('path_overlap');
    separate(paths.configDir, paths.dataDir, paths.backupRoot, state.controlRoot);
    if (!present(state.controlRoot)) recovery('missing');
  }
  return state.controlRoot;
}

export function lockInstallation(
  paths: AppPaths,
  mode: 'live' | 'rehearsal' = 'live',
): DataDirLock {
  const locks: DataDirLock[] = [];
  function release() {
    while (locks.length) locks.pop()?.release();
  }
  try {
    const dir = control(paths, mode);
    if (dir) {
      if (canonicalPath(dir) !== dir) fail('path_overlap');
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      locks.push(acquireDataDirLock(path.join(dir, 'live.lock')));
    }
    if (
      canonicalPath(paths.runDir) !== paths.runDir ||
      canonicalPath(paths.logsDir) !== paths.logsDir
    )
      fail('path_overlap');
    for (const root of [paths.dataDir, paths.configDir])
      mkdirSync(root, { recursive: true, mode: 0o700 });
    locks.push(acquireDataDirLock(paths.lockFile));
    locks.push(acquireDataDirLock(paths.configLockFile));
    if (control(paths, mode) !== dir) recovery('mixed_pair');
    return { lockFile: paths.lockFile, release };
  } catch (error) {
    release();
    if (error instanceof GeoError) throw error;
    return recovery('corrupt');
  }
}
