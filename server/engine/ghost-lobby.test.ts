import { expect, test } from 'bun:test';
import { clientMessageSchema } from '../../shared/protocol.ts';
import {
  createDefaultSettings,
  MATCH_RECORD_VERSION,
  type MatchRecord,
} from '../../shared/storage-schemas.ts';
import { dispatchEngineClientMessage } from '../net/ws-actions.ts';
import { roomHumanCapacity, startDisplacesJoin } from '../rooms/activity.ts';
import { quotaOptions } from '../rooms/runtime-quota.ts';
import { makeQuotaSummary } from './quota-test-fixture.ts';
import { reduce } from './reduce.ts';
import { playingColors, remainingBotSeats } from './seats.ts';
import type { RoomShell } from './shell.ts';
import { createInitialRoomState, type EngineEvent, type RoomState } from './types.ts';
import { projectView } from './view.ts';

const now = 1000000;
const launch = { type: 'start_match', playerId: 'A', legacyLobby: true } as const;
function game(names: string[]): MatchRecord {
  const participants = names.map((name) => ({
    name,
    profileId: `private-${name}`,
    id: `old-${name}`,
    color: 'p-1' as const,
    isAi: false,
    totalScore: 0,
    rank: 1,
    answeredRounds: 1,
    totalDistanceKm: 0,
  }));
  return {
    version: MATCH_RECORD_VERSION,
    matchId: 'history',
    map: 'standard',
    region: 'world',
    startedAt: new Date(0).toISOString(),
    endedAt: new Date(91000).toISOString(),
    plannedRounds: 1,
    playedRounds: 1,
    moveEnabled: true,
    participants,
    humanVsAi: { visible: false, humansTotal: 0, aiTotal: 0 },
    rounds: [
      {
        roundNumber: 1,
        countryId: 'RUS',
        countryNameRu: 'Россия',
        targetLat: 55.75,
        targetLng: 37.62,
        humanWaitMs: null,
        bots: [],
        privateOpening: {
          panoId: 'secret-pano',
          heading: 0,
          pitch: 0,
          horizontalFov: 90,
          camera: { mode: 'moving' },
          roundDurationSec: 90,
          attempts: participants.map(({ id, profileId }) => ({
            id,
            profileId,
            exposedAtMs: 10,
            clockShortened: false,
            outcome: 'confirmed' as const,
            elapsedMs: 17000,
          })),
        },
        answers: participants.map(({ id }) => ({
          id,
          lat: 3.14259,
          lng: 4,
          distanceKm: 1842,
          roundScore: 345,
        })),
      },
    ],
  };
}
const records = [game(['A', 'B', 'Offline'])];
function act(state: RoomState, event: EngineEvent, archive = records) {
  return reduce(state, event, now, undefined, archive);
}
function join(state: RoomState, name: string, archive = records) {
  return act(
    state,
    {
      type: 'player_join',
      playerId: name,
      isHost: name === 'A',
      name,
      profileId: `private-${name}`,
      color: 'p-1',
      secret: 'secret',
    },
    archive,
  );
}
function lobby(archive = records) {
  const settings = {
    ...createDefaultSettings(),
    rounds: 1,
    roundDurationSec: 90,
    moveEnabled: true,
    cameraModes: ['moving' as const],
    bots: [],
  };
  const initial = createInitialRoomState({
    matchId: 'current',
    settings,
    fakeMode: true,
    quotaSummary: makeQuotaSummary(),
    availableHarnesses: [],
    tunnel: { mode: 'local', status: 'local', inviteUrl: null, changedSinceStart: false },
  });
  return act(
    join(initial, 'A', archive).state,
    { type: 'update_lobby', playerId: 'A', patch: { map: 'dejavu', ghostMode: true } },
    archive,
  ).state;
}
function add(state: RoomState, name: string, playerId = 'A', archive = records) {
  const option = projectView(state, playerId).ghostChoices?.find((c) => c.name === name);
  if (!option) throw new Error('Missing choice');
  const out = act(state, { type: 'add_ghost', playerId, token: option.token }, archive);
  expect(out.ack).toBe('ok');
  return out.state;
}

test('authenticated socket actor, not payload playerId, owns self consent and removal', () => {
  let state = join(lobby(), 'B').state;
  const socket: RoomShell = {
    getState: () => state,
    getView: (id) => projectView(state, id),
    getVersion: () => 1,
    getMatchRecords: () => records,
    saveBotAppearance: () => Promise.resolve('ok' as const),
    flushMatchWrites: () => Promise.resolve(),
    dispose: () => undefined,
    dispatch: (event) => {
      const out = act(state, event);
      state = out.state;
      return out.ack;
    },
  };
  const choices = socket.getView('B').ghostChoices;
  expect(choices?.map((c) => c.name)).toEqual(['B']);
  expect(socket.getView('A').ghostChoices?.map((c) => c.name)).not.toContain('B');
  const forged = clientMessageSchema.parse({
    type: 'add_ghost',
    seq: 1,
    playerId: 'B',
    token: choices?.[0]?.token,
  });
  expect(dispatchEngineClientMessage(socket, 'A', forged)).toBe('forbidden');
  expect(dispatchEngineClientMessage(socket, 'B', forged)).toBe('ok');
  expect(dispatchEngineClientMessage(socket, 'B', forged)).toBe('forbidden');
  const ghostId = socket.getView('B').removableGhostIds?.[0];
  expect(ghostId).toBeTruthy();
  const remove = clientMessageSchema.parse({ type: 'remove_ghost', seq: 2, ghostId });
  expect(dispatchEngineClientMessage(socket, 'A', remove)).toBe('forbidden');
  expect(dispatchEngineClientMessage(socket, 'B', remove)).toBe('ok');
});

test('joining invalidates host selection of an offline opponent and all old tokens', () => {
  const state = add(lobby(), 'Offline');
  const token = projectView(state, 'A').ghostChoices?.[0]?.token ?? '';
  const next = join({ ...state, lobbyReadyIds: ['A'] }, 'Offline').state;
  expect(next.ghosts).toEqual([]);
  expect(next.lobbyReadyIds).toBeUndefined();
  expect(act(next, { type: 'add_ghost', playerId: 'A', token }).ack).toBe('forbidden');
  expect(act(next, launch).ack).toBe('invalid');
  const selected = add(next, 'Offline', 'Offline');
  expect(selected.ghosts?.[0]?.id).not.toBe(state.ghosts?.[0]?.id);
  expect(projectView(selected, 'unknown').ghosts).toBeUndefined();
});

test('frozen draw is private, stable on reconnect and does not consume human or bot quota', () => {
  const state = add(lobby(), 'Offline');
  expect(state.settings).not.toHaveProperty('ghostMode');
  const seat = state.ghosts?.[0];
  if (!seat) throw new Error('Missing seat');
  expect(playingColors(state).used).toContain(seat.color);
  expect(act(state, launch, []).ack).toBe('invalid');
  const live = act(state, launch).state;
  expect(live.phase).toBe('ROUND_LOADING');
  expect(live.ghostDraw?.bySeat.get(seat.id)?.elapsedMs).toBe(17000);
  expect(live.ghostBindings).toBeUndefined();
  expect(live.ghostLobby).toBeUndefined();
  expect(Object.keys(live.loadingOrActive?.humanGuesses ?? {})).toEqual(['A']);
  expect(quotaOptions(live)).toMatchObject({ humanCount: 1, botMoveLimits: [], tileViewer: false });
  const reconnected = act(live, {
    type: 'player_reconnect',
    playerId: 'A',
    isHost: true,
    profileId: 'private-A',
  }).state;
  const spectator = join(reconnected, 'Watcher').state;
  expect(spectator.players.Watcher?.isSpectator).toBe(true);
  for (const id of ['A', 'Watcher']) {
    const view = projectView(spectator, id);
    expect(view.ghosts).toEqual([seat]);
    expect(JSON.stringify(view)).not.toMatch(
      /private-|secret-pano|3\.14259|"elapsedMs":17000|ghostChoices|bySeat/,
    );
  }
});

test('ghost seats block overbooking, including a join pending account lookup', () => {
  const names = Array.from({ length: 12 }, (_, i) => `Seat${i}`);
  const archive = [game(['A', ...names])];
  let state = lobby(archive);
  for (const name of names.slice(0, 10)) state = add(state, name, 'A', archive);
  expect(startDisplacesJoin(state, 1, undefined, true)).toBe(true);
  state = add(state, 'Seat10', 'A', archive);
  expect(remainingBotSeats(state)).toBe(0);
  expect(roomHumanCapacity(state)).toBe(1);
  expect(join(state, 'B', archive).ack).toBe('invalid');
  const token = projectView(state, 'A').ghostChoices?.[0]?.token ?? '';
  expect(act(state, { type: 'add_ghost', playerId: 'A', token }, archive).ack).toBe('invalid');
});

// Value: protects=shared aliases after roster changes; fails_when=a private nickname reaches a newcomer;
// why_new=selected ghosts outlive option tokens; seam=lobby and start; no_claim=archive serialization
test('a joining guest sees only the selected offline alias shared with the full roster', () => {
  const shared = game(['A', 'B', 'Offline']);
  const recent = game(['A', 'Offline']);
  recent.matchId = 'recent';
  recent.endedAt = new Date(92000).toISOString();
  const source = recent.participants.find((p) => p.profileId === 'private-Offline');
  if (!source) throw new Error('Missing source');
  source.name = 'Solo alias';
  const archive = [shared, recent];
  const selected = add(lobby(archive), 'Solo alias', 'A', archive);
  const seat = selected.ghosts?.[0];
  if (!seat) throw new Error('Missing seat');
  expect(seat.name).toBe('Solo alias');
  const next = join(selected, 'B', archive).state;
  const expected = [{ ...seat, name: 'Offline' }];
  expect(projectView(next, 'B').ghosts).toEqual(expected);
  expect(JSON.stringify(projectView(next, 'B'))).not.toContain('Solo alias');
  const stale = act({ ...next, ghosts: [seat] }, launch, archive);
  expect(stale.ack).toBe('invalid');
  expect(projectView(stale.state, 'B').ghosts).toEqual(expected);
  const started = act(next, launch, archive);
  expect(started.ack).toBe('ok');
  expect(started.state.ghosts).toEqual(expected);
});

// Value: protects=self consent through renames; fails_when=the previous nickname persists on a ghost;
// why_new=own ghost uses the live alias; seam=profile reducer; no_claim=account persistence
test('a renamed guest keeps their own ghost under their current nickname', () => {
  const selected = add(join(lobby(), 'B').state, 'B', 'B');
  const seat = selected.ghosts?.[0];
  if (!seat) throw new Error('Missing seat');
  const renamed = act(selected, {
    type: 'update_profile',
    playerId: 'B',
    profileId: 'private-B',
    nick: 'New alias',
    color: 'p-2',
  });
  expect(renamed.ack).toBe('ok');
  const expected = [{ ...seat, name: 'New alias' }];
  expect(projectView(renamed.state, 'A').ghosts).toEqual(expected);
  expect(projectView(renamed.state, 'B').removableGhostIds).toEqual([seat.id]);
  const started = act(renamed.state, launch);
  expect(started.ack).toBe('ok');
  expect(started.state.ghosts).toEqual(expected);
});
