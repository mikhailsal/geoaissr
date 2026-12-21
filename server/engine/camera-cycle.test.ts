import { expect, test } from 'bun:test';
import { CAMERA_MODES, type CameraMode } from '../../shared/camera.ts';
import { lobbySettingsPatchSchema, type LobbySettingsPatch } from '../../shared/lobby-messages.ts';
import { matchRecordSchema, settingsFileSchema } from '../../shared/storage-schemas.ts';
import { createBotToolQueue } from '../bots/queue.ts';
import { buildCameraSchedule, nmpzRounds, roundCamera } from './camera.ts';
import { makeRoom, makeSettings, makeTarget, startActiveBotRound } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord, finishActiveRoundToResults } from './results.ts';
import type { ReduceOutput, RoomState, RoundTarget } from './types.ts';
import { projectView } from './view.ts';

const playerId = 'h';
const start = { type: 'start_match', playerId } as const;

function update(state: RoomState, patch: LobbySettingsPatch) {
  return reduce(state, { type: 'update_lobby', playerId, patch }, 1).state;
}

function lobby(patch: LobbySettingsPatch) {
  const joined = reduce(
    makeRoom(),
    { type: 'player_join', playerId, secret: 's', name: 'Хост', color: 'p-1', isHost: true },
    0,
  );
  return update(joined.state, patch);
}

test('settings and patches canonicalize modes and reject invalid selections', () => {
  const valid = { cameraModes: ['blink', 'moving'], cameraShuffle: true, blinkMoveEnabled: false };
  const expected: LobbySettingsPatch = { ...valid, cameraModes: ['moving', 'blink'] };
  expect(lobbySettingsPatchSchema.parse(valid)).toEqual(expected);
  expect(settingsFileSchema.parse({ ...makeSettings(), ...valid })).toMatchObject(expected);
  for (const cameraModes of [[], ['moving', 'moving'], ['other'], [...CAMERA_MODES, 'blink']]) {
    expect(lobbySettingsPatchSchema.safeParse({ cameraModes }).success).toBe(false);
    expect(settingsFileSchema.safeParse({ ...makeSettings(), cameraModes }).success).toBe(false);
  }
});

test('legacy flags select one mode and legacy edits can replace a mixed selection', () => {
  const settings = makeSettings({ nmpz: true, blink: true, moveEnabled: false });
  expect(projectView(makeRoom({ settings }), playerId)).toMatchObject({
    cameraModes: ['nmpz'],
    cameraShuffle: false,
    blinkMoveEnabled: true,
  });
  const mixed = lobby({ cameraModes: [...CAMERA_MODES], blinkSeconds: 100 });
  expect(projectView(mixed, playerId)).toMatchObject({ nmpz: true, blinkSeconds: 89 });
  const edited = update(mixed, { blinkSeconds: 5 });
  expect(edited.cameraSchedule).toBe(mixed.cameraSchedule);
  const stationary = update(edited, { moveEnabled: false });
  expect(projectView(stationary, playerId).cameraModes).toEqual(['stationary']);
  expect(stationary.cameraSchedule).toBeUndefined();
  const blink = update(stationary, { blink: true });
  expect(projectView(blink, playerId)).toMatchObject({
    cameraModes: ['blink'],
    moveEnabled: true,
    blinkSeconds: 5,
  });
});

test('legacy Blink restores movement unless explicitly disabled, independently of duration', () => {
  const stationary = lobby({ cameraModes: ['blink'], blinkMoveEnabled: false });
  const edited = update(stationary, { blinkSeconds: 7 });
  expect(projectView(edited, playerId)).toMatchObject({ moveEnabled: false, blinkSeconds: 7 });
  const moving = update(edited, { blink: true });
  expect(projectView(moving, playerId)).toMatchObject({
    moveEnabled: true,
    blinkMoveEnabled: true,
    blinkSeconds: 7,
  });
  const explicit = update(moving, { blink: true, blinkMoveEnabled: false });
  expect(projectView(explicit, playerId)).toMatchObject({ moveEnabled: false, blinkSeconds: 7 });
});

test('each cycle reshuffles and excludes the previous last mode from its first draw', () => {
  const settings = makeSettings({
    cameraModes: ['moving', 'stationary', 'nmpz'],
    cameraShuffle: true,
    rounds: 7,
  });
  // Without the boundary exclusion, draws four and seven repeat moving and NMPZ respectively.
  const draws = [0.9, 0.8, 0, 0, 0, 0, 0.9];
  const schedule = buildCameraSchedule(settings, () => draws.shift() ?? 0);
  expect(schedule).toEqual([
    'nmpz',
    'stationary',
    'moving',
    'stationary',
    'moving',
    'nmpz',
    'stationary',
  ]);
  expect(schedule[3]).not.toBe(schedule[2]);
  expect(schedule[6]).not.toBe(schedule[5]);
});

test('every shuffled cycle contains each selected mode once and avoids boundary repeats', () => {
  for (const length of [1, 2, 3, 4]) {
    const cameraModes = CAMERA_MODES.slice(0, length);
    const settings = makeSettings({ rounds: 19, cameraModes, cameraShuffle: true });
    const schedule = buildCameraSchedule(settings, () => 0.75);
    expect(Object.isFrozen(schedule)).toBe(true);
    expect(schedule).toHaveLength(19);
    for (let i = 0; i < schedule.length; i += length) {
      const cycle = schedule.slice(i, i + length);
      expect(new Set(cycle).size).toBe(cycle.length);
      expect(cycle.every((mode) => cameraModes.includes(mode))).toBe(true);
      if (i && length > 1) expect(schedule[i]).not.toBe(schedule[i - 1]);
    }
  }
});

test('the exact shuffled partial cycle used by preflight survives a retry', () => {
  const state = lobby({ rounds: 2, cameraModes: [...CAMERA_MODES], cameraShuffle: true });
  expect(nmpzRounds(state)).toBe(state.cameraSchedule?.includes('nmpz') ? 1 : 0);
  const loading = reduce(state, start, 2).state;
  const { matchId, gen, roundNumber } = loading;
  const failed = reduce(
    loading,
    { type: 'round_prep_failed', matchId, gen, roundNumber, reason: 'Ошибка' },
    3,
  );
  const retry = reduce(failed.state, { type: 'retry_round', playerId, gen }, 4);
  expect(retry.ack).toBe('ok');
  expect(retry.state.cameraSchedule).toBe(state.cameraSchedule);
  expect(projectView(retry.state, playerId)).not.toHaveProperty('cameraSchedule');
});

function activate(loading: ReduceOutput, mode: CameraMode, now: number) {
  const { matchId, gen, roundNumber } = loading.state;
  const prepare = loading.effects.find((effect) => effect.type === 'prepare_round');
  expect(Boolean(prepare?.nmpzSize)).toBe(mode === 'nmpz');
  const target: RoundTarget = makeTarget(roundNumber);
  if (mode === 'nmpz') {
    const jpeg = Buffer.alloc(1);
    target.nmpzFrame = { width: 320, height: 180, heading: 0, url: '/still', jpeg };
  }
  const ready = reduce(
    loading.state,
    { type: 'round_prepared', matchId, gen, roundNumber, target },
    now - 2,
  );
  const launch = ready.effects.find((effect) => effect.type === 'start_bot_processes');
  expect(launch?.moveEnabled).toBe(mode === 'moving');
  const pano = reduce(ready.state, { type: 'pano_loaded', playerId, roundNumber }, now - 1);
  const active = reduce(pano.state, { type: 'countdown_done', matchId, gen }, now).state;
  const view = projectView(active, playerId, now);
  expect(view.cameraModes).toEqual([...CAMERA_MODES]);
  expect(view.moveEnabled).toBe(mode === 'moving');
  expect(Boolean(view.nmpz)).toBe(mode === 'nmpz');
  expect(Boolean(view.active?.nmpzFrame)).toBe(mode === 'nmpz');
  expect(view.active?.botProgress[0]?.moveLimit).toBe(
    mode === 'nmpz' ? 0 : active.settings.bots[0]?.moveLimit,
  );
  expect(view.blinkSeconds).toBe(mode === 'blink' ? 3 : undefined);
  expect(view.active?.blinkEndsAt).toBe(mode === 'blink' ? now + 3000 : undefined);
  if (mode === 'blink') {
    expect(projectView(active, playerId, now + 3000).active?.panoId).toBeUndefined();
  }
  return { active, launch, target };
}

async function play(loading: ReduceOutput, mode: CameraMode) {
  const now = loading.state.roundNumber * 100_000;
  const { active, launch, target } = activate(loading, mode, now);
  if (!launch) throw new Error('Missing bot launch');
  let expired = false;
  const queue = createBotToolQueue({
    moveLimit: 4,
    moveEnabled: launch.moveEnabled,
    nmpz: !!target.nmpzFrame,
    handlers: {
      waitObserveRelease: () => Promise.resolve(),
      executeObserve: () => Promise.resolve({ text: 'ok' }),
      executeLook: () => Promise.resolve({ text: 'ok' }),
      executeMove: () => Promise.resolve({ text: 'ok' }),
      onGuess: () => undefined,
      onTurnsChanged: () => undefined,
      getRemainingTimeSec: () => 60,
      blinkExpired: () => expired,
    },
  });
  const move = await queue.dispatch('move', { heading: 90 });
  const look = await queue.dispatch('look', { heading: 180 });
  expect(Boolean(move.isError)).toBe(mode !== 'moving');
  expect(Boolean(look.isError)).toBe(mode === 'nmpz');
  if (mode === 'blink') {
    expired = true;
    expect((await queue.dispatch('look', { heading: 270 })).isError).toBe(true);
  }
  const results = finishActiveRoundToResults(active, now + 90_000, 'все завершили');
  const next = { type: 'next_round', playerId, roundNumber: active.roundNumber } as const;
  return reduce(results.state, next, now + 91_000);
}

test('human and bot cameras follow the schedule without leaking rules across rounds or games', async () => {
  const initial = lobby({
    rounds: 5,
    cameraModes: [...CAMERA_MODES],
    blinkSeconds: 3,
    blinkMoveEnabled: false,
  });
  const seeded = reduce(initial, { type: 'add_bot', playerId }, 2).state;
  const settings = structuredClone(seeded.settings);
  let current = reduce(seeded, start, 3);
  const modes: CameraMode[] = [...CAMERA_MODES, 'moving'];
  for (const mode of modes) current = await play(current, mode);
  expect(current.state.phase).toBe('FINAL');
  expect(current.state.settings).toEqual(settings);
  expect(matchRecordSchema.parse(buildMatchRecord(current.state, 600_000))).toMatchObject({
    cameraModes: [...CAMERA_MODES],
    cameraSchedule: modes,
    cameraShuffle: false,
    blinkMoveEnabled: false,
    blinkSeconds: 3,
  });
  const again = { type: 'play_again', playerId, gen: current.state.gen } as const;
  const reopened = reduce(current.state, again, 600_001).state;
  expect(reopened.cameraSchedule).not.toBe(current.state.cameraSchedule);
  const next = update(reopened, { cameraModes: ['stationary'] });
  const nextMatch = reduce(next, start, 600_002).state;
  expect(nextMatch.cameraSchedule).toBeUndefined();
  const schedule = buildCameraSchedule(nextMatch.settings);
  for (let i = 1; i <= nextMatch.settings.rounds; i++) {
    expect(roundCamera(nextMatch, i)).toEqual({ moveEnabled: false });
  }
  expect(schedule).toHaveLength(5);
  expect(schedule.every((mode) => mode === 'stationary')).toBe(true);
});

test('single modes keep legacy records except for stationary Blink', () => {
  for (const mode of CAMERA_MODES) {
    const active = startActiveBotRound(makeSettings({ cameraModes: [mode] }));
    const record = buildMatchRecord(active, 15_000);
    expect(record).not.toHaveProperty('cameraModes');
    expect(record).not.toHaveProperty('cameraSchedule');
  }
  const settings = makeSettings({ cameraModes: ['blink'], blinkMoveEnabled: false });
  const stationary = startActiveBotRound(settings);
  const record = matchRecordSchema.parse(buildMatchRecord(stationary, 15_000));
  expect(record).toMatchObject({ moveEnabled: false, blinkMoveEnabled: false, blinkSeconds: 10 });
  expect(record).not.toHaveProperty('cameraSchedule');
});
