import { expect, test } from 'bun:test';
import { defaultAvatar } from '../../shared/avatar.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import { futureStaticRequests } from '../rooms/runtime-quota.ts';
import { makeRoom } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { projectView } from './view.ts';

function lobby(overrides: Partial<BotSlotConfig> = {}) {
  const joined = reduce(makeRoom(), {
    type: 'player_join',
    playerId: 'h',
    secret: 's',
    name: 'Хост',
    color: 'p-1',
    isHost: true,
  }).state;
  const state = reduce(joined, { type: 'add_bot', playerId: 'h' }).state;
  const source = state.settings.bots[0];
  if (!source) throw new Error('missing bot');
  Object.assign(source, { name: 'Север' }, overrides);
  const command = { type: 'copy_bot', playerId: 'h', botId: source.id } as const;
  return { state, source, command };
}

const check = {
  passed: true,
  elapsedMs: 500,
  model: 'gpt-6-luna',
  effort: 'medium',
  imageSize: 400,
  checkedAt: '2026-12-01T12:00:00Z',
} as const;

test('copy saves an independent disabled Detective, not its wins, reset or vision history', () => {
  const { state, source, command } = lobby({
    playStyle: 'detective',
    eyes: { harness: 'codex', model: check.model },
    eyesEffort: check.effort,
    avatar: { ...defaultAvatar(true), outfit: 'hoodie' },
    budgetSec: 150,
    personalityPreset: 'scientist',
    personalityText: 'Смотри на знаки',
    imageSize: check.imageSize,
    lastVisionCheck: check,
    winResetAt: check.checkedAt,
  });
  state.wins6h.byBotId[source.id] = 3;
  const result = reduce(state, command);
  expect(result.ack).toBe('ok');
  expect(result.effects).toEqual([{ type: 'save_settings', settings: result.state.settings }]);
  const copy = result.state.settings.bots[1];
  if (!copy) throw new Error('missing copy');
  expect(copy.id).not.toBe(source.id);
  const expected = { ...source };
  delete expected.lastVisionCheck;
  delete expected.winResetAt;
  expect(copy).toEqual({
    ...expected,
    id: copy.id,
    color: 'p-3',
    name: 'Север 2',
    enabled: false,
  });
  expect(copy.eyes).not.toBe(source.eyes);
  expect(copy.avatar).not.toBe(source.avatar);
  expect(projectView(result.state, 'h').bots.map((bot) => bot.wins6h)).toEqual([3, 0]);
  const edited = reduce(result.state, {
    type: 'update_bot',
    playerId: 'h',
    botId: copy.id,
    patch: { model: 'sonnet', eyes: null },
  }).state;
  expect(edited.settings.bots[1]?.name).toBe('Север 2');
  expect(edited.settings.bots[1]?.eyes).toBeUndefined();
  expect(edited.settings.bots[0]?.eyes?.model).toBe(check.model);
  expect(edited.settings.bots[0]?.lastVisionCheck).toEqual(check);
  expect(edited.settings.bots[0]?.winResetAt).toBe(check.checkedAt);
});

test('a copy with an automatic name follows its own model after editing', () => {
  const { state, command } = lobby({ model: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' });
  const copied = reduce(state, command).state;
  const copy = copied.settings.bots[1];
  if (!copy) throw new Error('missing copy');
  expect(copy.name).toBe('Claude Haiku 5.5');
  const edited = reduce(copied, {
    type: 'update_bot',
    playerId: 'h',
    botId: copy.id,
    patch: { model: 'claude-sonnet-5-5' },
  });
  expect(edited.ack).toBe('ok');
  expect(edited.state.settings.bots.map((bot) => bot.name)).toEqual([
    'Claude Haiku 5.5',
    'Claude Sonnet 5.5',
  ]);
});

test('a copy occupies a saved slot but only an enabled copy reserves images', () => {
  const { state, command } = lobby({ name: 'а'.repeat(21) + '😀!' });
  state.cameraSchedule = ['moving', 'moving'];
  const first = reduce(state, command).state;
  let full = reduce(first, command).state;
  const copy = full.settings.bots[2];
  if (!copy) throw new Error('missing copy');
  expect(first.settings.bots[1]?.name).toBe('а'.repeat(21) + ' 2');
  expect(copy.name).toBe('а'.repeat(21) + ' 3');
  expect(copy.avatar).toBeUndefined();
  expect(copy.color).toBe('p-4');
  for (let slot = 4; slot <= 12; slot++) {
    const appended = reduce(full, command);
    expect(appended.ack).toBe('ok');
    full = appended.state;
    expect(full.settings.bots[slot - 1]?.enabled).toBe(false);
  }
  expect(reduce(full, command)).toEqual({ state: full, effects: [], ack: 'invalid' });
  const cost = futureStaticRequests(state);
  expect(cost).toBeGreaterThan(0);
  expect(futureStaticRequests(full)).toBe(cost);
  const enabled = reduce(full, {
    type: 'update_bot',
    playerId: 'h',
    botId: copy.id,
    patch: { enabled: true },
  }).state;
  expect(futureStaticRequests(enabled)).toBeGreaterThan(cost);
});

test('copy requires a lobby host and an existing source', () => {
  const { state, command } = lobby();
  const playing = { ...state, phase: 'ROUND_ACTIVE' as const };
  expect(reduce(playing, command)).toEqual({ state: playing, effects: [], ack: 'forbidden' });
  expect(reduce(state, { ...command, botId: 'gone' })).toEqual({
    state,
    effects: [],
    ack: 'invalid',
  });
});

test('copy rechecks unavailable eyes; later source results apply only to the original', () => {
  const { state, command, source } = lobby({
    playStyle: 'detective',
    eyes: { harness: 'agy', model: 'gemini' },
    enabled: false,
    disabledReason: 'stale',
  });
  const copied = reduce(state, command).state;
  expect(copied.settings.bots[1]?.disabledReason).toBe('Глаза детектива: не авторизован');
  const checked = reduce(copied, {
    type: 'update_bot_vision_check',
    botId: source.id,
    check,
  }).state;
  const reset = reduce(checked, {
    type: 'bot_wins_reset_result',
    botId: source.id,
    ok: true,
    at: check.checkedAt,
  }).state;
  expect(reset.settings.bots[0]?.lastVisionCheck).toEqual(check);
  expect(reset.settings.bots[0]?.winResetAt).toBe(check.checkedAt);
  expect(reset.settings.bots[1]?.lastVisionCheck).toBeUndefined();
  expect(reset.settings.bots[1]?.winResetAt).toBeUndefined();
});
