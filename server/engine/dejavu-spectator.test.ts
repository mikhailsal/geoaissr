import { expect, test } from 'bun:test';
import { reduce } from './reduce.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { createLoadingStateForRound } from './round-loading.ts';
import type { RoomState, RoundTarget } from './types.ts';
import { projectView } from './view.ts';

const opening = { heading: 137, pitch: 0, horizontalFov: 180 };
const panoId = 'saved-panorama';

function join(state: RoomState, playerId: string): RoomState {
  return reduce(
    state,
    {
      type: 'player_join',
      playerId,
      secret: playerId,
      name: playerId,
      isHost: playerId === 'host',
      profileId: `profile-${playerId}`,
      color: playerId === 'host' ? 'p-1' : playerId === 'original' ? 'p-2' : 'p-3',
    },
    100,
  ).state;
}

function prepare(locked: boolean, replay = true): RoomState {
  const settings = makeSettings({ map: replay ? 'dejavu' : 'standard', nmpz: locked });
  const room = join(join(makeRoom({ settings }), 'host'), 'original');
  const target: RoundTarget = { ...makeTarget(), map: settings.map, panoId };
  if (replay) {
    target.opening = opening;
    room.dejavu = {
      profiles: { host: 'profile-host', original: 'profile-original' },
      remaining: [
        {
          ...target,
          opening,
          key: 'private-key',
          previousByProfile: { 'profile-host': { seenAtMs: 1, pin: null, distanceKm: null } },
        },
      ],
    };
  }
  if (locked) {
    target.nmpzFrame = {
      heading: opening.heading,
      width: 640,
      height: 360,
      url: '/thumb/frame',
      jpeg: Buffer.from([1]),
    };
  }
  const loading = createLoadingStateForRound(room, 1, 200).nextState;
  const prepared = reduce(
    loading,
    {
      type: 'round_prepared',
      matchId: room.matchId,
      gen: loading.gen,
      roundNumber: 1,
      target,
    },
    300,
  ).state;
  return join(prepared, 'late');
}

function reconnect(state: RoomState, now: number): RoomState {
  const playerId = 'original';
  const away = reduce(state, { type: 'player_disconnect', playerId }, now).state;
  return reduce(
    away,
    {
      type: 'player_reconnect',
      playerId,
      isHost: false,
      profileId: 'profile-original',
    },
    now + 1,
  ).state;
}

function activate(state: RoomState): RoomState {
  for (const playerId of ['host', 'original']) {
    state = reduce(state, { type: 'pano_loaded', playerId, roundNumber: 1 }, 500).state;
  }
  return reduce(
    state,
    {
      type: 'countdown_done',
      matchId: state.matchId,
      gen: state.gen,
    },
    10_000,
  ).state;
}

function expectAccess(state: RoomState, phase: 'loading' | 'active', locked: boolean) {
  for (const viewer of ['host', 'original', 'late']) {
    const view = projectView(state, viewer, 11_000);
    const wire = JSON.stringify(view);
    expect(wire).not.toMatch(/"(previous|previousByProfile|profiles|remaining)":|private-key/);
    expect(view[phase]).toBeDefined();
    expect(view.viewerIsSpectator).toBe(viewer === 'late');
    if (viewer === 'late') {
      expect(wire).not.toContain(panoId);
      expect(wire).not.toMatch(/"(opening|panoId|fakeSceneIndex|nmpzFrame|panoramaId)":/);
    } else {
      expect(view[phase]).toMatchObject({ opening, panoId });
      expect(view[phase]?.nmpzFrame?.panoramaId).toBe(locked ? panoId : undefined);
    }
  }
}

// Value: protects=only reserved seats see the SDK source, including after reconnect;
// fails_when=a late arrival can mount a live or preloaded camera; no_claim=provider billing.
for (const locked of [false, true]) {
  test(`Déjà Vu ${locked ? 'locked' : 'interactive'} projection follows the original seats`, () => {
    const loading = reconnect(prepare(locked), 400);
    expectAccess(loading, 'loading', locked);
    const active = reconnect(activate(loading), 10_100);
    expectAccess(active, 'active', locked);
  });
}

test('ordinary late arrivals still see the interactive panorama', () => {
  const loading = prepare(false, false);
  expect(projectView(loading, 'late').loading?.panoId).toBe(panoId);
  expect(projectView(activate(loading), 'late').active?.panoId).toBe(panoId);
});
