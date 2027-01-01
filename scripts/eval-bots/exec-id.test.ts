import { expect, test } from 'bun:test';
import {
  EVAL_BOT_NAME,
  buildEvalPrompt,
  evalToolListJson,
  promptHash,
  toolSchemaHash,
} from './fingerprint.ts';
import { executionPaths, makeExecutionId } from './exec-id.ts';

test('execution ids are 10 hex chars, deterministic for fixed inputs and random otherwise', () => {
  const a = makeExecutionId('run', 'spot-1', 1, 'r');
  expect(a).toMatch(/^[0-9a-f]{10}$/);
  expect(makeExecutionId('run', 'spot-1', 1, 'r')).toBe(a);
  expect(makeExecutionId('run', 'spot-1', 2, 'r')).not.toBe(a);
  expect(makeExecutionId('run', 'spot-1', 1)).not.toBe(makeExecutionId('run', 'spot-1', 1));
});

test('nothing a bot can see (prompt, tools, paths, match id) names the spot or its country', () => {
  const spot = { id: 'poland-warsaw-01', country: 'Poland', label: 'Warsaw' };
  const id = makeExecutionId('baseline-v0.3.0', spot.id, 1);
  const paths = executionPaths('/tmp/geo-eval-1', id);
  const visible = [
    buildEvalPrompt({ harness: 'claude', moveLimit: 4, budgetSec: 60 }),
    buildEvalPrompt({ harness: 'codex', moveLimit: 4, budgetSec: 60 }),
    evalToolListJson(),
    paths.dir,
    paths.runDir,
    paths.childrenFile,
    paths.matchId,
  ].join('\n');
  for (const secret of [spot.id, 'poland', 'warsaw', spot.country, spot.label]) {
    expect(visible.toLowerCase()).not.toContain(secret.toLowerCase());
  }
  expect(paths.matchId).toContain(id);
  expect(paths.dir).toContain(id);
  expect(visible).toContain(EVAL_BOT_NAME);
});

// Value: protects=reports fingerprint the actual NMPZ prompt and tools instead of the four-frame mode; fails_when=both modes fingerprint the same inputs; seam=production prompt builder and tools.
test('NMPZ fingerprints the one-frame prompt and observe/guess tools', () => {
  const opts = { harness: 'claude', moveLimit: 0, budgetSec: 60 } as const;
  expect(buildEvalPrompt({ ...opts, nmpz: true })).toContain('single Google Street View frame');
  const tools = JSON.parse(evalToolListJson(true)) as { name: string }[];
  expect(tools.map((tool) => tool.name)).toEqual(['observe', 'final_guess']);
  expect(promptHash({ ...opts, nmpz: true })).not.toBe(promptHash(opts));
  expect(toolSchemaHash(true)).not.toBe(toolSchemaHash());
});
