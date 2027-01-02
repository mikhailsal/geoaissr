import { expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { ProfileStore } from '../storage/profiles.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { createAuthRateLimiter } from '../net/rate-limit.ts';
import { createWsRoomCoordinator } from '../net/ws.ts';
import { clientMessageSchema, type ServerMessage } from '../../shared/protocol.ts';
import {
  createDefaultSettings,
  MATCH_RECORD_VERSION,
  type MatchRecord,
} from '../../shared/storage-schemas.ts';
import { dispatchEngineClientMessage } from '../net/ws-actions.ts';
import { roomHumanCapacity, startDisplacesJoin } from '../rooms/activity.ts';
import { quotaOptions } from '../rooms/runtime-quota.ts';
import { refreshDejavuCount } from './dejavu-match.ts';
import { matchProgress } from './goals.ts';
import { makeTarget } from './reduce-test-fixtures.ts';
import { computeStartBlockedReasons } from './start-match.ts';
import { makeQuotaSummary } from './quota-test-fixture.ts';
import { reduce } from './reduce.ts';
import { playingColors, remainingBotSeats } from './seats.ts';
import { createRoomShell, type RoomShell } from './shell.ts';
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
        countryName: 'Russia',
        targetLat: 55.75,
        targetLng: 37.62,
        humanWaitMs: null,
        bots: [],
        fakeSceneIndex: 0,
        privateOpening: {
          panoId: 'fake-secret-pano',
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

function beginGhostRound(state: RoomState) {
  const { matchId, gen, roundNumber, ghostDraw } = state;
  if (!ghostDraw) throw new Error('Missing ghost draw');
  const target = { ...makeTarget(), panoId: ghostDraw.candidate.panoId };
  const prepared = act(state, { type: 'round_prepared', matchId, gen, roundNumber, target });
  return act(prepared.state, { type: 'countdown_done', matchId, gen }).state;
}

// Value: protects=HP forfeiture between ghost rounds; fails_when=empty ordinary pool hides the next draw;
// why_new=ghost plans reserve their own views; seam=leave and rejoin; no_claim=transport
test('leaving ghost results forfeits health and prevents a push after rejoining', () => {
  const second = game(['A', 'B', 'Offline']);
  second.matchId = 'second';
  const opening = second.rounds[0]?.privateOpening;
  if (!opening) throw new Error('Missing opening fixture');
  opening.panoId = 'fake-second';
  const archive = [...records, second];
  const joined = join(lobby(archive), 'B', archive).state;
  const configured = act(
    joined,
    {
      type: 'update_lobby',
      playerId: 'A',
      patch: { winCondition: 'damage', startingHealth: 50000, pushEnabled: true, pushSeconds: 15 },
    },
    archive,
  );
  const selected = add(configured.state, 'Offline', 'A', archive);
  const first = beginGhostRound(act(selected, launch, archive).state);
  const guess = { type: 'submit_guess', lat: 1, lng: 2, roundNumber: 1 } as const;
  const host = act(first, { ...guess, playerId: 'A' });
  const results = act(host.state, { ...guess, playerId: 'B' }).state;
  expect(results.phase).toBe('ROUND_RESULTS');
  expect(matchProgress(results).damage?.find((row) => row.id === 'B')?.health).toBeGreaterThan(0);
  const left = act(results, { type: 'player_disconnect', playerId: 'B', explicitLeave: true });
  const returned = act(left.state, {
    type: 'player_reconnect',
    playerId: 'B',
    profileId: 'private-B',
    isHost: false,
  });
  expect(matchProgress(returned.state).damage?.find((row) => row.id === 'B')?.health).toBe(0);
  const next = act(returned.state, {
    type: 'next_round',
    playerId: 'A',
    roundNumber: 1,
    force: true,
  });
  const active = beginGhostRound(next.state);
  const guest = act(active, { ...guess, roundNumber: 2, playerId: 'B' });
  expect(guest.ack).toBe('ok');
  expect(guest.state.loadingOrActive?.endsAt).toBe(now + 90000);
});

// Value: protects=pending archive guard; fails_when=ghost eligibility masks a pending write;
// why_new=separate ghost start branch; seam=lobby reasons; no_claim=disk timing
test('ghost starts wait for the archive even with an eligible selection', () => {
  const state = add(lobby(), 'Offline');
  expect(computeStartBlockedReasons(state)).toEqual([]);
  expect(computeStartBlockedReasons(state, true)).toEqual([
    'Saving match results. Wait for Déjà Vu to update.',
  ]);
});

// Value: protects=locked replay quota; fails_when=launch uses a stale cost hint;
// why_new=ghost intersection differs from ordinary views; seam=start reducer; no_claim=billing
test('ghost launch recalculates quota when a replacement view changes cost but not count', () => {
  const locked = game(['A', 'B', 'Offline']);
  const opening = locked.rounds[0]?.privateOpening;
  if (!opening) throw new Error('Missing opening fixture');
  opening.horizontalFov = 75;
  const archive = [locked];
  const selected = add(lobby(archive), 'Offline', 'A', archive);
  const estimated = refreshDejavuCount(selected, archive, now);
  expect(estimated.dejavuLockedOnly).toBe(true);
  expect(estimated.dejavuCount).toBe(1);
  const out = reduce(
    estimated,
    launch,
    now,
    (state) => ({
      ...makeQuotaSummary(),
      sufficient: !!state.dejavuLockedOnly,
    }),
    records,
  );
  expect(out.ack).toBe('invalid');
  expect(out.state.dejavuLockedOnly).toBe(false);
  expect(out.state.dejavuCount).toBe(1);
});

function lobbyShell(initial: RoomState): RoomShell {
  let state = initial;
  return {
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
}

test('authenticated socket actor, not payload playerId, owns self consent and removal', () => {
  const socket = lobbyShell(join(lobby(), 'B').state);
  const choices = socket.getView('B').ghostChoices;
  expect(choices?.map((c) => c.name)).toEqual(['B']);
  expect(socket.getView('A').ghostChoices?.map((c) => c.name)).not.toContain('B');
  const [choice] = choices ?? [];
  const forged = clientMessageSchema.parse({
    type: 'add_ghost',
    seq: 1,
    playerId: 'B',
    token: choice?.token,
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

function botLobby(enabled: number) {
  let state = add(join(lobby(), 'B').state, 'Offline');
  state.availableHarnesses = [
    { id: 'claude', available: true, readsOwnerFiles: false, models: ['haiku'] },
  ];
  for (let i = 0; i < enabled; i++) state = act(state, { type: 'add_bot', playerId: 'A' }).state;
  expect(state.settings.bots.filter((bot) => bot.enabled)).toHaveLength(enabled);
  expect(state.ghosts).toHaveLength(1);
  return lobbyShell(state);
}

// Use real message parsing, admission and dispatch with an already authenticated host.
function hostCommands(shell: RoomShell, accountMembers = new Map<string, number>()) {
  const prefix = joinPath(tmpdir(), `ghost-lobby-${crypto.randomUUID()}`);
  const coordinator = createWsRoomCoordinator({
    shell,
    accountMembers,
    hostToken: 'host',
    guestToken: 'guest',
    browserMapsKey: null,
    fakeMode: true,
    rateLimiter: createAuthRateLimiter('local'),
    profiles: new ProfileStore(`${prefix}-profiles.json`),
    quotaManager: createQuotaManager(`${prefix}-quota.json`),
  });
  let seq = 0;
  const replies: ServerMessage[] = [];
  const ws = {
    data: { authenticated: true, playerId: 'A', lastSeqByPlayer: new Map() },
    send(raw: string) {
      replies.push(JSON.parse(raw) as ServerMessage);
    },
  } as unknown as Parameters<typeof coordinator.openSocket>[0];
  coordinator.openSocket(ws);
  if (ws.data.authTimer) clearTimeout(ws.data.authTimer);
  return (command: object) => {
    coordinator.handleRawMessage(ws, JSON.stringify({ ...command, seq: ++seq }));
    const reply = replies.shift();
    if (reply?.type !== 'ack' || reply.seq !== seq) throw new Error('Missing command ack');
    return reply.result;
  };
}

// Value: protects=independent preset and playing caps; fails_when=a disabled bot needs a seat;
// why_new=ghost reservation; seam=socket admission; no_claim=transport authentication
test('full ghost lobby can add and copy disabled bots up to the saved preset limit', () => {
  const shell = botLobby(9);
  const send = hostCommands(shell);
  const addBot = { type: 'add_bot' };
  const copy = { type: 'copy_bot', botId: shell.getState().settings.bots[0]?.id };
  expect(remainingBotSeats(shell.getState())).toBe(0);
  expect(send(addBot)).toBe('ok');
  expect(send(copy)).toBe('ok');
  expect(send(addBot)).toBe('ok');
  expect(
    shell
      .getState()
      .settings.bots.slice(9)
      .map((bot) => bot.enabled),
  ).toEqual([false, false, false]);
  expect(send(copy)).toBe('invalid');
  expect(send(addBot)).toBe('invalid');
  expect(shell.getState().settings.bots).toHaveLength(12);
  expect(remainingBotSeats(shell.getState())).toBe(0);
});

// Value: protects=admitted guest; fails_when=auto-enable or manual enable takes the last seat;
// why_new=disabled copies bypass admission; seam=account reservation; no_claim=network timing
test('pending account join blocks active bots but not disabled presets in ghost mode', () => {
  const shell = botLobby(8);
  const members = new Map([['incoming', Number.POSITIVE_INFINITY]]);
  const send = hostCommands(shell, members);
  expect(send({ type: 'add_bot' })).toBe('invalid');
  expect(send({ type: 'copy_bot', botId: shell.getState().settings.bots[0]?.id })).toBe('ok');
  const enable = {
    type: 'update_bot',
    botId: shell.getState().settings.bots[8]?.id,
    patch: { enabled: true },
  };
  expect(send(enable)).toBe('invalid');
  expect(remainingBotSeats(shell.getState())).toBe(1);
  members.clear();
  expect(send(enable)).toBe('ok');
  expect(remainingBotSeats(shell.getState())).toBe(0);
});

// Value: protects=disabled add during enrollment; fails_when=only free seats determine activation;
// why_new=socket shares harness defaults; seam=account reservation; no_claim=provider availability
test('a pending guest keeps the last seat when no harness can auto-enable a new bot', () => {
  const shell = botLobby(8);
  shell.getState().availableHarnesses = [];
  const send = hostCommands(shell, new Map([['incoming', Number.POSITIVE_INFINITY]]));
  expect(send({ type: 'add_bot' })).toBe('ok');
  expect(shell.getState().settings.bots[8]?.enabled).toBe(false);
  expect(remainingBotSeats(shell.getState())).toBe(1);
});

// Value: protects=ghost selection during account bot resets; fails_when=the staged reset
// reconciles against empty history; seam=room shell commit; no_claim=disk persistence
test('resetting bot wins in an account room preserves the selected ghost and binding', () => {
  const initial = botLobby(1).getState();
  const bot = initial.settings.bots[0];
  if (!bot) throw new Error('Missing bot fixture');
  const committed: RoomState['settings']['bots'][] = [];
  const shell = createRoomShell(initial, {
    now: () => now,
    matchRecords: records,
    commitBots: (_event, bots) => {
      committed.push(bots);
    },
    saveSettings: () => undefined,
    confirmQuotaReset: () => Promise.resolve(initial.quotaSummary),
    prepareRound: () => Promise.reject(new Error('unused')),
    startBotProcesses: () => {},
    releaseBotObserve: () => {},
    stopBotProcess: () => {},
    stopAllBots: () => {},
    clearRoundImages: () => {},
    clearThumbs: () => {},
    appendMatchRecord: () => Promise.resolve(),
    logRoundEnd: () => {},
  });
  try {
    const { ghosts, ghostBindings } = shell.getState();
    expect(ghosts).toHaveLength(1);
    expect(ghostBindings).toHaveLength(1);
    expect(shell.dispatch({ type: 'reset_bot_wins', playerId: 'A', botId: bot.id })).toBe('ok');
    const after = shell.getState();
    expect(after.ghosts).toEqual(ghosts);
    expect(after.ghostBindings).toEqual(ghostBindings);
    expect(after.settings.bots[0]?.winResetAt).toBe(new Date(now).toISOString());
    expect(committed).toEqual([after.settings.bots]);
  } finally {
    shell.dispose();
  }
});
