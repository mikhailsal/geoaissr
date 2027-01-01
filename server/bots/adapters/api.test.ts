import { expect, test } from 'bun:test';
import path from 'node:path';
import { resolveInstalledCliVersions } from '../process.ts';
import { buildApiLaunchSpec } from './api.ts';
import { detectAllHarnesses, getHarnessAdapter, type BotLaunchOptions } from './index.ts';
import { buildSanitizedChildEnv, resolveModelAlias } from './shared.ts';

const options: BotLaunchOptions = {
  workDir: '/game/bot',
  model: 'listed-model',
  effort: 'low',
  apiUrl: 'http://127.0.0.1:9999',
  botToken: 'local-token',
  prompt: 'test-prompt',
  moveEnabled: true,
};
const route = { baseUrl: 'https://provider.invalid/v1', key: 'private-key', model: 'wire+arena' };

test('API launch uses only the resolved route, with both credentials and prompt on stdin', () => {
  const opts = {
    ...options,
    bunBin: 'ignored',
    mcpScriptPath: 'ignored',
    baseUrl: 'https://untrusted.invalid/v1',
    key: 'untrusted',
  };
  const spec = buildApiLaunchSpec(opts, (id) => (id === options.model ? route : undefined));
  const { stdinText, ...publicSpec } = spec;
  expect(publicSpec).toEqual({
    cmd: [
      process.execPath,
      '--no-env-file',
      path.resolve(import.meta.dir, '../api-client/main.ts'),
    ],
    cwd: options.workDir,
    deliveryMode: 'mcp',
  });
  expect(JSON.parse(stdinText ?? '') as unknown).toEqual({
    ...route,
    apiUrl: options.apiUrl,
    botToken: options.botToken,
    prompt: options.prompt,
    moveEnabled: true,
    nmpz: false,
    vision: false,
  });
  for (const flag of ['nmpz', 'vision'] as const) {
    const flagged = buildApiLaunchSpec({ ...options, [flag]: true }, () => route);
    expect(JSON.parse(flagged.stdinText ?? '') as unknown).toMatchObject({ [flag]: true });
  }
});

test('a missing route or Detective role never launches the API child', () => {
  expect(() => buildApiLaunchSpec(options, () => undefined)).toThrow('unavailable');
  for (const role of ['brain', 'eyes'] as const) {
    expect(() => buildApiLaunchSpec({ ...options, role }, () => route)).toThrow('Intuit');
  }
});

test('API registration does not introduce a CLI probe or alias migration', () => {
  expect(getHarnessAdapter('api').id).toBe('api');
  expect(resolveModelAlias('api', 'haiku')).toBe('haiku');
  const missing = () => ({ found: false, status: null, stdout: '', stderr: '' });
  expect(detectAllHarnesses(missing).map((entry) => entry.id)).toEqual(['claude', 'codex', 'agy']);
  const entry = { id: 'api' as const, available: true, readsOwnerFiles: false, models: ['haiku'] };
  const versions = resolveInstalledCliVersions([entry], () => {
    throw new Error('unexpected API CLI probe');
  });
  expect(versions).toEqual({});
});

test('bot processes and CLI probes cannot inherit operator API configuration', () => {
  const sanitized = buildSanitizedChildEnv({
    PATH: '/bin',
    GEOAISSR_AI_BASE_URL: route.baseUrl,
    GEOAISSR_AI_KEY: route.key,
    GEOAISSR_AI_MODELS: '[]',
    geoaissr_ai_future: 'private',
    GOOGLE_MAPS_SERVER_KEY: 'private',
  });
  expect(sanitized).toEqual({ PATH: '/bin' });
});
