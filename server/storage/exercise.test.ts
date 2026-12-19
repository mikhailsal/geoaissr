import { expect, test } from 'bun:test';
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveAppPaths } from '../paths.ts';
import { exercise } from './exercise.ts';

function paths(root: string) {
  return resolveAppPaths({
    GEOAISSR_CONFIG_DIR: join(root, 'config'),
    GEOAISSR_DATA_DIR: join(root, 'data'),
  });
}

// Value: protects=synthetic account and match continuity through fresh storage instances; fails_when=the target loses a record, grant or credential; no_claim=cross-build migration admission.
test('exercise persists the synthetic scenario across copied roots', async () => {
  const root = mkdtempSync(join(tmpdir(), 'geo-exercise-'));
  try {
    const source = join(root, 'source');
    const candidate = join(root, 'candidate');
    const target = join(root, 'target');
    const seeded = await exercise(paths(source), 'seed', null);
    cpSync(source, candidate, { recursive: true });
    const played = await exercise(paths(candidate), 'play', seeded);
    cpSync(candidate, target, { recursive: true });
    expect(await exercise(paths(target), 'verify', played)).toEqual(played);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Value: protects=exact match multiplicity and unchanged credential state; fails_when=duplicate history or a resurrected host grant survives verification; no_claim=live installation safety.
test('exercise rejects duplicate matches and resurrected grants', async () => {
  const root = mkdtempSync(join(tmpdir(), 'geo-exercise-'));
  try {
    const p = paths(root);
    const seed = await exercise(p, 'seed', null);
    const played = await exercise(p, 'play', seed);
    const matches = readFileSync(p.matchesFile, 'utf8');
    appendFileSync(p.matchesFile, (matches.split('\n')[0] ?? '') + '\n');
    expect(await exercise(p, 'verify', played).catch((e: unknown) => e)).toBeInstanceOf(Error);
    writeFileSync(p.matchesFile, matches);
    const document = JSON.parse(readFileSync(p.profilesFile, 'utf8')) as {
      registry: { accounts: { canHost: boolean }[] };
    };
    const player = document.registry.accounts[1];
    if (!player) throw new Error('Missing fixture account');
    player.canHost = true;
    writeFileSync(p.profilesFile, JSON.stringify(document));
    expect(await exercise(p, 'verify', played).catch((e: unknown) => e)).toBeInstanceOf(Error);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
