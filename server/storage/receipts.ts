import { mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { AppPaths } from '../paths.ts';
import { connect, disposable, type Description } from './adapters.ts';
import { buildId, digest, fail, hashSchema, readJson, writeJson, type State } from './identity.ts';
import { canonicalPath, present } from './locks.ts';
import { validateWrite } from './preflight.ts';
import { list, type Manifest } from './snapshots.ts';
import { contractDigest, writers } from './write-contract.ts';

const receiptSchema = z
  .object({
    version: z.literal(1),
    installationId: z.string().uuid(),
    sourceGeneration: z.string().uuid(),
    outputGeneration: z.string().uuid(),
    candidateBuild: hashSchema,
    targetBuild: hashSchema,
    sourceManifestDigest: hashSchema,
    migrationChainDigest: hashSchema,
    writeContractDigest: hashSchema,
    verifiedAt: z.string().datetime(),
  })
  .strict();
export type Receipt = z.infer<typeof receiptSchema>;

export function manifestDigest(manifest: Pick<Manifest, 'files' | 'absent'>) {
  return digest({ files: manifest.files, absent: manifest.absent });
}
function proofs(paths: AppPaths) {
  const dir = path.join(paths.backupRoot, 'proofs');
  if (canonicalPath(dir) !== dir) fail('path_overlap');
  return dir;
}
export function saveReceipt(paths: AppPaths, receipt: Receipt) {
  const dir = proofs(paths);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if ((statSync(dir).mode & 0o077) !== 0) fail('permissions', 'GEO_BACKUP_FAILED');
  writeJson(path.join(dir, digest(receipt) + '.json'), receiptSchema.parse(receipt));
}
function load(paths: AppPaths, id: string) {
  try {
    const record = readJson(path.join(proofs(paths), id + '.json'), receiptSchema);
    if (digest(record) !== id) fail('unproven');
    return record;
  } catch {
    return fail('unproven');
  }
}

export function findReceipt(paths: AppPaths, state: State, candidate: Description, source: string) {
  const dir = proofs(paths);
  if (!present(dir)) fail('unproven');
  for (const name of readdirSync(dir)) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
    const record = load(paths, name.slice(0, -5));
    if (
      record.installationId === state.installationId &&
      record.sourceGeneration === state.generation &&
      record.candidateBuild === candidate.build &&
      record.targetBuild === state.stableBuild &&
      record.sourceManifestDigest === source &&
      record.migrationChainDigest === digest(candidate.migrations) &&
      record.writeContractDigest === contractDigest(candidate.writers)
    )
      return record;
  }
  return fail('unproven');
}

export function checkReceipt(paths: AppPaths, state: State, build: string) {
  if (!state.receiptId) fail('unproven');
  const record = load(receiptPaths(paths, state), state.receiptId);
  if (
    record.installationId !== state.installationId ||
    record.outputGeneration !== state.generation ||
    record.candidateBuild !== build ||
    record.targetBuild !== state.stableBuild ||
    record.migrationChainDigest !== digest(state.applied)
  )
    fail('unproven');
  return record;
}

export function protectedIds(paths: AppPaths, state: State) {
  const ids = new Set<string>();
  if (state.receiptId) {
    const receipt = load(receiptPaths(paths, state), state.receiptId);
    for (const m of list(paths))
      if (receipt.sourceManifestDigest === manifestDigest(m)) ids.add(m.id);
  }
  return ids;
}

function targetFile(state: State) {
  if (!state.controlRoot) fail('unproven');
  return path.join(state.controlRoot, state.generation + '.target.json');
}
const targetSchema = z
  .object({ build: hashSchema, contract: hashSchema, backupRoot: z.string() })
  .strict();
function receiptPaths(paths: AppPaths, state: State) {
  const target = readJson(targetFile(state), targetSchema);
  if (target.build !== state.stableBuild || canonicalPath(target.backupRoot) !== target.backupRoot)
    fail('unproven');
  return { ...paths, backupRoot: target.backupRoot };
}
export function recordTarget(state: State, stable: Description, backupRoot: string) {
  writeJson(targetFile(state), {
    build: stable.build,
    contract: contractDigest(stable.writers),
    backupRoot,
  });
}

export function liveProjection(paths: AppPaths, state: State, build: string, stableDir?: string) {
  if (state.mode !== 'live' || build === state.stableBuild) return;
  const record = checkReceipt(paths, state, build);
  if (record.writeContractDigest !== contractDigest(writers())) fail('unproven');
  const target = readJson(targetFile(state), targetSchema);
  if (target.build !== state.stableBuild) fail('unproven');
  if (stableDir && buildId(stableDir) !== state.stableBuild) fail('unproven');
  if (target.contract === record.writeContractDigest) return;
  if (!stableDir) fail('unproven');
  const temp = disposable();
  try {
    const { client, info } = connect(stableDir, temp.paths, state.stableBuild);
    const close = () => {
      client.close();
      temp.close();
    };
    if (contractDigest(info.writers) !== target.contract) {
      close();
      fail('unproven');
    }
    return {
      close,
      project: (store: string, value: unknown) => {
        const back = client.request('project', value, store, 2000);
        return validateWrite(store, back);
      },
    };
  } catch (error) {
    temp.close();
    throw error;
  }
}
