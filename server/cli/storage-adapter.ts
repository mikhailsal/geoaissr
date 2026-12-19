import { createInterface } from 'node:readline';
import { z } from 'zod';
import { resolveAppPaths } from '../paths.ts';
import { exercise } from '../storage/exercise.ts';
import { buildId, fail } from '../storage/identity.ts';
import { migrations, history } from '../storage/migrations/registry.ts';
import { normalizedInventory, validateFiles, validateWrite } from '../storage/preflight.ts';
import { writers } from '../storage/write-contract.ts';

const request = z
  .object({
    v: z.literal(1),
    op: z.enum(['describe', 'validate', 'exercise', 'project', 'step']),
    store: z.string().optional(),
    payload: z.unknown().optional(),
  })
  .strict();
const exerciseArgs = z
  .object({ phase: z.enum(['seed', 'play', 'verify']), previous: z.unknown() })
  .strict();
const stepArgs = z.object({ id: z.string(), direction: z.enum(['up', 'down']) }).strict();

async function handle({ op, store, payload }: z.infer<typeof request>) {
  const paths = resolveAppPaths();
  switch (op) {
    case 'describe':
      return {
        v: 1,
        build: buildId(),
        writers: writers(),
        migrations: history,
        irreversible: migrations.filter((m) => !m.down).map((m) => m.descriptor.id),
      };
    case 'validate':
      return payload === 'raw' ? validateFiles(paths) : normalizedInventory(paths);
    case 'project':
      return validateWrite(store ?? '', payload);
    case 'exercise': {
      const { phase, previous } = exerciseArgs.parse(payload);
      return exercise(paths, phase, previous);
    }
    case 'step': {
      const { id, direction } = stepArgs.parse(payload);
      const step = migrations.find((m) => m.descriptor.id === id)?.[direction];
      if (!step) fail('irreversible');
      step(paths);
      return id;
    }
  }
}

if (import.meta.main) {
  if (!process.env.GEOAISSR_CONFIG_DIR || !process.env.GEOAISSR_DATA_DIR) process.exit(1);
  for await (const line of createInterface({ input: process.stdin })) {
    try {
      const value = await handle(request.parse(JSON.parse(line)));
      process.stdout.write(JSON.stringify({ ok: true, value }) + '\n');
    } catch {
      process.stdout.write('{"ok":false,"code":"GEO_STORAGE_INCOMPATIBLE"}\n');
    }
  }
}
