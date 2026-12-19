import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { resolveAppPaths, type AppPaths } from '../paths.ts';
import { AdapterClient } from './adapter-client.ts';
import { buildId, descriptorSchema, fail, hashSchema } from './identity.ts';
import { transition } from './migrations/registry.ts';
import { contractDigest, writerSchema } from './write-contract.ts';

const descriptionSchema = z
  .object({
    v: z.literal(1),
    build: hashSchema,
    writers: z.array(writerSchema),
    migrations: z.array(descriptorSchema),
    irreversible: z.array(z.string()),
  })
  .strict();
export type Description = z.infer<typeof descriptionSchema>;
export function disposable() {
  const root = mkdtempSync(path.join(tmpdir(), 'geoaissr-proof-'));
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(root, 'config'),
    GEOAISSR_DATA_DIR: path.join(root, 'data'),
  });
  const close = () => {
    rmSync(root, { recursive: true, force: true });
  };
  try {
    for (const dir of [paths.configDir, paths.dataDir]) mkdirSync(dir, { mode: 0o700 });
    return { paths, close };
  } catch (error) {
    close();
    throw error;
  }
}

export function connect(dir: string, paths: AppPaths, expected = buildId(dir), timeout = 30_000) {
  const client = new AdapterClient(path.resolve(dir), paths);
  try {
    const described = descriptionSchema.safeParse(
      client.request('describe', undefined, undefined, timeout),
    );
    if (!described.success || described.data.build !== expected) fail('unknown_build');
    const info = described.data;
    if (info.writers.some((w) => w.adapterId !== 'identity-v1')) fail('lossy');
    contractDigest(info.writers);
    return { client, info };
  } catch (error) {
    client.close();
    throw error;
  }
}
export type Adapter = ReturnType<typeof connect>;

export function route(from: Description, to: Description) {
  const { steps, reverse } = transition(from.migrations, to.migrations);
  const owner = reverse ? from : to;
  if (steps.some((s) => owner.irreversible.includes(s.id))) fail('irreversible');
  for (const w of from.writers) {
    const next = to.writers.find((other) => other.store === w.store);
    // Identity is the only registered lossless representation. A novel format
    // needs a bidirectional projection before it can enter the live path.
    if (!next || next.format !== w.format || next.adapterId !== w.adapterId) fail('lossy');
  }
  return { steps: steps.map((s) => s.id), reverse };
}

export function applySteps(from: Adapter, to: Adapter) {
  const { steps, reverse } = route(from.info, to.info);
  const client = reverse ? from.client : to.client;
  for (const id of steps) {
    if (client.request('step', { id, direction: reverse ? 'down' : 'up' }) !== id) fail('lossy');
  }
}

const filesSchema = z.record(z.unknown());
export function validate(adapter: Adapter, raw = false) {
  let value: unknown;
  try {
    value = adapter.client.request('validate', raw ? 'raw' : undefined);
  } catch {
    fail('lossy');
  }
  const result = filesSchema.safeParse(value);
  if (
    !result.success ||
    !Object.hasOwn(result.data, 'profiles') ||
    !Array.isArray(result.data.matches)
  )
    fail('lossy');
  return result.data;
}
