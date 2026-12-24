import { expect, test } from 'bun:test';
import type { CameraMode } from './camera.ts';
import {
  type ClientMessage,
  clientMessageSchema,
  type LobbySettingsPatch,
  lobbySettingsPatchSchema,
} from './protocol.ts';
import {
  createDefaultSettings,
  MATCH_RECORD_VERSION,
  type MatchRecord,
  matchRecordSchema,
  MAX_GOAL_VALUE,
  MAX_MATCH_ROUNDS,
  settingsFileSchema,
  type WinCondition,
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
const fixed = {
  ...legacy,
  version: MATCH_RECORD_VERSION,
  map: 'airports',
  region: 'world',
} satisfies MatchRecord;

test('legacy settings and archives do not acquire dynamic fields', () => {
  const defaults = createDefaultSettings();
  expect(settingsFileSchema.parse(defaults)).toEqual(defaults);
  expect(matchRecordSchema.parse(legacy)).toEqual(fixed);
  expect(matchRecordSchema.parse(fixed)).toEqual(fixed);
});

test('settings and lobby updates preserve separate mode preferences and accept partial changes', () => {
  const patch = {
    winCondition: 'damage',
    startingHealth: 1,
    scoreTarget: MAX_GOAL_VALUE,
  } satisfies LobbySettingsPatch;
  const settings = { ...createDefaultSettings(), ...patch };
  expect(settingsFileSchema.parse(settings)).toEqual(settings);
  const message = { type: 'update_lobby', seq: 1, patch } satisfies ClientMessage;
  expect(clientMessageSchema.parse(message)).toEqual(message);
  const fields: LobbySettingsPatch[] = [
    { scoreTarget: 50 },
    { winCondition: 'score' },
    { winCondition: 'rounds' },
  ];
  for (const field of fields) {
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

const participants: MatchRecord['participants'] = ['one', 'two'].map((id, index) => ({
  id,
  name: id,
  isAi: index === 1,
  color: index === 0 ? 'p-1' : 'p-2',
  totalScore: 0,
  rank: index + 1,
  answeredRounds: 0,
  totalDistanceKm: 0,
}));
const roster = participants.map(({ id, rank }) => ({ id, rank, health: 50, damage: 0, score: 0 }));

test('only dynamic archives allow long camera schedules and require explicit completion', () => {
  const cameraSchedule = Array.from({ length: MAX_MATCH_ROUNDS + 1 }, (): CameraMode => 'moving');
  expect(matchRecordSchema.safeParse({ ...fixed, cameraSchedule }).success).toBe(false);
  const dynamicGoals: WinCondition[] = ['score', 'damage'];
  for (const winCondition of dynamicGoals) {
    const record = {
      ...fixed,
      winCondition,
      cameraSchedule,
      ...(winCondition === 'damage' && { participants, damage: roster }),
    };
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
    participants,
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

test('damage archives require distinct starting contestants and one survivor for a win', () => {
  const game = { ...fixed, participants, playedRounds: 1, winCondition: 'damage', completed: true };
  const eliminated = roster.map((seat) => ({ ...seat, health: 0, eliminatedRound: 1 }));
  const damage = [roster[0], eliminated[1]];
  for (const invalid of [
    game,
    { ...game, completed: false },
    { ...game, damage: roster },
    { ...game, damage: eliminated },
    { ...game, damage: roster.slice(0, 1) },
    { ...game, damage: [roster[0], eliminated[0]] },
    { ...game, damage, participants: participants.slice(0, 1) },
    { ...game, damage, participants: participants.slice(1) },
    { ...game, damage, participants: [...participants, participants[0]] },
    { ...game, damage, playedRounds: 0 },
    { ...game, winCondition: 'score', playedRounds: 0 },
  ]) {
    expect(matchRecordSchema.safeParse(invalid).success).toBe(false);
  }
});
