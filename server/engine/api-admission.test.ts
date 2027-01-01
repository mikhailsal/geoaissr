import { expect, test } from 'bun:test';
import type { HarnessCatalogEntry } from '../../shared/protocol.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import { makeRoom, makeSettings } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { createLoadingStateForRound } from './round.ts';
import type { RoomState } from './types.ts';
import { computeStartBlockedReasons } from './view.ts';

const model = 'test/image:free';
const entry: HarnessCatalogEntry = {
  id: 'api',
  available: true,
  readsOwnerFiles: false,
  models: [model],
  apiModels: [{ id: model, source: 'free', checkId: 'current' }],
};
const check: NonNullable<BotSlotConfig['lastVisionCheck']> = {
  model,
  effort: 'low',
  imageSize: 400,
  passed: true,
  elapsedMs: 12,
  checkedAt: '2026-01-01T00:00:00Z',
  apiCheckId: 'current',
};
const slot: BotSlotConfig = {
  id: 'bot',
  name: 'Test',
  harness: 'api',
  enabled: true,
  color: 'p-4',
  model,
  effort: 'low',
  imageSize: 400,
  budgetSec: 90,
  moveLimit: 3,
  difficultyPreset: 'amateur',
  personalityPreset: 'neutral',
  personalityText: '',
  lastVisionCheck: check,
};

function lobby(bot: BotSlotConfig = slot): RoomState {
  const room = makeRoom({ settings: makeSettings({ bots: [bot] }) });
  room.availableHarnesses.push(entry);
  return reduce(
    room,
    { type: 'player_join', playerId: 'h', secret: 's', name: 'Host', color: 'p-1', isHost: true },
    100,
  ).state;
}

function update(state: RoomState, patch: Record<string, unknown>) {
  return reduce(state, { type: 'update_bot', playerId: 'h', botId: slot.id, patch }, 120);
}

test('only the verified API configuration is admitted to the match and subsequent rounds', () => {
  const start = { type: 'start_match', playerId: 'h' } as const;
  expect(reduce(lobby(), start, 150).state.loadingOrActive?.bots[slot.id]).toBeDefined();
  for (const invalid of [
    { lastVisionCheck: undefined },
    { lastVisionCheck: { ...check, apiCheckId: undefined } },
    { lastVisionCheck: { ...check, apiCheckId: 'another-route' } },
    { lastVisionCheck: { ...check, passed: false } },
    { model: 'unlisted' },
    { imageSize: 640 },
    { effort: 'high' },
    { playStyle: 'detective' },
    { harness: 'claude', playStyle: 'detective', eyes: { harness: 'api', model } },
  ] satisfies Partial<BotSlotConfig>[]) {
    const room = lobby({ ...slot, ...invalid });
    expect(computeStartBlockedReasons(room).length).toBeGreaterThan(0);
    expect(reduce(room, start, 150).ack).toBe('invalid');
    expect(createLoadingStateForRound(room, 2, 200).nextState.loadingOrActive?.bots).toEqual({});
  }
});

test('a forged update cannot authorize an unlisted model, reuse a CLI pass or configure API Detective', () => {
  const room = lobby({
    ...slot,
    harness: 'claude',
    lastVisionCheck: { ...check, apiCheckId: undefined },
  });
  for (const patch of [
    { harness: 'api', model: 'unlisted' },
    { harness: 'api', lastVisionCheck: check },
    { harness: 'api', playStyle: 'detective' },
    { playStyle: 'detective', eyes: { harness: 'api', model } },
  ])
    expect(update(room, patch).ack).toBe('invalid');
  const switched = update(room, { harness: 'api', model });
  expect(switched.ack).toBe('ok');
  expect(switched.state.settings.bots[0]?.lastVisionCheck).toBeUndefined();
  expect(computeStartBlockedReasons(switched.state).join()).toContain('Check vision');
});

test('an API copy starts disabled without a check; disabling an unavailable slot permits play', () => {
  const copy = reduce(lobby(), { type: 'copy_bot', playerId: 'h', botId: slot.id }, 120);
  expect(copy.state.settings.bots[1]?.enabled).toBe(false);
  expect(copy.state.settings.bots[1]?.lastVisionCheck).toBeUndefined();
  const stale = lobby({ ...slot, model: 'old' });
  const disabled = update(stale, { enabled: false });
  expect(disabled.ack).toBe('ok');
  expect(computeStartBlockedReasons(disabled.state)).toEqual([]);
});

test('adding a slot with only an API catalog does not enable or auto-check it', () => {
  const state = lobby();
  state.settings = makeSettings();
  state.availableHarnesses = [entry];
  const added = reduce(state, { type: 'add_bot', playerId: 'h' }, 120);
  expect(added.state.settings.bots[0]).toMatchObject({ harness: 'api', model, enabled: false });
  expect(added.state.settings.bots[0]?.lastVisionCheck).toBeUndefined();
});

test('API defaults are unique and custom names survive model changes', () => {
  const room = lobby({ ...slot, harness: 'claude', model: 'haiku', name: 'Haiku' });
  const other = 'Private/route+arena';
  room.availableHarnesses = [
    {
      ...entry,
      models: [model, other],
      apiModels: [
        { id: model, source: 'free', checkId: 'current' },
        { id: other, source: 'arena', checkId: 'other' },
      ],
    },
  ];
  const switched = update(room, { harness: 'api', model }).state;
  expect(switched.settings.bots[0]?.name).toBe('Navigator #1');
  const copy = reduce(switched, { type: 'copy_bot', playerId: 'h', botId: slot.id }, 130).state;
  const added = reduce(copy, { type: 'add_bot', playerId: 'h' }, 140).state;
  expect(added.settings.bots.map((bot) => bot.name)).toEqual([
    'Navigator #1',
    'Navigator #2',
    'Navigator #3',
  ]);
  const renamed = update(added, { name: 'Восток' }).state;
  const changed = update(renamed, { model: other }).state;
  expect(changed.settings.bots[0]).toMatchObject({ model: other, name: 'Восток' });
  expect(update(changed, { name: '' }).state.settings.bots[0]?.name).toBe('Navigator #1');
});

test('legacy numbered API names follow a harness switch but custom names stay intact', () => {
  function switchHarness(name: string) {
    return update(lobby({ ...slot, name }), { harness: 'claude', model: 'haiku' }).state.settings
      .bots[0]?.name;
  }
  const current = switchHarness('Navigator #2');
  expect(current).toBe('Haiku');
  expect(switchHarness('Штурман №2')).toBe(current);
  expect(switchHarness('Штурман №2 А')).toBe('Штурман №2 А');
});
