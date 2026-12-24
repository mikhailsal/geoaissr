import { expect, test } from 'bun:test';
import { matchRecordSchema, type SettingsFile } from '../../shared/storage-schemas.ts';
import { validateWrite } from '../storage/preflight.ts';
import { matchKey } from '../storage/statistics-sample.ts';
import { getStatisticsMatch } from '../storage/statistics.ts';
import { makeRoom, makeSettings, makeTarget, startActiveBotRound } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord } from './results.ts';
import { createLoadingStateForRound } from './round.ts';
import type { RoomState, RoundTarget } from './types.ts';
import { projectView } from './view.ts';

const start = 10_000;
const end = start + 90_000;

function join(state: RoomState, playerId: string, profileId?: string) {
  return reduce(
    state,
    {
      type: 'player_join',
      playerId,
      profileId,
      secret: playerId,
      name: playerId,
      color: playerId === 'h' ? 'p-1' : playerId === 'g' ? 'p-2' : 'p-3',
      isHost: playerId === 'h',
    },
    10,
  ).state;
}

function active(settings: Partial<SettingsFile> = {}, target: RoundTarget = makeTarget()) {
  let state = makeRoom({ settings: makeSettings(settings) });
  state = join(join(state, 'h', 'host-profile'), 'g', 'guest-profile');
  state = reduce(state, { type: 'start_match', playerId: 'h', legacyLobby: true }, 100).state;
  const { matchId, gen, roundNumber } = state;
  state = reduce(state, { type: 'round_prepared', matchId, gen, roundNumber, target }, 200).state;
  for (const playerId of state.playerOrder) {
    state = reduce(state, { type: 'pano_loaded', playerId, roundNumber }, 300).state;
  }
  state = reduce(state, { type: 'countdown_done', matchId, gen }, start).state;
  expect(state.phase).toBe('ROUND_ACTIVE');
  return state;
}

function report({ matchId, gen, roundNumber }: RoomState, playerId = 'h') {
  return {
    type: 'view_rendered',
    matchId,
    gen,
    roundNumber,
    playerId,
    heading: 0,
    pitch: 0,
    horizontalFov: 180,
  } as const;
}

function seenByBoth(state: RoomState) {
  for (const id of ['h', 'g']) {
    state = reduce(state, report(state, id), start + 100).state;
  }
  return state;
}

function submit(state: RoomState, playerId: string, at: number) {
  return reduce(state, { type: 'submit_guess', playerId, roundNumber: 1, lat: 45, lng: 10 }, at)
    .state;
}

function expire(state: RoomState, now = end) {
  const { matchId, gen } = state;
  return reduce(state, { type: 'deadline_tick', kind: 'round', matchId, gen }, now).state;
}

function opening(state: RoomState) {
  return buildMatchRecord(state, end + 1).rounds[0]?.privateOpening;
}

test('only a fresh, live, visible-round report from a seated profile creates evidence', () => {
  const state = join(active(), 'spectator', 'not-playing');
  const event = report(state);
  for (const change of [
    { gen: state.gen - 1 },
    { matchId: 'other' },
    { roundNumber: 2 },
    { playerId: 'spectator' },
    { playerId: 'bot' },
    { heading: 90 },
    { pitch: 1 },
    { horizontalFov: 90 },
  ]) {
    expect(reduce(state, { ...event, ...change }, start + 1).state).toBe(state);
  }
  const countdown: RoomState = { ...state, phase: 'ROUND_LOADING' };
  expect(reduce(countdown, event, start).state).toBe(countdown);
  expect(reduce(state, event, end).state).toBe(state);
  const legacy = buildMatchRecord(expire(state), end + 1);
  expect(legacy.rounds).toHaveLength(1);
  expect(JSON.stringify(legacy)).not.toContain('privateOpening');
  expect(matchRecordSchema.parse(legacy)).toEqual(legacy);
});

test('a failed load or an anonymous seat does not prove exposure even after preload', () => {
  const state = active();
  const host = state.players.h;
  if (!host) throw new Error('missing host');
  for (const change of [{ mapsError: 'failed' }, { profileId: undefined }, { connected: false }]) {
    const unavailable = { ...state, players: { ...state.players, h: { ...host, ...change } } };
    expect(reduce(unavailable, report(state), start).state).toBe(unavailable);
  }
});

test('manual time starts after countdown, not first draft, and freezes before a same-tick push', () => {
  let state = seenByBoth(active({ pushEnabled: true }));
  state = reduce(
    state,
    { type: 'set_pin', playerId: 'h', roundNumber: 1, lat: 44, lng: 9 },
    start + 400,
  ).state;
  state = submit(state, 'h', start + 16_400);
  state = submit(state, 'g', start + 16_400);
  expect(opening(state)).toEqual({
    panoId: 'pano-1',
    heading: 0,
    pitch: 0,
    horizontalFov: 180,
    roundDurationSec: 90,
    camera: { mode: 'moving' },
    attempts: [
      {
        id: 'h',
        profileId: 'host-profile',
        exposedAtMs: start + 100,
        outcome: 'confirmed',
        elapsedMs: 16_400,
        clockShortened: false,
      },
      {
        id: 'g',
        profileId: 'guest-profile',
        exposedAtMs: start + 100,
        outcome: 'confirmed',
        elapsedMs: 16_400,
        clockShortened: true,
      },
    ],
  });
});

test('a grace submission is a final pin at the cut deadline, not a manual confirmation', () => {
  let state = seenByBoth(active({ pushEnabled: true }));
  state = submit(state, 'h', start + 1000);
  const cut = start + 16_000;
  // This grace submission repeats the pin already present at the cut.
  state = reduce(
    state,
    { type: 'set_pin', playerId: 'g', roundNumber: 1, lat: 45, lng: 10 },
    cut - 1,
  ).state;
  state = submit(state, 'g', cut + 1);
  const guest = opening(expire(state, cut + 2))?.attempts[1];
  expect(guest).toEqual({
    id: 'g',
    profileId: 'guest-profile',
    exposedAtMs: start + 100,
    outcome: 'unconfirmed',
    clockShortened: true,
    atTimeout: true,
  });
});

test('an ineffectual push keeps the full allowance, even for a timeout without a pin', () => {
  const state = submit(seenByBoth(active({ pushEnabled: true })), 'h', end - 500);
  expect(opening(expire(state))?.attempts[1]).toEqual({
    id: 'g',
    profileId: 'guest-profile',
    exposedAtMs: start + 100,
    outcome: 'no_pin',
    clockShortened: false,
    atTimeout: true,
  });
});

function stillTarget(): RoundTarget {
  return {
    ...makeTarget(),
    nmpzFrame: {
      url: 'private-session',
      heading: 137,
      width: 640,
      height: 360,
      jpeg: Buffer.from('frame'),
    },
  };
}

function guessMapFailed(state: RoomState) {
  return reduce(
    state,
    {
      type: 'client_error',
      playerId: 'h',
      source: 'maps_js',
      code: 'guess_map_load',
      message: 'unavailable',
    },
    start,
  ).state;
}

test('a guess-map failure does not erase a rendered NMPZ or Blink still', () => {
  const settings: Partial<SettingsFile>[] = [
    { cameraModes: ['nmpz'] },
    { cameraModes: ['blink', 'moving'], cameraShuffle: false, blinkSeconds: 3, blinkNmpz: true },
  ];
  for (const mode of settings) {
    const state = guessMapFailed(active(mode, stillTarget()));
    expect(state.players.h?.mapsError).toContain('guess_map_load');
    expect(opening(expire(state))).toBeUndefined();
    const frame = { ...report(state), heading: 137, horizontalFov: 90 };
    expect(reduce(state, { ...frame, heading: 138 }, start + 1).ack).toBe('invalid');
    const visible = reduce(state, frame, start + 1);
    expect(visible.ack).toBe('ok');
    expect(opening(expire(visible.state))?.attempts).toEqual([
      {
        id: 'h',
        profileId: 'host-profile',
        exposedAtMs: start + 1,
        outcome: 'no_pin',
        clockShortened: false,
        atTimeout: true,
      },
    ]);
  }
});

test('an NMPZ option in the rotation does not exempt the current interactive camera', () => {
  const mixed = active({ cameraModes: ['moving', 'nmpz'], cameraShuffle: false });
  const state = guessMapFailed(cameraStatus(mixed, 'pano', 'ZERO_RESULTS'));
  expect(reduce(state, report(state), start + 1).ack).toBe('invalid');
});

test('Blink records its actual mixed draw and frame, not a provider URL or covered view', () => {
  const target = stillTarget();
  const state = active(
    { cameraModes: ['blink', 'moving'], cameraShuffle: false, blinkSeconds: 3, blinkNmpz: true },
    target,
  );
  const frame = { ...report(state), heading: 137, horizontalFov: 90 };
  expect(reduce(state, report(state), start + 1).state).toBe(state);
  expect(reduce(state, frame, start + 3000).state).toBe(state);
  const visible = reduce(state, frame, start + 1).state;
  const record = buildMatchRecord(expire(submit(visible, 'h', start + 17_001)), end + 1);
  expect(record.rounds[0]?.privateOpening).toEqual({
    panoId: 'pano-1',
    heading: 137,
    pitch: 0,
    horizontalFov: 90,
    roundDurationSec: 90,
    camera: { mode: 'blink', seconds: 3, movement: 'nmpz' },
    attempts: [
      {
        id: 'h',
        profileId: 'host-profile',
        exposedAtMs: start + 1,
        outcome: 'confirmed',
        elapsedMs: 17_001,
        clockShortened: false,
      },
    ],
  });
  expect(JSON.stringify(record)).not.toContain('private-session');
});

test('the first exposure survives reconnect and seat rekey and stays private through replay', () => {
  const initial = active({ moveEnabled: false });
  const visible = reduce(initial, report(initial), start + 1).state;
  const disconnected = reduce(
    visible,
    { type: 'player_disconnect', playerId: 'h' },
    start + 100,
  ).state;
  const back = reduce(
    disconnected,
    { type: 'player_reconnect', playerId: 'h', isHost: true, profileId: 'host-profile' },
    start + 200,
  ).state;
  expect(reduce(back, report(back), start + 300).state).toBe(back);
  const results = expire(back);
  const migrated = reduce(
    results,
    {
      type: 'player_reclaim_nick',
      oldPlayerId: 'h',
      playerId: 'new',
      profileId: 'host-profile',
      newSecret: 'replaced',
    },
    end + 1,
  ).state;
  const record = buildMatchRecord(migrated, end + 2);
  const saved: unknown = JSON.parse(JSON.stringify(record));
  expect(validateWrite('matches', saved)).toEqual(saved);
  const parsed = matchRecordSchema.parse(saved);
  expect(parsed.rounds[0]?.privateOpening?.camera).toEqual({ mode: 'stationary' });
  expect(parsed.rounds[0]?.privateOpening?.attempts).toEqual([
    {
      id: 'new',
      profileId: 'host-profile',
      exposedAtMs: start + 1,
      outcome: 'no_pin',
      atTimeout: true,
      clockShortened: false,
    },
  ]);
  expect(parsed.rounds[0]?.answers?.some((a) => a.id === 'new')).toBe(true);
  const replay = getStatisticsMatch([parsed], 'guest-profile', matchKey(parsed));
  expect(replay).not.toBeNull();
  for (const view of [
    projectView(visible, 'g'),
    projectView(back, 'h'),
    projectView(results, 'g'),
    replay,
  ]) {
    expect(JSON.stringify(view)).not.toMatch(
      /privateOpening|exposedAtMs|clockShortened|host-profile/,
    );
  }
});

// Value: protects=the human request, not the AI crop or the controls from the earlier game.
test('restored openings are validated and archived against the current round controls', () => {
  const wide = { heading: 28.4, pitch: 5, horizontalFov: 180 };
  const fixed = active(
    { nmpz: true },
    {
      ...makeTarget(),
      opening: wide,
      nmpzFrame: {
        heading: wide.heading,
        width: 640,
        height: 360,
        url: '/thumb/a',
        jpeg: Buffer.from([0]),
      },
    },
  );
  const wrong = { ...report(fixed), heading: wide.heading, horizontalFov: 90 };
  expect(reduce(fixed, wrong, start + 1).state).toBe(fixed);
  const seen = reduce(fixed, { ...report(fixed), ...wide }, start + 2).state;
  expect(opening(expire(seen))).toMatchObject({ ...wide, camera: { mode: 'nmpz' } });

  const narrow = { heading: 137, pitch: 0, horizontalFov: 90 };
  const interactive = active({ moveEnabled: false }, { ...makeTarget(), opening: narrow });
  expect(reduce(interactive, report(interactive), start + 1).state).toBe(interactive);
  const turned = reduce(interactive, { ...report(interactive), ...narrow }, start + 2).state;
  expect(opening(expire(turned))).toMatchObject({ ...narrow, camera: { mode: 'stationary' } });
});

test('a failed locked replay cannot count the bot still as a human opening', () => {
  for (const geometry of [
    { heading: 137, pitch: 0, horizontalFov: 180 },
    { heading: 137, pitch: 5, horizontalFov: 90 },
  ]) {
    const state = active({ nmpz: true }, { ...stillTarget(), opening: geometry });
    const failed = guessMapFailed(cameraStatus(state, 'pano', 'ZERO_RESULTS'));
    const event = { ...report(state), ...geometry };
    const rejected = reduce(failed, event, start + 1);
    expect(rejected.ack).toBe('invalid');
    const round = buildMatchRecord(expire(rejected.state), end + 1).rounds[0];
    expect(round?.privateOpening).toBeUndefined();
    expect(round?.privateUnexposed?.attempts[0]?.profileId).toBe('host-profile');
    const recovered = cameraStatus(failed, 'pano', 'OK');
    expect(reduce(recovered, event, start + 2).ack).toBe('ok');
  }
});

test('a draft at the original deadline is a known automatic pin with no invented time', () => {
  const state = seenByBoth(active());
  const placed = reduce(
    state,
    { type: 'set_pin', playerId: 'g', roundNumber: 1, lat: 12, lng: 20 },
    start + 17_000,
  ).state;
  const record = buildMatchRecord(expire(placed), end + 1);
  const round = record.rounds[0];
  const attempt = round?.privateOpening?.attempts[1];
  expect(attempt).toEqual({
    id: 'g',
    profileId: 'guest-profile',
    exposedAtMs: start + 100,
    outcome: 'unconfirmed',
    clockShortened: false,
    atTimeout: true,
  });
  const answer = round?.answers?.find((entry) => entry.id === attempt?.id);
  expect(answer?.lat).toBe(12);
  expect(answer?.lng).toBe(20);
});

function cameraStatus(state: RoomState, source: 'pano' | 'maps_js' | 'map', code: string) {
  return reduce(state, { type: 'client_error', playerId: 'h', source, code, message: '' }, start)
    .state;
}

test('a rendered interactive camera counts despite an unrelated map failure', () => {
  const mixed = active({ cameraModes: ['moving', 'nmpz'], cameraShuffle: false });
  for (const state of [
    guessMapFailed(mixed),
    cameraStatus(mixed, 'map', 'ERROR'),
    cameraStatus(mixed, 'maps_js', 'results_map_load'),
  ]) {
    expect(state.players.h?.mapsError).toBeDefined();
    const visible = reduce(state, report(state), start + 1);
    expect(visible.ack).toBe('ok');
    expect(opening(expire(visible.state))?.attempts[0]?.exposedAtMs).toBe(start + 1);
  }
});

test('only panorama recovery clears a failed interactive camera for the current round', () => {
  const state = active();
  for (const failure of [
    cameraStatus(state, 'pano', 'ZERO_RESULTS'),
    cameraStatus(state, 'maps_js', 'street_view_load'),
    cameraStatus(state, 'maps_js', 'missing_key'),
  ]) {
    const mapOk = cameraStatus(guessMapFailed(failure), 'map', 'OK');
    const loaded = { type: 'pano_loaded', playerId: 'h', roundNumber: 1 } as const;
    const stale = reduce(mapOk, { ...loaded, roundNumber: 2 }, start).state;
    for (const failed of [failure, mapOk, stale]) {
      expect(reduce(failed, report(state), start + 1).ack).toBe('invalid');
      expect(opening(expire(failed))).toBeUndefined();
    }
    for (const recovered of [
      cameraStatus(stale, 'pano', 'OK'),
      reduce(stale, loaded, start).state,
    ]) {
      const visible = reduce(recovered, report(state), start + 2);
      expect(visible.ack).toBe('ok');
      expect(opening(expire(visible.state))?.attempts[0]?.exposedAtMs).toBe(start + 2);
    }
  }
});

test('new and changed pins at or after the cutoff score but are not verified automatic answers', () => {
  const draft = { type: 'set_pin', playerId: 'g', roundNumber: 1, lat: 12, lng: 20 } as const;
  for (const pushEnabled of [false, true]) {
    const state = submit(seenByBoth(active({ pushEnabled })), 'h', start + 1000);
    const cutoff = pushEnabled ? start + 16_000 : end;
    const placed = reduce(state, draft, cutoff - 1).state;
    for (const before of [state, placed]) {
      for (const type of ['set_pin', 'submit_guess'] as const) {
        const event = { ...draft, type, lat: 45, lng: 10 };
        const late = reduce(before, event, cutoff + (type === 'set_pin' ? 0 : 1));
        expect(late.ack).toBe('ok');
        const round = buildMatchRecord(expire(late.state, cutoff + 2), cutoff + 3).rounds[0];
        expect(round?.privateOpening?.attempts[1]).toEqual({
          id: 'g',
          profileId: 'guest-profile',
          exposedAtMs: start + 100,
          outcome: 'unconfirmed',
          clockShortened: pushEnabled,
          atTimeout: false,
        });
        const answer = round?.answers?.find((entry) => entry.id === 'g');
        expect(answer).toMatchObject({ lat: 45, lng: 10 });
        expect(answer?.roundScore).toBeGreaterThan(0);
      }
    }
  }
});

test('an unconfirmed pin without server receipt timing is not a verified timeout pin', () => {
  const state = seenByBoth(active());
  const guest = state.loadingOrActive?.humanGuesses.g;
  if (!guest) throw new Error('missing guest');
  guest.pin = { lat: 45, lng: 10 };
  expect(opening(expire(state))?.attempts[1]).toMatchObject({
    outcome: 'unconfirmed',
    clockShortened: false,
    atTimeout: false,
  });
});

test('a new camera request does not inherit the previous panorama failure', () => {
  const failed = cameraStatus(active(), 'pano', 'ZERO_RESULTS');
  const { nextState } = createLoadingStateForRound(failed, 2, end);
  expect(nextState.players.h?.mapsError).toBeUndefined();
  expect(nextState.players.h?.panoramaFailed).toBeUndefined();
});

test('missing receipts preserve manual timing and the allowance before each push, privately', () => {
  let state = join(active({ pushEnabled: true }), 'spectator', 'not-playing');
  state = submit(state, 'h', start + 16_400);
  state = submit(state, 'g', start + 16_400);
  const record = buildMatchRecord(state, end + 1);
  const parsed = matchRecordSchema.parse(JSON.parse(JSON.stringify(record)));
  expect(parsed.rounds[0]?.privateOpening).toBeUndefined();
  expect(parsed.rounds[0]?.privateUnexposed).toEqual({
    camera: { mode: 'moving' },
    roundDurationSec: 90,
    attempts: [
      {
        id: 'h',
        profileId: 'host-profile',
        outcome: 'confirmed',
        elapsedMs: 16_400,
        clockShortened: false,
      },
      {
        id: 'g',
        profileId: 'guest-profile',
        outcome: 'confirmed',
        elapsedMs: 16_400,
        clockShortened: true,
      },
    ],
  });
  const replay = getStatisticsMatch([parsed], 'guest-profile', matchKey(parsed));
  expect(replay).not.toBeNull();
  for (const view of [projectView(state, 'g'), replay]) {
    expect(JSON.stringify(view)).not.toMatch(/privateUnexposed|clockShortened|elapsedMs/);
  }
});

test('only the unexposed seat needs separate answer evidence and it follows a reclaim', () => {
  const state = active();
  const visible = reduce(state, report(state), start + 1).state;
  const draft = reduce(
    visible,
    { type: 'set_pin', playerId: 'g', roundNumber: 1, lat: 44, lng: 9 },
    start + 200,
  ).state;
  const reclaimed = reduce(
    expire(draft),
    {
      type: 'player_reclaim_nick',
      oldPlayerId: 'g',
      playerId: 'new',
      profileId: 'guest-profile',
      newSecret: 'replaced',
    },
    end + 1,
  ).state;
  const record = buildMatchRecord(reclaimed, end + 2);
  const saved: unknown = JSON.parse(JSON.stringify(record));
  expect(validateWrite('matches', saved)).toEqual(saved);
  const round = matchRecordSchema.parse(saved).rounds[0];
  expect(round?.privateOpening?.attempts.map((a) => a.id)).toEqual(['h']);
  expect(round?.privateUnexposed?.attempts).toEqual([
    {
      id: 'new',
      profileId: 'guest-profile',
      outcome: 'unconfirmed',
      atTimeout: true,
      clockShortened: false,
    },
  ]);
  expect(round?.answers?.some((a) => a.id === 'new')).toBe(true);
  expect(
    buildMatchRecord(expire(seenByBoth(state)), end + 1).rounds[0]?.privateUnexposed,
  ).toBeUndefined();
});

test('anonymous human timeout is retained without inventing a profile or including bots', () => {
  const state = startActiveBotRound(makeSettings());
  const round = buildMatchRecord(expire(state), end + 1).rounds[0];
  expect(round?.privateOpening).toBeUndefined();
  expect(round?.privateUnexposed?.attempts).toEqual([
    { id: 'h', outcome: 'no_pin', atTimeout: true, clockShortened: false },
  ]);
});
