import { expect, test } from 'bun:test';
import { clientMessageSchema, lobbySettingsPatchSchema } from './protocol.ts';
import {
  createDefaultSettings,
  MATCH_RECORD_VERSION,
  matchRecordSchema,
  MAX_GOAL_VALUE,
  MAX_MATCH_ROUNDS,
  settingsFileSchema,
} from './storage-schemas.ts';

const legacy = {
  version: 1,
  matchId: 'legacy',
  startedAt: '2026-01-01T10:00:00Z',
  endedAt: '2026-01-01T10:01:00Z',
  region: 'airports',
  plannedRounds: 5,
  playedRounds: 0,
  moveEnabled: true,
  participants: [],
  humanVsAi: { visible: false, humansTotal: 0, aiTotal: 0 },
  rounds: [],
};
const fixed = { ...legacy, version: MATCH_RECORD_VERSION, map: 'airports', region: 'world' };

test('legacy settings and archives do not acquire dynamic fields', () => {
  const defaults = createDefaultSettings();
  expect(settingsFileSchema.parse(defaults)).toEqual(defaults);
  expect(matchRecordSchema.parse(legacy)).toEqual(fixed);
  expect(matchRecordSchema.parse(fixed)).toEqual(fixed);
});

test('settings and lobby updates preserve separate mode preferences and accept partial changes', () => {
  const patch = { winCondition: 'damage', startingHealth: 1, scoreTarget: MAX_GOAL_VALUE };
  const settings = { ...createDefaultSettings(), ...patch };
  expect(settingsFileSchema.parse(settings)).toEqual(settings);
  const message = { type: 'update_lobby', seq: 1, patch };
  expect(clientMessageSchema.parse(message)).toEqual(message);
  for (const field of [
    { scoreTarget: 50 },
    { winCondition: 'score' },
    { winCondition: 'rounds' },
  ]) {
    expect(lobbySettingsPatchSchema.parse(field)).toEqual(field);
  }
});

test('settings and lobby reject invalid goals even for dormant controls', () => {
  const invalid: Record<string, unknown>[] = [
    { winCondition: 'time' },
    { rounds: MAX_MATCH_ROUNDS + 1 },
  ];
  for (const value of [0, -1, 1.5, MAX_GOAL_VALUE + 1, '10', null]) {
    invalid.push({ startingHealth: value }, { scoreTarget: value });
  }
  for (const patch of invalid) {
    expect(lobbySettingsPatchSchema.safeParse(patch).success).toBe(false);
    expect(settingsFileSchema.safeParse({ ...createDefaultSettings(), ...patch }).success).toBe(
      false,
    );
    if (!('rounds' in patch))
      expect(matchRecordSchema.safeParse({ ...fixed, ...patch }).success).toBe(false);
  }
});

test('only dynamic archives allow long camera schedules and require explicit completion', () => {
  const cameraSchedule = Array.from({ length: MAX_MATCH_ROUNDS + 1 }, () => 'moving');
  expect(matchRecordSchema.safeParse({ ...fixed, cameraSchedule }).success).toBe(false);
  for (const winCondition of ['score', 'damage']) {
    const record = { ...fixed, winCondition, cameraSchedule };
    expect(matchRecordSchema.safeParse(record).success).toBe(false);
    const interrupted = { ...record, completed: false };
    expect(matchRecordSchema.parse(interrupted)).toEqual(interrupted);
  }
});

test('damage archives preserve public forfeit timing and reject inconsistent HP data', () => {
  const survivor = { id: 'one', health: 50, damage: 0, rank: 1, score: 100 };
  const left = {
    id: 'two',
    health: 0,
    damage: 10,
    rank: 2,
    score: 90,
    eliminatedRound: 1,
    forfeitedRound: 1,
    forfeitedAfter: true,
  };
  const record = {
    ...fixed,
    winCondition: 'damage',
    startingHealth: 50,
    completed: true,
    playedRounds: 1,
  };
  const damage = [survivor, left];
  const parsed = matchRecordSchema.parse({
    ...record,
    damage: [survivor, { ...left, profileId: 'private' }],
  });
  expect(parsed.damage).toEqual(damage);
  expect(matchRecordSchema.safeParse({ ...fixed, damage }).success).toBe(false);
  for (const row of [
    survivor,
    { ...left, rank: 0 },
    { ...left, health: 1 },
    { ...left, damage: 51 },
    { ...left, forfeitedRound: 2 },
    { ...left, forfeitedRound: undefined },
  ]) {
    expect(matchRecordSchema.safeParse({ ...record, damage: [survivor, row] }).success).toBe(false);
  }
});
