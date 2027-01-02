import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AppPaths } from '../paths.ts';
import {
  applySteps,
  connect,
  disposable,
  route,
  validate,
  type Adapter,
  type Description,
} from './adapters.ts';
import { buildId, checkout, digest, fail, type State } from './identity.ts';
import { activeBuild, inspectInstallation } from './installation.ts';
import { roots } from './locks.ts';
import {
  findReceipt,
  manifestDigest,
  recordTarget,
  saveReceipt,
  type Receipt,
} from './receipts.ts';
import { copySnapshot, inventory, snapshot } from './snapshots.ts';
import { changes, destination, stage } from './staging.ts';
import { contractDigest } from './write-contract.ts';

interface Builds {
  source: string;
  target: string;
  from: string;
  to: string;
}
function trial<T>(builds: Builds, paths: AppPaths, run: (source: Adapter, target: Adapter) => T) {
  const source = connect(builds.source, paths, builds.from);
  try {
    const target = connect(builds.target, paths, builds.to);
    try {
      return run(source, target);
    } finally {
      target.client.close();
    }
  } finally {
    source.client.close();
  }
}

function same(before: Record<string, unknown>, after: Record<string, unknown>) {
  const counts = changes(before, after);
  if (Object.keys(counts).length) fail('lossy', 'GEO_STORAGE_INCOMPATIBLE', counts);
}

function checkSource(state: State, source: Description, target: Description) {
  if (digest(source.migrations) !== digest(state.applied)) fail('divergent');
  return route(source, target);
}

// Check the target representation and then the entire reverse suffix on the same
// scratch pair. Only the final forward pass may become a published generation.
function roundTrip(source: Adapter, target: Adapter, forward: boolean) {
  const raw = validate(source, true);
  const original = validate(source);
  applySteps(source, target);
  same(original, validate(target));
  applySteps(target, source);
  same(raw, validate(source, true));
  if (forward) {
    applySteps(source, target);
    same(original, validate(target));
  }
}

// A library-free source cannot demonstrate that the stable reader will allow
// the candidate's first room write. Probe the actual synthetic document before
// the reverse migration, independently of the stable inventory reader.
function proveLibraryWrite(stable: Adapter, libraries: unknown) {
  if (!Array.isArray(libraries) || libraries.length !== 1) fail('lossy');
  const library: unknown = libraries[0];
  const back = stable.client.request('project', library, 'botLibraries', 2000);
  if (digest(back) !== digest(library)) fail('write_rejected');
}

function scenario(builds: Builds) {
  const temp = disposable();
  try {
    const played = trial(builds, temp.paths, (stable, candidate) => {
      const previous = stable.client.request('exercise', { phase: 'seed', previous: null });
      const seed = validate(stable);
      applySteps(stable, candidate);
      same(seed, validate(candidate));
      const result = candidate.client.request('exercise', { phase: 'play', previous });
      const after = validate(candidate);
      proveLibraryWrite(stable, after.botLibraries);
      applySteps(candidate, stable);
      same(after, validate(stable));
      return result;
    });
    const restart = connect(builds.source, temp.paths, builds.from);
    try {
      const result = restart.client.request('exercise', { phase: 'verify', previous: played });
      if (!played || digest(result) !== digest(played)) fail('lossy');
    } finally {
      restart.client.close();
    }
  } finally {
    temp.close();
  }
}

function buildsFor(state: State, target: string, prove: boolean): Builds {
  const active = activeBuild(state);
  if (state.mode !== 'live') fail('unproven');
  const here = buildId(),
    there = buildId(target);
  if (prove) {
    if (active !== state.stableBuild || there !== active || here === there) fail('unproven');
    return { source: target, target: checkout, from: there, to: here };
  }
  if (here !== active) fail('unproven');
  if (active !== state.stableBuild && there !== state.stableBuild) fail('unproven');
  return { source: checkout, target, from: here, to: there };
}

export function plan(paths: AppPaths, state: State, dir: string, dryRun: boolean, prove: boolean) {
  const builds = buildsFor(state, dir, prove);
  const scratch = disposable();
  try {
    const file =
      prove || dryRun
        ? snapshot(
            prove ? paths : { ...paths, backupRoot: scratch.paths.backupRoot },
            state,
            builds.from,
            'pre-migration',
          )
        : undefined;
    if (file)
      copySnapshot(
        prove ? paths : { ...paths, backupRoot: scratch.paths.backupRoot },
        file.id,
        scratch.paths,
      );
    const { candidate, steps } = trial(builds, scratch.paths, (source, target) => {
      const { steps } = checkSource(state, source.info, target.info);
      if (file) roundTrip(source, target, false);
      return { candidate: target.info, steps };
    });
    if (prove && file) {
      scenario(builds);
      const sourceManifestDigest = manifestDigest(file);
      if (manifestDigest(inventory(paths)) !== sourceManifestDigest) fail('unproven');
      const receipt: Receipt = {
        version: 1,
        installationId: state.installationId,
        sourceGeneration: state.generation,
        outputGeneration: randomUUID(),
        candidateBuild: builds.to,
        targetBuild: builds.from,
        sourceManifestDigest,
        migrationChainDigest: digest(candidate.migrations),
        writeContractDigest: contractDigest(candidate.writers),
        verifiedAt: new Date().toISOString(),
      };
      saveReceipt(paths, receipt);
      return { steps, snapshotId: file.id };
    }
    return { steps };
  } finally {
    scratch.close();
  }
}

export function migrate(paths: AppPaths, state: State, dir: string, out: string, promote: boolean) {
  const builds = buildsFor(state, dir, false);
  destination(paths, state, out);
  if (promote && builds.from !== state.stableBuild) fail('unproven');
  inspectInstallation(paths, state);
  const needsProof = !promote && builds.to !== state.stableBuild;
  const file = snapshot(paths, state, builds.from, 'pre-migration');
  const steps: string[] = [];
  const output = stage(paths, state, out, file.id, (tmp, final) =>
    trial(builds, tmp, (source, target) => {
      steps.push(...checkSource(state, source.info, target.info).steps);
      const proof = needsProof
        ? findReceipt(paths, state, target.info, manifestDigest(file))
        : undefined;
      roundTrip(source, target, true);
      if (manifestDigest(inventory(paths)) !== manifestDigest(file)) fail('lossy');
      const next: State = {
        ...state,
        roots: roots(final),
        generation: proof?.outputGeneration ?? randomUUID(),
        stableBuild: promote ? builds.to : state.stableBuild,
        applied: target.info.migrations,
        receiptId: proof ? digest(proof) : undefined,
      };
      if (proof) recordTarget(next, source.info, paths.backupRoot);
      return { state: next, build: builds.to, checkout: path.resolve(builds.target) };
    }),
  );
  return { steps, roots: output, snapshotId: file.id };
}
