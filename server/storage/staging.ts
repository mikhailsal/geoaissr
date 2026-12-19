import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, renameSync, rmSync, readdirSync, lstatSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { resolveAppPaths, type AppPaths } from '../paths.ts';
import {
  canonical,
  buildId,
  checkout,
  fail,
  hashSchema,
  readJson,
  syncDir,
  writeJson,
  type State,
} from './identity.ts';
import {
  activeBuild,
  inspectInstallation,
  publishPointer,
  readPair,
  writePair,
} from './installation.ts';
import { canonicalPath, present, roots, separate } from './locks.ts';
import { copySnapshot, inventory, snapshot, verify } from './snapshots.ts';
import { validateFiles } from './preflight.ts';

export function pairAt(parent: string): AppPaths {
  return resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(parent, 'config'),
    GEOAISSR_DATA_DIR: path.join(parent, 'data'),
  });
}
export function destination(paths: AppPaths, state: State, out: string): string {
  const root = canonicalPath(out);
  separate(
    paths.configDir,
    paths.dataDir,
    paths.backupRoot,
    state.controlRoot ?? paths.controlRoot,
    root,
  );
  return root;
}
import { checkReceipt, manifestDigest } from './receipts.ts';
const sealSchema = z
  .object({
    source: hashSchema,
    staged: hashSchema,
    sourceGeneration: z.string().uuid(),
    build: hashSchema,
    checkout: z.string(),
  })
  .strict();
function seal(state: State) {
  if (!state.controlRoot) fail('lossy');
  return path.join(state.controlRoot, state.generation + '.json');
}

// Steps may replace files after the verified copy. Flush their final bytes too.
function flushTree(dir: string) {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    const stat = lstatSync(file);
    if (stat.isDirectory()) flushTree(file);
    else if (stat.isFile() && stat.nlink === 1) syncDir(file);
    else fail('path_overlap');
  }
  syncDir(dir);
}

export function stage(
  paths: AppPaths,
  state: State,
  out: string,
  id: string,
  transform: (tmp: AppPaths, final: AppPaths) => { state: State; build: string; checkout?: string },
  fault?: (step: string) => void,
) {
  const root = destination(paths, state, out);
  if (present(root)) fail('path_overlap');
  const parent = path.dirname(root);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const dir = mkdtempSync(path.join(parent, '.staging-'));
  const tmp = pairAt(dir);
  const final = pairAt(root);
  try {
    copySnapshot(paths, id, tmp);
    const next = transform(tmp, final);
    writePair(tmp, next.state);
    flushTree(dir);
    fault?.('staged');
    if (next.state.mode === 'live') {
      if (
        next.state.controlRoot !== state.controlRoot ||
        next.state.installationId !== state.installationId
      )
        fail('mixed_pair');
      writeJson(seal(next.state), {
        source: manifestDigest(inventory(paths)),
        staged: manifestDigest(inventory(tmp)),
        sourceGeneration: state.generation,
        build: next.build,
        checkout: next.checkout ?? checkout,
      });
    }
    if (present(root)) fail('path_overlap');
    renameSync(dir, root);
    fault?.('published');
    syncDir(parent);
    return roots(final);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function activate(
  paths: AppPaths,
  state: State,
  out: string,
  fault?: (step: string) => void,
) {
  const final = pairAt(destination(paths, state, out));
  const next = readPair(final);
  if (next.mode !== 'live' || state.mode !== 'live') fail('lossy');
  if (state.controlRoot !== next.controlRoot || state.installationId !== next.installationId)
    fail('mixed_pair');
  activeBuild(state);
  const record = readJson(seal(next), sealSchema);
  if (
    record.sourceGeneration !== state.generation ||
    record.source !== manifestDigest(inventory(paths)) ||
    record.staged !== manifestDigest(inventory(final))
  )
    fail('lossy');
  if (buildId(record.checkout) !== record.build) fail('unknown_build');
  if (next.stableBuild !== record.build) {
    const receipt = checkReceipt(paths, next, record.build);
    if (
      receipt.sourceGeneration !== state.generation ||
      receipt.sourceManifestDigest !== record.source
    )
      fail('unproven');
  } else if (next.receiptId) fail('unproven');
  fault?.('before-pointer');
  publishPointer(next, record.build);
  fault?.('after-pointer');
  return { roots: roots(final) };
}

function normalized(store: string, value: unknown) {
  if (store === 'matches' && Array.isArray(value))
    return value.map((row: unknown) => canonical(row)).sort();
  return value;
}
export function changes(before: Record<string, unknown>, after: Record<string, unknown>) {
  const counts: Record<string, number> = {};
  for (const store of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (
      !(store in before) ||
      !(store in after) ||
      canonical(normalized(store, before[store])) !== canonical(normalized(store, after[store]))
    )
      counts[store] = 1;
  }
  return counts;
}

export function recover(
  paths: AppPaths,
  state: State,
  out: string,
  id: string,
  restore: boolean,
  build: string,
) {
  destination(paths, state, out);
  const manifest = verify(paths, id);
  if (manifest.installationId !== state.installationId) fail('mixed_pair', 'GEO_BACKUP_INVALID');
  let source: Record<string, unknown> | undefined;
  if (
    restore &&
    state.mode === 'live' &&
    state.stableBuild === build &&
    activeBuild(state) === build
  ) {
    try {
      source = inspectInstallation(paths, state);
    } catch {
      /* Keep an isolated recovery copy only. */
    }
    if (source) snapshot(paths, state, build, 'pre-restore');
  }
  const logFiles = (files: typeof manifest.files) =>
    canonical(files.filter((f) => f.path.startsWith('data/logs/')));
  const logsChanged = source && logFiles(manifest.files) !== logFiles(inventory(paths).files);
  let counts: Record<string, number> = {};
  const comparison = { lossless: false };
  const output = stage(paths, state, out, id, (tmp, final) => {
    const files = validateFiles(tmp);
    counts = source ? changes(source, files) : {};
    comparison.lossless =
      !!source &&
      !Object.keys(counts).length &&
      canonical(manifest.applied) === canonical(state.applied);
    const common = {
      generation: randomUUID(),
      roots: roots(final),
      profileExpected: present(tmp.profilesFile),
    };
    if (comparison.lossless) return { state: { ...state, ...common }, build };
    return {
      state: {
        ...common,
        version: 1,
        installationId: randomUUID(),
        mode: 'rehearsal',
        stableBuild: build,
        applied: manifest.applied,
      },
      build,
    };
  });
  if (logsChanged) counts.logs = 1;
  return {
    roots: output,
    counts,
    ...(logsChanged ? { warnings: ['logs_changed'] } : {}),
    blockers: restore && !comparison.lossless ? ['lossy'] : [],
  };
}
