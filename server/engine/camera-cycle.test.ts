import { expect, test } from 'bun:test';
import { CAMERA_MODES, type CameraMode, type PlayedCamera } from '../../shared/camera.ts';
import { lobbySettingsPatchSchema, type LobbySettingsPatch } from '../../shared/lobby-messages.ts';
import {
  matchRecordSchema,
  settingsFileSchema,
  type MatchRecord,
} from '../../shared/storage-schemas.ts';
import { createBotToolQueue } from '../bots/queue.ts';
import { getStatisticsMatch, getStatisticsOverview } from '../storage/statistics.ts';
import { buildCameraSchedule, nmpzRounds, roundCamera } from './camera.ts';
import { makeRoom, makeSettings, makeTarget, startActiveBotRound } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord, finishActiveRoundToResults } from './results.ts';
import type { ReduceOutput, RoomState, RoundTarget } from './types.ts';
import { projectView } from './view.ts';

const playerId = 'h';
const viewer = {
  profileId: 'host-profile',
  nick: 'Host',
  color: 'p-1',
  statisticsFilter: 'all',
} as const;
const start = { type: 'start_match', playerId } as const;

function update(state: RoomState, patch: LobbySettingsPatch) {
  return reduce(state, { type: 'update_lobby', playerId, patch }, 1).state;
}

function lobby(patch: LobbySettingsPatch) {
  const joined = reduce(
    makeRoom(),
    {
      type: 'player_join',
      playerId,
      secret: 's',
      name: viewer.nick,
      color: viewer.color,
      profileId: viewer.profileId,
      isHost: true,
    },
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

test('legacy mode switches preserve stationary Blink but not movement forced off by NMPZ', () => {
  const stationary = lobby({ cameraModes: ['blink'], blinkMoveEnabled: false });
  for (const patch of [{ nmpz: true }, { moveEnabled: true }, { blink: false }]) {
    const switched = update(stationary, patch);
    const mixed = update(switched, { cameraModes: ['nmpz', 'blink'] });
    expect(roundCamera(mixed, 2)).toEqual({ moveEnabled: false, blinkSeconds: 10 });
  }
  const fixed = lobby({ cameraModes: ['blink'], blinkNmpz: true });
  const reset = update(fixed, { nmpz: true });
  expect(reset.settings.blinkMoveEnabled).toBeUndefined();
  const explicit = update(fixed, { nmpz: true, blinkMoveEnabled: false });
  expect(explicit.settings.blinkMoveEnabled).toBe(false);
  expect(
    update(stationary, { blink: false, blinkMoveEnabled: true }).settings.blinkMoveEnabled,
  ).toBe(true);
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
    { type: 'round_prep_failed', matchId, gen, roundNumber, reason: 'Error' },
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
  const results = finishActiveRoundToResults(active, now + 90_000, 'everyone finished');
  const next = { type: 'next_round', playerId, roundNumber: active.roundNumber } as const;
  return reduce(results.state, next, now + 91_000);
}

function archivedDraws(record: MatchRecord) {
  const id = getStatisticsOverview([record], viewer, 'self', 0)?.matches[0]?.id;
  if (!id) throw new Error('Missing match');
  const detail = getStatisticsMatch([record], viewer.profileId, id);
  expect(detail).not.toHaveProperty('cameraSchedule');
  return detail?.rounds.map((round) => round.camera);
}

function compareDraws(state: RoomState, modes: CameraMode[]) {
  const expected = modes.map<PlayedCamera>((mode) =>
    mode === 'blink' ? { mode, seconds: 3, movement: 'stationary' } : { mode },
  );
  const view = projectView(state, playerId);
  expect(view).not.toHaveProperty('cameraSchedule');
  expect(view.final?.rounds.map((round) => round.camera)).toEqual(expected);
  const record = matchRecordSchema.parse(buildMatchRecord(state, 600_000));
  expect(record.cameraSchedule).toEqual(modes);
  expect(archivedDraws(record)).toEqual(expected);
  return record;
}

function expectMixedBlinkSummary(record: MatchRecord) {
  for (const newest of [true, undefined]) {
    const older = newest === undefined ? true : undefined;
    const records = [
      { ...record, blinkMoveEnabled: newest },
      { ...record, endedAt: new Date(500_000).toISOString(), blinkMoveEnabled: older },
    ];
    const overview = getStatisticsOverview(records, viewer, 'self', 0, {
      includeMatchMetrics: true,
    });
    expect(overview?.modes).toHaveLength(1);
    expect(overview?.modes[0]?.games).toBe(2);
    expect(overview?.modes[0]).not.toHaveProperty('blinkMoveEnabled');
    expect(overview?.matches.map((match) => match.blinkMoveEnabled)).toEqual([newest, older]);
    expect(getStatisticsOverview(records, viewer, 'self', 0)?.modes[0]?.blinkMoveEnabled).toBe(
      newest,
    );
  }
}

test('shuffled results stop at the last scored round and old archives never redraw', async () => {
  const initial = lobby({
    rounds: 5,
    cameraModes: [...CAMERA_MODES],
    cameraShuffle: true,
    blinkSeconds: 3,
    blinkMoveEnabled: false,
  });
  const seeded = reduce(initial, { type: 'add_bot', playerId }, 2).state;
  const cameraSchedule = buildCameraSchedule(seeded.settings, () => 0.99);
  let current = reduce({ ...seeded, cameraSchedule }, start, 3);
  const played: CameraMode[] = ['blink', 'nmpz', 'stationary', 'moving'];
  for (const mode of played) current = await play(current, mode);
  const ended = reduce(current.state, { type: 'end_match', playerId }, 500_000);
  expect(ended.state.phase).toBe('FINAL');
  const record = compareDraws(ended.state, played);
  expectMixedBlinkSummary(record);
  expect(archivedDraws({ ...record, cameraSchedule: undefined })).toEqual(
    played.map(() => undefined),
  );
  const partial = { ...record, rounds: record.rounds.slice(1), cameraSchedule: played.slice(0, 2) };
  expect(archivedDraws(partial)).toEqual([{ mode: 'nmpz' }, undefined, undefined]);
  expect(archivedDraws({ ...record, blinkMoveEnabled: undefined })?.[0]).toEqual({
    mode: 'blink',
    seconds: 3,
  });
});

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
  expect(compareDraws(current.state, modes)).toMatchObject({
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

test('legacy Blink settings and records retain their movement without the new flag', () => {
  for (const blinkMoveEnabled of [undefined, false]) {
    const legacy = makeSettings({ blink: true, blinkMoveEnabled });
    const settings = settingsFileSchema.parse(JSON.parse(JSON.stringify(legacy)));
    expect(settings).not.toHaveProperty('blinkNmpz');
    const active = startActiveBotRound(settings);
    expect(roundCamera(active)).toEqual({
      moveEnabled: blinkMoveEnabled !== false,
      blinkSeconds: 10,
    });
    expect(nmpzRounds(active)).toBe(0);
    const record = matchRecordSchema.parse(buildMatchRecord(active, 15_000));
    expect(record).not.toHaveProperty('blinkNmpz');
    expect(record).not.toHaveProperty('nmpz');
  }
});

test('Blink NMPZ survives settings serialization, overrides movement and resets on mode changes', () => {
  const patch = lobbySettingsPatchSchema.parse({
    cameraModes: ['blink'],
    blinkNmpz: true,
    blinkMoveEnabled: true,
  });
  expect(patch.blinkNmpz).toBe(true);
  expect(lobbySettingsPatchSchema.safeParse({ blinkNmpz: 'true' }).success).toBe(false);
  const fixed = lobby(patch);
  const settings = settingsFileSchema.parse(JSON.parse(JSON.stringify(fixed.settings)));
  expect(settings).toMatchObject({
    blink: true,
    nmpz: false,
    blinkNmpz: true,
    moveEnabled: false,
    blinkMoveEnabled: false,
  });
  const restored = makeRoom({ settings: { ...settings, blinkMoveEnabled: true } });
  expect(projectView(restored, playerId)).toMatchObject({
    cameraModes: ['blink'],
    nmpz: true,
    blinkNmpz: true,
    blinkMoveEnabled: false,
    moveEnabled: false,
  });
  expect(nmpzRounds(restored)).toBe(settings.rounds);
  const stationary = update(fixed, { blinkMoveEnabled: false, blinkNmpz: false });
  expect(roundCamera(stationary)).toEqual({ moveEnabled: false, blinkSeconds: 10 });
  expect(nmpzRounds(stationary)).toBe(0);
  const moving = update(fixed, { blinkMoveEnabled: true });
  expect(roundCamera(moving)).toEqual({ moveEnabled: true, blinkSeconds: 10 });
  const standalone = update(fixed, { cameraModes: ['nmpz'] });
  expect(roundCamera(standalone)).toEqual({ moveEnabled: false, nmpz: true });
  expect(standalone.settings.blinkNmpz).toBeUndefined();
  expect(roundCamera(update(standalone, { cameraModes: ['blink'] }))).toEqual({
    moveEnabled: true,
    blinkSeconds: 10,
  });
  expect(roundCamera(update(fixed, { blink: true }))).toEqual({
    moveEnabled: true,
    blinkSeconds: 10,
  });
  expect(roundCamera(lobby({ blink: true, blinkNmpz: true }))).toEqual({
    moveEnabled: false,
    nmpz: true,
    blinkSeconds: 10,
  });
});

test('Blink and standalone NMPZ consume separate frame slots without sharing deadlines', () => {
  const mixed = lobby({
    rounds: 5,
    cameraModes: ['moving', 'nmpz', 'blink'],
    blinkNmpz: true,
    blinkSeconds: 2,
  });
  expect(mixed.cameraSchedule).toEqual(['moving', 'nmpz', 'blink', 'moving', 'nmpz']);
  expect(nmpzRounds(mixed)).toBe(3);
  expect(nmpzRounds({ ...mixed, cameraSchedule: undefined })).toBe(3);
  expect(roundCamera(mixed, 2)).toEqual({ moveEnabled: false, nmpz: true });
  expect(roundCamera(mixed, 3)).toEqual({ moveEnabled: false, nmpz: true, blinkSeconds: 2 });
  expect(roundCamera(mixed, 4)).toEqual({ moveEnabled: true });
  const shuffled = update(mixed, { cameraShuffle: true, rounds: 2 });
  const schedule = buildCameraSchedule(shuffled.settings, () => 0.99);
  expect(schedule).toEqual(['blink', 'nmpz']);
  expect(nmpzRounds({ ...shuffled, cameraSchedule: schedule })).toBe(2);
  const edited = update(shuffled, { blinkMoveEnabled: true, blinkNmpz: false });
  expect(edited.cameraSchedule).toBe(shuffled.cameraSchedule);
  expect(nmpzRounds({ ...edited, cameraSchedule: schedule })).toBe(1);
});

test('each human loads the fixed frame, loses it at Blink expiry and can still score', () => {
  const host = lobby({ cameraModes: ['blink'], blinkNmpz: true, blinkSeconds: 3 });
  const guest = reduce(
    host,
    {
      type: 'player_join',
      playerId: 'g',
      secret: 'guest',
      name: 'Guest',
      color: 'p-2',
      isHost: false,
    },
    2,
  ).state;
  const guestReady = reduce(guest, { type: 'lobby_ready', playerId: 'g', gen: guest.gen }, 2);
  expect(guestReady.ack).toBe('ok');
  const loading = reduce(guestReady.state, start, 3);
  expect(loading.ack).toBe('ok');
  const { matchId, gen, roundNumber } = loading.state;
  expect(loading.effects.find((e) => e.type === 'prepare_round')).toMatchObject({
    nmpzViewers: [playerId, 'g'],
    nmpzSize: { width: 320, height: 180 },
  });
  const target = {
    ...makeTarget(),
    nmpzFrame: { width: 320, height: 180, heading: 0, url: '/still', jpeg: Buffer.alloc(1) },
  };
  let ready = reduce(
    loading.state,
    { type: 'round_prepared', matchId, gen, roundNumber, target },
    4,
  ).state;
  for (const id of [playerId, 'g']) {
    expect(projectView(ready, id).loading?.nmpzFrame?.url).toBe('/still');
    expect(ready.loadingOrActive?.countdownStartsAt).toBeNull();
    ready = reduce(ready, { type: 'pano_loaded', playerId: id, roundNumber }, 5).state;
  }
  const active = reduce(ready, { type: 'countdown_done', matchId, gen }, 10_000).state;
  let result = active;
  for (const id of [playerId, 'g']) {
    const before = projectView(active, id, 12_999).active;
    expect(before).toMatchObject({ nmpzFrame: { url: '/still' }, blinkEndsAt: 13_000 });
    expect(before?.panoId).toBeUndefined();
    expect(projectView(active, id, 13_000).active?.nmpzFrame).toBeUndefined();
    const answer = reduce(
      result,
      { type: 'submit_guess', playerId: id, roundNumber, lat: target.lat, lng: target.lng },
      14_000,
    );
    expect(answer.ack).toBe('ok');
    result = answer.state;
  }
  for (const id of [playerId, 'g']) expect(result.players[id]?.totalScore).toBe(5000);
  const record = matchRecordSchema.parse(buildMatchRecord(result, 15_000));
  expect(record).toMatchObject({
    cameraModes: ['blink'],
    nmpz: true,
    blinkNmpz: true,
    blinkMoveEnabled: false,
    moveEnabled: false,
    blinkSeconds: 3,
  });
  expect(record).not.toHaveProperty('cameraSchedule');
});
