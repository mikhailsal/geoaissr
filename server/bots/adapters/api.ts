import path from 'node:path';
import { apiCatalogEntry, resolveApiRoute } from '../api-catalog/index.ts';
import type { BotLaunchOptions, BotLaunchSpec, HarnessAdapter } from './types.ts';

/** Only the local resolver may translate a projected lobby id into a private wire route. */
export function buildApiLaunchSpec(
  opts: BotLaunchOptions,
  resolve: typeof resolveApiRoute = resolveApiRoute,
): BotLaunchSpec {
  if (opts.role) throw new Error('API models only support the Intuit play style.');
  const route = resolve(opts.model);
  if (!route) throw new Error('API model unavailable. Refresh the model list.');
  return {
    cmd: [
      process.execPath,
      '--no-env-file',
      path.resolve(import.meta.dir, '../api-client/main.ts'),
    ],
    cwd: opts.workDir,
    deliveryMode: 'mcp',
    stdinText: JSON.stringify({
      baseUrl: route.baseUrl,
      key: route.key,
      model: route.model,
      apiUrl: opts.apiUrl,
      botToken: opts.botToken,
      prompt: opts.prompt,
      moveEnabled: opts.moveEnabled,
      nmpz: opts.nmpz ?? false,
      vision: opts.vision ?? false,
    }),
  };
}

export const apiAdapter: HarnessAdapter = {
  id: 'api',
  deliveryMode: 'mcp',
  readsOwnerFiles: false,
  get defaultModel() {
    return apiCatalogEntry()?.models[0] ?? '';
  },
  detect: () =>
    apiCatalogEntry() ?? {
      id: 'api',
      available: false,
      reason: 'API connection not configured.',
      readsOwnerFiles: false,
      models: [],
    },
  buildLaunchSpec: buildApiLaunchSpec,
};
