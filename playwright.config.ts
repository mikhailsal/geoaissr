import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { shardFor } from './scripts/e2e-shards.ts';

const testDir = fileURLToPath(new URL('./web/tests/', import.meta.url));

// Leave testMatch to Playwright. Exclude only exact paths belonging to other shards.
function shardExclusions(): RegExp[] {
  const shard = process.env.GEOAISSR_E2E_SHARD;
  if (shard === undefined) return [];
  if (!['1', '2', '3'].includes(shard)) {
    throw new Error('GEOAISSR_E2E_SHARD must be 1, 2 or 3');
  }
  const ignored: RegExp[] = [];
  for (const entry of readdirSync(testDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const relative = path.relative(testDir, file).split(path.sep).join('/');
    if (shardFor(relative) === Number(shard)) continue;
    const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    ignored.push(new RegExp(`^${escaped}$`));
  }
  return ignored;
}

// Every test starts its own fake server on port 0 with its own data dir
// (`web/tests/helpers.ts`), so files run side by side: 2 workers, locally and in each of the 3 CI
// shards. More workers slow the long match tests past their 45 s deadline on an 8-core machine.
// `PW_WORKERS` overrides the count (a number or a percentage of the cores).
function workerCount(): number | string {
  const fromEnv = process.env.PW_WORKERS;
  if (fromEnv !== undefined) return fromEnv.endsWith('%') ? fromEnv : Number(fromEnv);
  return 2;
}

export default defineConfig({
  testDir,
  testIgnore: shardExclusions(),
  globalSetup: './web/tests/global-setup.ts',
  fullyParallel: false,
  workers: workerCount(),
  // Flaky tests are fixed, not retried: a retry would hide them.
  retries: 0,
  timeout: 45_000,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    headless: true,
    viewport: { width: 1280, height: 720 },
  },
});
