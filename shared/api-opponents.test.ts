import { expect, test } from 'bun:test';
import { apiStartProblem } from './api-opponents.ts';
import { botSlotPatchSchema } from './bot-messages.ts';
import { roundHarnessProblem } from './play-style.ts';
import type { HarnessCatalogEntry } from './protocol.ts';
import { botSlotConfigSchema, type BotSlotConfig } from './storage-schemas.ts';

const model = 'studio/vision:free';
const check = {
  passed: true,
  elapsedMs: 123,
  model,
  effort: 'medium',
  imageSize: 400,
  checkedAt: '2026-12-23T08:00:00Z',
} as const;
const slot: BotSlotConfig = {
  id: 'bot-1',
  name: 'Бот',
  color: 'p-1',
  enabled: true,
  harness: 'api',
  model,
  effort: 'medium',
  moveLimit: 2,
  imageSize: 400,
  budgetSec: 120,
  difficultyPreset: 'custom',
  personalityPreset: 'neutral',
  personalityText: '',
  lastVisionCheck: { ...check, apiCheckId: 'route-a' },
};
const entry: HarnessCatalogEntry = {
  id: 'api',
  available: true,
  readsOwnerFiles: false,
  models: [model],
  apiModels: [{ id: model, source: 'free', inputUsdPerMillion: 0, checkId: 'route-a' }],
};

test('storage preserves both legacy CLI and route-bound vision checks', () => {
  const legacy = { ...slot, harness: 'claude', lastVisionCheck: check } as const;
  expect(botSlotConfigSchema.parse(legacy)).toEqual(legacy);
  expect(apiStartProblem(legacy, [])).toBeUndefined();
  const restored = botSlotConfigSchema.parse(slot);
  expect(restored).toEqual(slot);
  expect(apiStartProblem(restored, [entry])).toBeUndefined();
});

test('API requires a successful check on the current model, settings and route', () => {
  const changes: Partial<BotSlotConfig>[] = [
    { lastVisionCheck: undefined },
    { lastVisionCheck: check },
    { lastVisionCheck: { ...check, apiCheckId: 'route-a', passed: false } },
    { lastVisionCheck: { ...check, apiCheckId: 'route-b' } },
    { lastVisionCheck: { ...check, apiCheckId: 'route-a', model: 'other' } },
    { effort: 'high' },
    { imageSize: 640 },
  ];
  for (const change of changes) {
    const problem = apiStartProblem({ ...slot, ...change }, [entry]);
    expect(problem).toContain('Проверить зрение');
    expect(problem).not.toContain('route-');
  }
});

test('a stored success cannot admit missing, unavailable or uncatalogued routes', () => {
  expect(apiStartProblem(slot, [])).toBeDefined();
  for (const change of [{ available: false }, { models: [] }, { apiModels: undefined }]) {
    expect(apiStartProblem(slot, [{ ...entry, ...change }])).toBeDefined();
  }
});

test('neither Detective role may use API, even on budget fallback', () => {
  const detective = { ...slot, playStyle: 'detective' } as const;
  const cli = { harness: 'claude', model: 'example' } as const;
  const catalog = [entry, { ...entry, id: cli.harness }];
  for (const bot of [
    detective,
    { ...detective, eyes: cli },
    { ...detective, ...cli, eyes: { harness: slot.harness, model } },
  ]) {
    expect(apiStartProblem(bot, catalog)).toContain('Интуит');
    expect(roundHarnessProblem(bot, 60, catalog)).toContain('Интуит');
  }
});

test('patches allow API selection, not API Detective roles, credentials or forged checks', () => {
  const patch = { harness: 'api', model, playStyle: 'intuit' } as const;
  expect(botSlotPatchSchema.parse(patch)).toEqual(patch);
  for (const field of [
    { playStyle: 'detective' },
    { eyes: { harness: 'api', model } },
    { baseUrl: 'https://invalid.example' },
    { key: 'test' },
    { apiCheckId: 'route-a' },
    { lastVisionCheck: slot.lastVisionCheck },
  ]) {
    expect(botSlotPatchSchema.safeParse({ ...patch, ...field }).success).toBe(false);
  }
});
