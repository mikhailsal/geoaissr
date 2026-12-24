import { expect, test } from 'bun:test';
import { reduce } from './reduce.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { createLoadingStateForRound } from './round-loading.ts';
import type { RoomState } from './types.ts';
import { projectView } from './view.ts';

// Value: protects=reserved cameras and real-only exposure evidence across ghost clock cuts;
// fails_when=a spectator sees the replay, a map repair masks a failed panorama, or a delayed
// ghost push leaves an uncut live record; no_claim=provider rendering or archive matching.
const start = 100_000;
const opening = { heading: 137, pitch: 0, horizontalFov: 180 };
const target = { ...makeTarget(), map: 'dejavu' as const, panoId: 'reserved-camera', opening };
const saved = {
  pin: { lat: 3.14159, lng: 7 },
  camera: { mode: 'moving' },
  outcome: 'confirmed',
  elapsedMs: 17_000,
} as const;

function join(state: RoomState, playerId: 'host' | 'late', now: number) {
  return reduce(
    state,
    {
      type: 'player_join',
      playerId,
      secret: playerId,
      name: playerId,
      isHost: playerId === 'host',
      profileId: `private-${playerId}`,
      color: playerId === 'host' ? 'p-1' : 'p-3',
    },
    now,
  ).state;
}

function loading(): RoomState {
  const settings = makeSettings({ rounds: 1, pushEnabled: true, pauseEveryRounds: 1 });
  const host = join(makeRoom({ settings }), 'host', 100);
  const room = createLoadingStateForRound(host, 1, 200).nextState;
  if (!room.loadingOrActive) throw new Error('Expected loading round');
  const candidate = { ...target, key: 'private-view', previousByProfile: {} };
  return join(
    {
      ...room,
      settings: { ...settings, map: 'dejavu' },
      loadingOrActive: { ...room.loadingOrActive, target },
      dejavu: { profiles: { host: 'private-host' }, remaining: [], pending: candidate },
      ghostMode: true,
      ghosts: [{ id: 'seat', name: 'Replay', color: 'p-2', isGhost: true }],
      ghostDraw: { candidate, bySeat: new Map([['seat', saved]]) },
    },
    'late',
    300,
  );
}

function begin(state: RoomState) {
  return reduce(state, { type: 'countdown_done', matchId: state.matchId, gen: state.gen }, start)
    .state;
}

function report({ matchId, gen, roundNumber }: RoomState, playerId: string) {
  return { type: 'view_rendered', matchId, gen, roundNumber, playerId, ...opening } as const;
}

test('only a live seat sees the reserved camera; a visible cut reveals no saved answer', () => {
  const room = loading();
  expect(projectView(room, 'host').loading?.opening).toEqual(opening);
  expect(projectView(room, 'late').loading?.panoId).toBeUndefined();
  const active = begin(room);
  expect(reduce(active, report(active, 'late'), start + 1).ack).toBe('forbidden');
  const cut = reduce(active, report(active, 'host'), start + 18_000);
  expect(cut.ack).toBe('ok');
  for (const viewer of ['host', 'late']) {
    const view = projectView(cut.state, viewer, start + 18_000);
    expect(view.active?.ghostPushAt).toBe(start + 17_000);
    expect(view.active?.endsAt).toBe(start + 32_000);
    expect(view.active?.panoId).toBe(viewer === 'host' ? target.panoId : undefined);
    expect(JSON.stringify(view)).not.toMatch(/private-|3\.14159|bySeat|elapsedMs|ghostDraw/);
  }
  const finished = reduce(
    cut.state,
    {
      type: 'submit_guess',
      playerId: 'host',
      roundNumber: 1,
      lat: 2,
      lng: 3,
    },
    start + 19_000,
  ).state;
  expect(finished.playedRounds[0]?.privateOpening?.attempts).toEqual([
    {
      id: 'host',
      profileId: 'private-host',
      exposedAtMs: start + 18_000,
      outcome: 'confirmed',
      elapsedMs: 19_000,
      clockShortened: true,
    },
  ]);
});

test('a map success during a ghost push does not repair failed panorama evidence', () => {
  const active = begin(loading());
  const error = { type: 'client_error', playerId: 'host', message: '' } as const;
  const failed = reduce(active, { ...error, source: 'pano', code: 'failed' }, start + 1).state;
  const repaired = reduce(failed, { ...error, source: 'map', code: 'OK' }, start + 17_000);
  expect(repaired.state.loadingOrActive?.ghostPushAt).toBe(start + 17_000);
  expect(reduce(repaired.state, report(active, 'host'), start + 17_001).ack).toBe('invalid');
  const finished = reduce(
    repaired.state,
    {
      type: 'submit_guess',
      playerId: 'host',
      roundNumber: 1,
      lat: 2,
      lng: 3,
    },
    start + 19_000,
  ).state;
  const round = finished.playedRounds[0];
  expect(round?.privateOpening).toBeUndefined();
  expect(round?.privateUnexposed?.attempts).toEqual([
    {
      id: 'host',
      profileId: 'private-host',
      outcome: 'confirmed',
      elapsedMs: 19_000,
      clockShortened: true,
    },
  ]);
});
