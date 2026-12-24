import { expect, test } from 'bun:test';
import { createWsRoomCoordinator } from '../net/ws.ts';
import type { ServerMessage } from '../../shared/protocol.ts';
import { createRoomShell } from './shell.ts';
import type { GhostAttempt } from './ghost-pool.ts';
import { computeFinalRankings } from './match-rankings.ts';
import { matchProgress } from './goals.ts';
import { advanceFromResults } from './pacing.ts';
import { reduce } from './reduce.ts';
import { makeSettings, makeTarget, startActiveBotRound } from './reduce-test-fixtures.ts';
import { buildMatchRecord, finishActiveRoundToResults } from './results.ts';
import type { RoomState } from './types.ts';
import { projectView } from './view.ts';
import { matchRecordSchema } from '../../shared/storage-schemas.ts';

const target = {
  ...makeTarget(),
  lat: 55.553,
  lng: 11.176,
  countryId: 'DNK',
  countryNameRu: 'Дания',
};
const hit = { lat: 55.803, lng: 11.839 };
const miss = { lat: -43.12345, lng: 106.54321 };
const opening = { heading: 0, pitch: 0, horizontalFov: 180 };

function active(): RoomState {
  const state = startActiveBotRound(
    makeSettings({
      pauseEveryRounds: 2,
      rounds: 4,
      pushEnabled: true,
      countryBonusEnabled: true,
      countryMultiplier: 1.2,
      countryScoreCap: 5000,
      roundGrowthEnabled: true,
      roundGrowthPercent: 10,
      roundGrowthStartRound: 2,
    }),
    target,
  );
  const human = state.players.h;
  const round = state.loadingOrActive;
  if (!human || !round) throw new Error('Expected an active human and AI');
  const camera = { mode: 'moving' } as const;
  const attempt: GhostAttempt = { pin: hit, camera, outcome: 'confirmed', elapsedMs: 24999 };
  const bySeat = new Map<string, GhostAttempt>([
    ['fast', attempt],
    ['late', { ...attempt, pin: miss, elapsedMs: 25000 }],
  ]);
  return {
    ...state,
    ghostMode: true,
    players: { h: { ...human, profileId: 'current-human' } },
    ghosts: [
      { id: 'fast', color: 'p-3', name: 'Хост', isGhost: true },
      { id: 'late', color: 'p-4', name: 'Маша', isGhost: true },
    ],
    ghostDraw: {
      candidate: { ...target, opening, key: 'secret-view', previousByProfile: {} },
      bySeat,
    },
    loadingOrActive: {
      ...round,
      roundDeadlineAt: 35000,
      endsAt: 35000,
      humanGuesses: {
        h: {
          pin: null,
          confirmed: false,
          confirmedAt: null,
          exposure: { profileId: 'current-human', exposedAtMs: 10000 },
        },
      },
    },
    damageIds: ['h', ...Object.keys(round.bots), 'fast', 'late'],
  };
}

function scored(state: RoomState) {
  return finishActiveRoundToResults(state, 35000, 'timeout').state;
}

function next(template: RoomState, previous: RoomState): RoomState {
  const roundNumber = previous.roundNumber + 1;
  if (!template.loadingOrActive) throw new Error('Missing active template');
  return {
    ...template,
    roundNumber,
    playedRounds: previous.playedRounds,
    loadingOrActive: { ...template.loadingOrActive, roundNumber },
  };
}

test('ghost pins earn current country and growth bonuses without contributing to live means', () => {
  const state = active();
  const first = scored(state);
  const second = scored(next(state, first));
  const fast = second.results?.entries.find((entry) => entry.id === 'fast');
  expect(fast).toMatchObject({
    isGhost: true,
    rank: 1,
    ...hit,
    roundScore: 5500,
    growthPoints: 500,
    totalScore: 10500,
    correctCountry: true,
    ghost: { status: 'hit', elapsedMs: 24999, camera: { mode: 'moving' } },
  });
  expect(fast?.distanceKm).toBeGreaterThan(0);
  expect(fast?.countryBonusPoints).toBeGreaterThan(0);
  expect(second.results?.humanVsAi).toMatchObject({
    visible: true,
    humansRound: 0,
    humansTotal: 0,
  });
  const view = projectView(second, 'h');
  expect(view.results?.matchStandings?.[0]).toMatchObject({
    id: 'fast',
    isGhost: true,
    totalScore: 10500,
  });
  expect(view.results?.block?.standings?.find((row) => row.id === 'fast')).toMatchObject({
    isGhost: true,
    blockRank: 1,
    previousRank: undefined,
  });
  expect(view.results?.block?.rounds[0]?.entries.find((row) => row.id === 'late')).toMatchObject({
    isGhost: true,
    lat: null,
    lng: null,
    distanceKm: null,
    roundScore: 0,
    ghost: { status: 'miss' },
  });
  expect(JSON.stringify(view)).not.toContain(String(miss.lat));
  const record = matchRecordSchema.parse(buildMatchRecord(second, 40000));
  expect(record.ghostMode).toBe(true);
  expect(record.participants.filter((row) => row.profileId)).toHaveLength(1);
  expect(record.rounds[0]?.privateOpening?.attempts.map((a) => a.id)).toEqual(['h']);
  const answer = record.rounds[0]?.answers?.find((row) => row.id === 'late');
  expect(answer?.ghost).toEqual({ status: 'miss' });
  expect(answer?.previous).toBeUndefined();
  expect(answer?.correctCountry).toBeUndefined();
  expect(JSON.stringify(record)).not.toContain(String(miss.lng));
});

test('hidden results, reconnect and the following active round suppress ghost ranks, HP and pins until final', () => {
  const state = active();
  state.settings = { ...state.settings, winCondition: 'damage', startingHealth: 50000 };
  expect(computeFinalRankings(state).filter((row) => row.item.isGhost)).toHaveLength(2);
  const first = scored(state);
  expect(matchProgress(first).damage?.find((row) => row.id === 'late')?.damage).toBeGreaterThan(0);
  const following = next(state, first);
  const loading: RoomState = { ...following, phase: 'ROUND_LOADING' };
  for (const stage of [state, first, loading, following]) {
    for (const viewer of ['h', 'reconnect']) {
      const view = projectView(stage, viewer, 18000);
      if (stage !== state) {
        expect(view.damage).toBeUndefined();
        expect(view.goalReached).toBeUndefined();
      }
      expect(view.results?.matchStandings).toBeUndefined();
      expect(view.results?.block).toBeUndefined();
      const text = JSON.stringify(view);
      for (const value of ['secret-view', '24999', String(hit.lat), String(miss.lat), '"ghost":'])
        expect(text).not.toContain(value);
    }
  }
  const preview = projectView(first, 'h');
  expect(preview.results?.entries.map((entry) => entry.rank)).toEqual([1, 2]);
  expect(preview.results?.entries.some((entry) => entry.isGhost)).toBe(false);
  const ended = reduce(first, { type: 'end_match', playerId: 'h' }, 41000).state;
  const final = projectView(ended, 'h').final;
  expect(final?.rounds[0]?.entries.find((entry) => entry.id === 'fast')).toMatchObject({
    isGhost: true,
    ...hit,
  });
  expect(final?.standings.find((entry) => entry.id === 'late')?.isGhost).toBe(true);
});

test('ghost score completes a score goal but cannot prevent a human inactivity pause', () => {
  const state = active();
  state.settings = {
    ...state.settings,
    winCondition: 'score',
    scoreTarget: 50000,
    pauseEveryRounds: 0,
  };
  const first = scored(state);
  expect(
    matchProgress({ ...first, settings: { ...first.settings, scoreTarget: 5000 } }).complete,
  ).toBe(true);
  const second = scored(next(state, first));
  const third = scored(next(state, second));
  expect(third.results?.pausedForInactivity).toBe(true);
});

test('a quota pause retains the retry reason without revealing the ghost competition', () => {
  const state = active();
  state.settings = { ...state.settings, winCondition: 'damage', startingHealth: 50000 };
  const first = scored(state);
  const exceedsMessage = 'Квоты недостаточно для следующего раунда';
  first.quotaSummary = { ...first.quotaSummary, sufficient: false, exceedsMessage };
  const paused = advanceFromResults(first, 41000).state;
  const view = projectView(paused, 'h');
  expect(view.results?.autoAdvance).toBe(false);
  expect(view.quotaWarning).toBe(exceedsMessage);
  expect(view.goalReached).toBeUndefined();
  expect(view.damage).toBeUndefined();
  expect(view.results?.matchStandings).toBeUndefined();
  expect(view.results?.entries.some((row) => row.isGhost)).toBe(false);
  const reveal = projectView(scored(next(state, paused)), 'h');
  expect(reveal.damage?.find((row) => row.id === 'late')?.damage).toBeGreaterThan(0);
});

test('a delayed fixed-round block keeps the settings notice in previews and during play', () => {
  const state = active();
  state.settingsNotice = 'Рост очков начнётся с раунда 2';
  const first = scored(state);
  for (const stage of [first, next(state, first)]) {
    const view = projectView(stage, 'h');
    expect(view.settingsNotice).toBe(state.settingsNotice);
    expect(view.results?.matchStandings).toBeUndefined();
  }
});

/** Exercise the same shell projection and JSON serialization used by a real broadcast. */
function snapshot(state: RoomState, playerId: string) {
  const shell = createRoomShell(state, {
    now: () => 18000,
    saveSettings: () => {},
    confirmQuotaReset: () => Promise.resolve(state.quotaSummary),
    prepareRound: () => Promise.resolve(target),
    startBotProcesses: () => {},
    stopBotProcess: () => {},
    stopAllBots: () => {},
    releaseBotObserve: () => {},
    clearRoundImages: () => {},
    clearThumbs: () => {},
    logRoundEnd: () => {},
    appendMatchRecord: () => Promise.resolve(),
  });
  try {
    const coordinator = createWsRoomCoordinator({ shell } as Parameters<
      typeof createWsRoomCoordinator
    >[0]);
    let wire = '';
    const socket = {
      data: { authenticated: true, playerId },
      send(raw: string) {
        wire = raw;
      },
    } as unknown as Parameters<typeof coordinator.openSocket>[0];
    coordinator.openSocket(socket);
    if (socket.data.authTimer) clearTimeout(socket.data.authTimer);
    coordinator.broadcastState();
    const message = JSON.parse(wire) as ServerMessage;
    if (message.type !== 'state') throw new Error('Missing state broadcast');
    expect(wire).not.toMatch(
      /current-human|private-watcher|secret-view|ghostViewerProfiles|bySeat|previousByProfile/,
    );
    return message.view;
  } finally {
    shell.dispose();
  }
}

function withSpectator() {
  const state = active();
  state.settings = {
    ...state.settings,
    map: 'dejavu',
    winCondition: 'damage',
    startingHealth: 50000,
  };
  state.dejavu = { profiles: { h: 'current-human' }, remaining: [] };
  return reduce(
    state,
    {
      type: 'player_join',
      playerId: 'watcher',
      name: 'Watcher',
      isHost: false,
      profileId: 'private-watcher',
      secret: 'watcher',
      color: 'p-5',
    },
    11000,
  ).state;
}

function expectPrivate(state: RoomState, viewer = 'watcher') {
  const view = snapshot(state, viewer);
  expect(JSON.stringify(view)).not.toMatch(
    /Маша|"fast"|"late"|55\.803|11\.839|24999|"ghost|"isGhost|"damage"\s*:|"opening"|"panoId"/,
  );
  expect(view.goalReached).toBeUndefined();
  expect(view.results?.matchStandings).toBeUndefined();
  expect(view.results?.block).toBeUndefined();
  if (view.phase === 'FINAL') {
    expect(view.final?.rounds).toEqual([]);
    expect(view.final?.standings).toEqual([]);
  }
}

// Value: protects=all public projections, even after HP changes; fails_when=a hidden row
// survives in another list; seam=serialized WS state; no_claim=authentication or browser rendering.
test('late spectators never receive the frozen ghost roster, answers, block or HP', () => {
  const state = withSpectator();
  const first = scored(state);
  const following = next(state, first);
  const block = scored(following);
  expectPrivate({ ...state, phase: 'ROUND_LOADING' });
  for (const stage of [state, first, following, block]) expectPrivate(stage);
  expect(snapshot(state, 'h').ghosts?.map((seat) => seat.id)).toEqual(['fast', 'late']);
  const away = reduce(block, { type: 'player_disconnect', playerId: 'h' }, 36000).state;
  const restored = reduce(
    away,
    {
      type: 'player_reclaim_nick',
      oldPlayerId: 'h',
      playerId: 'restored',
      newSecret: 'fresh',
      profileId: 'current-human',
    },
    37000,
  ).state;
  expectPrivate(restored);
  const live = snapshot(restored, 'restored');
  expect(live.results?.block?.rounds[0]?.entries.find((e) => e.id === 'fast')).toMatchObject(hit);
  expect(live.damage?.some((seat) => seat.id === 'fast')).toBe(true);
  expect(live.results?.matchStandings?.some((seat) => seat.id === 'fast')).toBe(true);
});

// Value: protects=frozen profile access after lobby reset; fails_when=current spectator status
// replaces the launch roster; seam=seat recovery and retained final; no_claim=archive access.
test('only launch profiles keep the final and winner on reconnect and retained seat recovery', () => {
  const state = withSpectator();
  state.settings = { ...state.settings, winCondition: 'score', scoreTarget: 5000 };
  const results = scored(state);
  const final = reduce(results, { type: 'end_match', playerId: 'h' }, 41000).state;
  expect(final.phase).toBe('FINAL');
  expectPrivate(final);
  const winner = snapshot(final, 'h').final;
  expect(winner?.completed).toBe(true);
  expect(winner?.standings[0]).toMatchObject({ id: 'fast', isGhost: true, rank: 1 });
  const lobby = reduce(
    final,
    { type: 'play_again', playerId: 'watcher', gen: final.gen },
    42000,
  ).state;
  expect(lobby.phase).toBe('LOBBY');
  expect(snapshot(lobby, 'watcher').ghosts).toBeUndefined();
  const recovered = reduce(
    lobby,
    {
      type: 'player_reclaim_nick',
      oldPlayerId: 'h',
      playerId: 'new',
      newSecret: 'fresh',
      profileId: 'current-human',
    },
    43000,
  ).state;
  const retained = snapshot(recovered, 'new');
  expect(retained.phase).toBe('FINAL');
  expect(retained.final?.rounds[0]?.entries.find((e) => e.id === 'fast')).toMatchObject(hit);
  const otherLobby = reduce(
    final,
    { type: 'play_again', playerId: 'h', gen: final.gen },
    42000,
  ).state;
  expect(otherLobby.players.watcher?.isSpectator).toBe(false);
  expect(snapshot(otherLobby, 'watcher').phase).toBe('FINAL');
  expectPrivate(otherLobby);
});
