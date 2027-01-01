import { expect, test } from 'bun:test';
import { engine } from '../../shared/i18n/engine.ts';
import { russianServiceMessage } from '../../shared/i18n/service.ts';
import { clientMessageSchema, type LobbySettingsPatch } from '../../shared/protocol.ts';
import type { MatchRecord, SettingsFile } from '../../shared/storage-schemas.ts';
import { GeoError } from '../errors.ts';
import { quotaOptions } from '../rooms/runtime-quota.ts';
import { calculateWorstCaseMatchCost } from '../storage/quota.ts';
import { reduce } from './reduce.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { buildMatchRecord } from './results.ts';
import { createRoomShell, type RoomShell } from './shell.ts';
import { RevisitUnavailable, type EngineEvent, type PrepareRoundRequest } from './types.ts';

const start = { type: 'start_match', playerId: 'h' } as const;
const now = 100_000_000;
const geometry = { heading: 0, pitch: 0, horizontalFov: 180 };
function seat(playerId: string, profileId?: string): EngineEvent {
  return {
    type: 'player_join',
    playerId,
    profileId,
    secret: playerId,
    name: playerId,
    isHost: playerId === 'h',
    color: playerId === 'h' ? 'p-1' : 'p-2',
  };
}

/** Use a real scored archive older than the six-hour wins window. */
function prior(panoId: string, profile = 'host'): MatchRecord {
  const room = makeRoom({
    matchId: `past-${profile}-${panoId}`,
    settings: makeSettings({ rounds: 1 }),
  });
  let state = reduce(room, seat('h', profile), 100).state;
  state = reduce(state, start, 200).state;
  const identity = { matchId: state.matchId, gen: state.gen, roundNumber: 1 };
  state = reduce(
    state,
    { type: 'round_prepared', ...identity, target: { ...makeTarget(), panoId } },
    300,
  ).state;
  state = reduce(state, { type: 'pano_loaded', playerId: 'h', roundNumber: 1 }, 400).state;
  state = reduce(state, { type: 'countdown_done', ...identity }, 10_000).state;
  state = reduce(
    state,
    { type: 'view_rendered', ...identity, ...geometry, playerId: 'h' },
    11_000,
  ).state;
  state = reduce(
    state,
    { type: 'submit_guess', playerId: 'h', roundNumber: 1, lat: 1, lng: 2 },
    12_000,
  ).state;
  return buildMatchRecord(state, 13_000);
}

function fixture(
  records: MatchRecord[],
  settings: Partial<SettingsFile> = {},
  failures: Error[] = [],
  fakeMode = false,
  clock: () => number = () => now,
) {
  const requests: PrepareRoundRequest[] = [];
  const saved: MatchRecord[] = [];
  const room = makeRoom({
    fakeMode,
    settings: makeSettings({ map: 'dejavu', rounds: 1, ...settings }),
  });
  const shell = createRoomShell(room, {
    now: clock,
    matchRecords: records,
    prepareRound(request) {
      requests.push(request);
      const failure = failures.shift();
      if (failure) return Promise.reject(failure);
      const target = { ...makeTarget(), map: request.map, ...request.revisit };
      if (request.nmpzSize && request.revisit) {
        target.nmpzFrame = {
          ...request.nmpzSize,
          url: '',
          heading: request.revisit.opening.heading,
          jpeg: Buffer.alloc(0),
        };
      }
      return Promise.resolve(target);
    },
    saveSettings: () => {},
    confirmQuotaReset: () => Promise.resolve(room.quotaSummary),
    startBotProcesses: () => {},
    stopBotProcess: () => {},
    stopAllBots: () => {},
    releaseBotObserve: () => {},
    clearRoundImages: () => {},
    clearThumbs: () => {},
    logRoundEnd: () => {},
    appendMatchRecord(record) {
      saved.push(record);
      return Promise.resolve();
    },
  });
  shell.dispatch(seat('h', 'host'));
  return { shell, saved, requests };
}

function settle() {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

function play(shell: RoomShell, playerId = 'h') {
  const { roundNumber, matchId, gen } = shell.getState();
  shell.dispatch({ type: 'pano_loaded', playerId, roundNumber });
  shell.dispatch({ type: 'countdown_done', matchId, gen });
  expect(shell.getView(playerId).active?.opening).toEqual(geometry);
  expect(
    shell.dispatch({ type: 'submit_guess', playerId, roundNumber, lat: 55.75, lng: 37.61 }),
  ).toBe('ok');
  expect(shell.getState().phase).toBe('ROUND_RESULTS');
}

// Value: protects=full archive count and server revalidation; fails_when=peer saves, roster or region changes leave a stale pool;
// why_new=availability depends on human histories; seam=shell with real scored records; no_claim=filesystem durability
test('lobby updates after durable peer writes and changes to the intersection; start distrusts the count', () => {
  const record = prior('first');
  const { shell, requests } = fixture([record], { rounds: 3 });
  const view = () => shell.getView('h');
  try {
    expect(view().dejavuCount).toBe(1);
    shell.dispatch({ type: 'match_write_result', ok: true, record: prior('second') });
    expect(view().dejavuCount).toBe(2);
    expect(view().startBlockedReasons.join(' ')).toMatch(/2\D+3/);
    expect(shell.dispatch(start)).toBe('invalid');
    shell.dispatch({ type: 'update_lobby', playerId: 'h', patch: { region: 'country:FRA' } });
    expect(view().dejavuCount).toBe(0);
    shell.dispatch({ type: 'update_lobby', playerId: 'h', patch: { region: 'world', rounds: 2 } });
    shell.dispatch(seat('g', 'guest'));
    expect(view().dejavuCount).toBe(0);
    shell.dispatch({ type: 'match_write_result', ok: true, record: prior('second', 'guest') });
    expect(view().dejavuCount).toBe(1);
    shell.dispatch({ type: 'player_disconnect', playerId: 'g', explicitLeave: true });
    expect(view().dejavuCount).toBe(2);
    for (const profile of [undefined, 'host']) {
      shell.dispatch(seat('g', profile));
      expect(view().dejavuCount).toBe(0);
      shell.dispatch({ type: 'player_disconnect', playerId: 'g', explicitLeave: true });
    }
    record.rounds.splice(0);
    expect(view().dejavuCount).toBe(2);
    expect(shell.dispatch(start)).toBe('invalid');
    expect(view().dejavuCount).toBe(1);
    expect(requests).toHaveLength(0);
  } finally {
    shell.dispose();
  }
});

// Value: protects=a locked or brief view is never one a player has not seen; fails_when=a camera change keeps the other pool or start ignores the rule;
// why_new=the pool depends on camera settings; seam=shell with real scored records; no_claim=rendering
test('different headings count only while every selected mode lets players turn', () => {
  const guest = prior('shared', 'guest');
  const view = guest.rounds[0]?.privateOpening;
  if (!view) throw new Error('missing opening');
  view.heading = 180;
  const { shell } = fixture([prior('shared'), guest]);
  const count = (patch: Partial<SettingsFile>) => {
    shell.dispatch({ type: 'update_lobby', playerId: 'h', patch });
    return shell.getView('h').dejavuCount;
  };
  try {
    shell.dispatch(seat('g', 'guest'));
    expect(count({ cameraModes: ['moving', 'stationary'] })).toBe(1);
    expect(count({ cameraModes: ['moving', 'nmpz'] })).toBe(0);
    expect(count({ cameraModes: ['stationary'] })).toBe(1);
    expect(count({ cameraModes: ['blink'] })).toBe(0);
    expect(shell.dispatch(start)).toBe('invalid');
  } finally {
    shell.dispose();
  }
});

// Value: protects=typed misses, generation fence and pending retry; fails_when=a transient retry substitutes a scene or a miss consumes a round;
// why_new=exact lookups can vanish; seam=preparation dependency; no_claim=provider availability
test('a retry keeps its target, a missing panorama redraws the same round, old events do nothing', async () => {
  const { shell, requests } = fixture(
    [prior('a'), prior('b')],
    { cameraModes: ['moving', 'stationary'] },
    [new Error('temporary'), new RevisitUnavailable()],
  );
  try {
    expect(shell.dispatch(start)).toBe('ok');
    const { matchId, gen, cameraSchedule } = shell.getState();
    await settle();
    expect(shell.getView('h').loading?.prepError).toBe('temporary');
    expect(shell.dispatch({ type: 'retry_round', playerId: 'h', gen })).toBe('ok');
    await settle();
    expect(requests).toHaveLength(3);
    expect(requests[0]?.revisit).toEqual(requests[1]?.revisit);
    expect(requests[0]?.revisit?.panoId).not.toBe(requests[2]?.revisit?.panoId);
    expect(requests.map((r) => r.roundNumber)).toEqual([1, 1, 1]);
    expect(requests.map((r) => r.gen)).toEqual([gen, gen + 1, gen + 2]);
    expect(requests.every((r) => !r.excludeCountryIds.length)).toBe(true);
    expect(JSON.stringify(requests)).not.toContain('previous');
    expect(shell.getState().cameraSchedule).toEqual(cameraSchedule);
    shell.dispatch({ type: 'revisit_unavailable', matchId, gen, roundNumber: 1 });
    shell.dispatch({ type: 'countdown_done', matchId, gen });
    expect(shell.getView('h').loading?.opening).toEqual(geometry);
    expect(shell.getView('h').dejavuCount).toBeUndefined();
    expect(shell.getView('h').startBlockedReasons).toEqual([]);
    play(shell);
    expect(shell.getView('h').results?.entries[0]?.previous?.pin).toEqual({ lat: 1, lng: 2 });
    shell.dispatch({ type: 'next_round', roundNumber: 1, playerId: 'h' });
    expect(shell.getView('h').final?.stopReason).toBeUndefined();
    await shell.flushMatchWrites();
  } finally {
    shell.dispose();
  }
});

// Value: protects=frozen membership across automatic loading and previews; fails_when=a new guest advances an empty room or a reclaim loses the original profile;
// why_new=ordinary games promote spectators; seam=real reducer arrival events; no_claim=socket authentication
test('automatic rounds wait for a returning original seat and keep late guests spectating', async () => {
  const { shell } = fixture([prior('a'), prior('b')], { pauseEveryRounds: 2, rounds: 2 });
  try {
    shell.dispatch(start);
    await settle();
    shell.dispatch({ type: 'player_disconnect', playerId: 'h' });
    shell.dispatch(seat('g', 'late'));
    expect(shell.getView('g').viewerIsSpectator).toBe(true);
    expect(shell.dispatch({ type: 'pano_loaded', playerId: 'g', roundNumber: 1 })).toBe(
      'not_in_round',
    );
    expect(
      shell.dispatch({ type: 'player_reconnect', playerId: 'h', isHost: true, profileId: 'late' }),
    ).toBe('forbidden');
    shell.dispatch({ type: 'player_reconnect', playerId: 'h', isHost: true, profileId: 'host' });
    play(shell);
    shell.dispatch({ type: 'player_disconnect', playerId: 'h' });
    const { matchId, gen } = shell.getState();
    shell.dispatch({ type: 'deadline_tick', kind: 'results', matchId, gen });
    expect(shell.getView('g').results?.awaitingPlayers).toBe(true);
    shell.dispatch({
      type: 'player_reclaim_nick',
      playerId: 'new',
      oldPlayerId: 'h',
      profileId: 'host',
      newSecret: 'new',
    });
    await settle();
    expect(Object.keys(shell.getState().loadingOrActive?.humanGuesses ?? {})).toEqual(['new']);
    expect(shell.getView('g').viewerIsSpectator).toBe(true);
    play(shell, 'new');
    expect(shell.dispatch({ type: 'ready_next', matchId, playerId: 'g', roundNumber: 2 })).toBe(
      'forbidden',
    );
    expect(shell.dispatch({ type: 'next_round', playerId: 'new', roundNumber: 2 })).toBe('ok');
    expect(shell.getView('new').final?.standings.map((p) => p.id)).toEqual(['new']);
    await shell.flushMatchWrites();
  } finally {
    shell.dispose();
  }
});

// Value: protects=partial block reveal and launch cutoff; fails_when=the partial game wins, leaks previews, counts a missing round, or admits later history;
// why_new=exhaustion interrupts a block; seam=real archive writer and final projection; no_claim=UI overlays
test('the last unavailable panorama ends a partial block and preserves its frozen comparisons', async () => {
  const records = [prior('a'), prior('b')];
  const failures: Error[] = [];
  const { shell, saved, requests } = fixture(records, { pauseEveryRounds: 2, rounds: 2 }, failures);
  try {
    shell.dispatch(start);
    await settle();
    shell.dispatch(seat('g', 'late'));
    shell.dispatch({ type: 'match_write_result', ok: true, record: prior('third') });
    for (const record of records) {
      const answer = record.rounds[0]?.answers?.[0];
      if (answer) answer.lat = 40;
    }
    play(shell);
    expect(shell.getView('g').results?.entries[0]?.previous).toBeUndefined();
    const { matchId, gen } = shell.getState();
    failures.push(new RevisitUnavailable());
    shell.dispatch({ type: 'deadline_tick', kind: 'results', matchId, gen });
    await settle();
    await shell.flushMatchWrites();
    expect(new Set(requests.map((r) => r.revisit?.panoId))).toEqual(new Set(['a', 'b']));
    const { final } = shell.getView('h');
    expect(final?.stopReason).toContain('without a winner');
    expect(final?.completed).toBe(false);
    expect(final?.rounds).toHaveLength(1);
    expect(final?.rounds[0]?.entries[0]?.previous?.pin).toEqual({ lat: 1, lng: 2 });
    expect(saved[0]?.rounds).toHaveLength(1);
    expect(saved[0]?.stopReason).toBe(final?.stopReason);
    expect(saved[0]?.rounds[0]?.answers?.[0]?.previous?.pin).toEqual({ lat: 1, lng: 2 });
    shell.dispatch({ type: 'play_again', playerId: 'h', gen: shell.getState().gen });
    expect(shell.getView('h').dejavuCount).toBe(0);
    expect(shell.getView('g').final?.stopReason).toBe(final?.stopReason);
    expect(shell.getView('g').startBlockedReasons).toEqual([]);
    expect(shell.getView('g').dejavuCount).toBeUndefined();
  } finally {
    shell.dispose();
  }
});

// Value: protects=dynamic goals require one scene, not the dormant round count; fails_when=an unplayed loading forfeit invents an HP winner;
// why_new=last scene can vanish before play; seam=shell async rejection; no_claim=live imagery
test('a vanished opening with a pending HP forfeit produces no winner or archive', async () => {
  const { shell, saved } = fixture(
    [prior('only'), prior('only', 'guest')],
    { rounds: 10, winCondition: 'damage' },
    [new RevisitUnavailable()],
  );
  try {
    shell.dispatch(seat('g', 'guest'));
    shell.dispatch({ type: 'lobby_ready', playerId: 'g', gen: shell.getState().gen });
    expect(shell.dispatch(start)).toBe('ok');
    shell.dispatch({ type: 'player_disconnect', playerId: 'g', explicitLeave: true });
    await settle();
    await shell.flushMatchWrites();
    const view = shell.getView('h');
    expect(view.goalReached).toBe(false);
    expect(view.final?.completed).toBe(false);
    expect(view.final?.stopReason).toContain('without a winner');
    expect(view.final?.rounds).toEqual([]);
    expect(saved).toEqual([]);
  } finally {
    shell.dispose();
  }
});

// Value: protects=dynamic goal exhaustion after a successful draw; fails_when=another draw repeats a scene or a leader wins below target;
// why_new=there need not be a failed lookup; seam=shell and archived outcome; no_claim=host UI
test('a single panorama starts a score goal but cannot be drawn twice', async () => {
  const { shell, saved, requests } = fixture([prior('only')], {
    rounds: 5,
    winCondition: 'score',
    scoreTarget: 25_000,
  });
  try {
    expect(shell.dispatch(start)).toBe('ok');
    await settle();
    play(shell);
    expect(shell.dispatch({ type: 'next_round', playerId: 'h', roundNumber: 1 })).toBe('ok');
    await shell.flushMatchWrites();
    expect(requests).toHaveLength(1);
    expect(shell.getView('h').final?.completed).toBe(false);
    expect(saved[0]?.stopReason).toContain('without a winner');
  } finally {
    shell.dispose();
  }
});

function sharedHistory() {
  return ['a', 'b', 'c'].flatMap((id) => [prior(id), prior(id, 'guest')]);
}

async function playFirstRoundTogether(shell: RoomShell) {
  shell.dispatch(seat('g', 'guest'));
  shell.dispatch({ type: 'lobby_ready', playerId: 'g', gen: shell.getState().gen });
  expect(shell.dispatch(start)).toBe('ok');
  await settle();
  const { matchId, gen } = shell.getState();
  for (const playerId of ['h', 'g']) {
    shell.dispatch({ type: 'pano_loaded', playerId, roundNumber: 1 });
  }
  shell.dispatch({ type: 'countdown_done', matchId, gen });
  shell.dispatch({ type: 'deadline_tick', kind: 'round', matchId, gen });
  expect(shell.getState().phase).toBe('ROUND_RESULTS');
}

async function leaveAtFirstResults(shell: RoomShell) {
  await playFirstRoundTogether(shell);
  shell.dispatch({ type: 'player_disconnect', playerId: 'g', explicitLeave: true });
}

// Value: protects=HP at pool exhaustion; fails_when=a results departure creates a winner;
// seam=shell through archive write; no_claim=browser presentation
test('leaving after the last shared panorama cannot turn a tie into an HP win', async () => {
  const { shell, saved } = fixture([prior('only'), prior('only', 'guest')], {
    winCondition: 'damage',
    pauseEveryRounds: 1,
  });
  try {
    await leaveAtFirstResults(shell);
    expect(shell.getState().damageForfeits?.g).toBeUndefined();
    expect(shell.getView('h').goalReached).toBe(false);
    expect(shell.dispatch({ type: 'next_round', playerId: 'h', roundNumber: 1 })).toBe('ok');
    await shell.flushMatchWrites();
    expect(shell.getView('h').final?.completed).toBe(false);
    expect(saved[0]).toMatchObject({ completed: false, playedRounds: 1 });
    expect(saved[0]?.stopReason).toContain('without a winner');
  } finally {
    shell.dispose();
  }
});

const returnGuest = {
  type: 'player_reconnect',
  playerId: 'g',
  profileId: 'guest',
  isHost: false,
} as const;

// Value: protects=readiness follows current seats, not future eligibility;
// fails_when=a returning spectator blocks unforced advance; no_claim=browser controls.
for (const rounds of [2, 3]) {
  test(`returning guest cannot block manual handoff to ${rounds === 2 ? 'final' : 'round 3'}`, async () => {
    const { shell, saved } = fixture(sharedHistory(), { rounds, pauseEveryRounds: 1 });
    try {
      await leaveAtFirstResults(shell);
      expect(shell.dispatch({ type: 'next_round', playerId: 'h', roundNumber: 1 })).toBe('ok');
      await settle();
      shell.dispatch(returnGuest);
      shell.dispatch(seat('late', 'newcomer'));
      expect(shell.getView('g').viewerIsSpectator).toBe(true);
      expect(shell.getView('g').viewerSpectatesUntilMatchEnd).toBeUndefined();
      expect(shell.getView('late').viewerSpectatesUntilMatchEnd).toBe(true);
      play(shell);
      const { matchId } = shell.getState();
      for (const playerId of ['g', 'late']) {
        expect(shell.dispatch({ type: 'ready_next', playerId, matchId, roundNumber: 2 })).toBe(
          'forbidden',
        );
      }
      expect(shell.dispatch({ type: 'next_round', playerId: 'h', roundNumber: 2 })).toBe('ok');
      if (rounds === 2) {
        await shell.flushMatchWrites();
        expect(shell.getState().phase).toBe('FINAL');
        expect(saved[0]?.rounds).toHaveLength(2);
      } else {
        await settle();
        expect(shell.getView('g').loading?.opening).toEqual(geometry);
        expect(shell.getView('late').viewerIsSpectator).toBe(true);
      }
    } finally {
      shell.dispose();
    }
  });
}

// Value: protects=automatic loading can resume with a returning roster member;
// fails_when=only the disconnected host can restart play or a newcomer takes a seat; no_claim=socket timing.
test('only an original guest can wake empty automatic loading after leaving a preview', async () => {
  const { shell } = fixture(sharedHistory(), { rounds: 3, pauseEveryRounds: 0 });
  try {
    await leaveAtFirstResults(shell);
    const { matchId, gen } = shell.getState();
    shell.dispatch({ type: 'deadline_tick', kind: 'results', matchId, gen });
    shell.dispatch({ type: 'player_disconnect', playerId: 'h' });
    await settle();
    shell.dispatch(seat('late', 'newcomer'));
    expect(shell.getState().loadingOrActive?.startImagesReadyAt).toBeNull();
    expect(shell.getView('late').viewerIsSpectator).toBe(true);
    shell.dispatch(returnGuest);
    expect(shell.getView('g').loading?.opening).toEqual(geometry);
    expect(shell.getState().loadingOrActive?.startImagesReadyAt).toBe(now);
    expect(Object.keys(shell.getState().loadingOrActive?.humanGuesses ?? {})).toEqual(['h', 'g']);
    shell.dispatch({ type: 'pano_loaded', playerId: 'g', roundNumber: 2 });
    expect(shell.getState().loadingOrActive?.countdownStartsAt).toBeNumber();
    shell.dispatch({ type: 'countdown_done', matchId, gen: shell.getState().gen });
    expect(shell.getView('g').active?.opening).toEqual(geometry);
    expect(shell.getView('late').active?.opening).toBeUndefined();
  } finally {
    shell.dispose();
  }
});

// Value: protects=Static preflight against stale geometry and bot edits;
// fails_when=locked humans need Static capacity or a real JPEG goes unreserved; no_claim=live billing.
test('only a known locked-only pool without bots can skip the fixed-frame allowance', () => {
  const record = prior('wide');
  const { shell } = fixture([record], { nmpz: true });
  try {
    const lobby = shell.getState();
    const cost = calculateWorstCaseMatchCost(quotaOptions(lobby));
    expect(cost.staticRequests).toBe(0);
    expect(cost.panoLoads).toBeGreaterThan(0);
    const botRoom = reduce(lobby, { type: 'add_bot', playerId: 'h' }, now).state;
    expect(quotaOptions(botRoom).nmpzRounds).toBe(1);
    const started = reduce(lobby, start, now, undefined, [record]);
    expect(started.ack).toBe('ok');
    expect(quotaOptions(started.state).nmpzRounds).toBe(0);

    const still = prior('still');
    const opening = still.rounds[0]?.privateOpening;
    if (!opening) throw new Error('Missing prior opening');
    opening.horizontalFov = 90;
    const revalidated = reduce(
      lobby,
      start,
      now,
      (state) => ({
        ...state.quotaSummary,
        sufficient: quotaOptions(state).nmpzRounds === 0,
      }),
      [still],
    );
    expect(revalidated.ack).toBe('invalid');
    expect(quotaOptions(revalidated.state).nmpzRounds).toBe(1);
    shell.dispatch({ type: 'match_write_result', ok: true, record: still });
    expect(quotaOptions(shell.getState()).nmpzRounds).toBe(1);
  } finally {
    shell.dispose();
  }
});

function sdkMiss(gen: number, playerId = 'h') {
  return {
    type: 'client_error',
    source: 'pano',
    code: 'ZERO_RESULTS',
    message: 'missing',
    gen,
    playerId,
  } as const;
}

// Value: protects=HP outcome during revalidation; fails_when=a leave beats a confirmed miss or a real forfeit is lost;
// seam=shell through metadata resolution and archive write; no_claim=live SDK timing.
for (const check of ['pending', 'elapsed'] as const) {
  for (const available of [true, false]) {
    test(`HP leave during ${check} revalidation: last panorama ${available ? 'available' : 'missing'}`, async () => {
      const failures: Error[] = [];
      const { shell, saved } = fixture(
        [prior('a'), prior('a', 'guest'), prior('b'), prior('b', 'guest')],
        { winCondition: 'damage', pauseEveryRounds: 1 },
        failures,
      );
      try {
        await playFirstRoundTogether(shell);
        expect(
          shell.dispatch({ type: 'next_round', playerId: 'h', roundNumber: 1, force: true }),
        ).toBe('ok');
        await settle();
        const { matchId, gen } = shell.getState();
        if (!available) failures.push(new RevisitUnavailable());
        shell.dispatch(sdkMiss(gen));
        if (check === 'elapsed') shell.dispatch({ type: 'pano_load_timeout', matchId, gen });
        shell.dispatch({ type: 'player_disconnect', playerId: 'g', explicitLeave: true });
        expect(shell.getState().phase).toBe('ROUND_LOADING');
        expect(shell.getState().loadingOrActive?.revisitCheck).toBe(check);
        expect(shell.getState().damageForfeits?.g).toEqual({ roundNumber: 2, after: false });
        await settle();
        await shell.flushMatchWrites();
        const { final } = shell.getView('h');
        expect(final?.completed).toBe(available);
        expect(saved).toHaveLength(1);
        expect(saved[0]).toMatchObject({ completed: available, playedRounds: 1 });
        expect(saved[0]?.stopReason).toBe(final?.stopReason);
        if (available) {
          expect(final?.stopReason).toBeUndefined();
          expect(shell.getState().damageForfeits?.g?.roundNumber).toBe(2);
        } else {
          expect(final?.stopReason).toContain('without a winner');
          expect(shell.getState().damageForfeits?.g).toBeUndefined();
        }
      } finally {
        shell.dispose();
      }
    });
  }
}

// Value: protects=initial SDK miss after target installation; fails_when=timeout scores a blank or redraw repeats a scene;
// why_new=only the browser observed the first failure; seam=shell and metadata lookup; no_claim=live SDK availability
test('a confirmed SDK miss redraws round one and archives only the replacement', async () => {
  const failures: Error[] = [];
  const { shell, requests, saved } = fixture(
    [prior('a'), prior('b')],
    { nmpz: true, moveEnabled: false },
    failures,
  );
  try {
    expect(shell.dispatch(start)).toBe('ok');
    await settle();
    const { matchId, gen, cameraSchedule } = shell.getState();
    failures.push(new RevisitUnavailable());
    shell.dispatch(sdkMiss(gen));
    shell.dispatch(sdkMiss(gen));
    shell.dispatch({ type: 'pano_load_timeout', matchId, gen });
    expect(shell.getState().loadingOrActive?.countdownStartsAt).toBeNull();
    shell.dispatch({ type: 'countdown_done', matchId, gen });
    expect(shell.getState().phase).toBe('ROUND_LOADING');
    await settle();
    shell.dispatch(sdkMiss(gen));
    shell.dispatch({ type: 'countdown_done', matchId, gen });
    expect(requests.map((r) => r.gen)).toEqual([gen, gen, gen + 1]);
    expect(requests.map((r) => r.roundNumber)).toEqual([1, 1, 1]);
    expect(requests[1]?.withBots).toBe(false);
    expect(requests[1]?.nmpzSize).toBeUndefined();
    expect(requests[1]?.revisit).toEqual(requests[0]?.revisit);
    expect(requests[2]?.revisit?.panoId).not.toBe(requests[0]?.revisit?.panoId);
    expect(shell.getState().cameraSchedule).toEqual(cameraSchedule);
    expect(shell.getState().phase).toBe('ROUND_LOADING');
    expect(shell.getView('h').results).toBeUndefined();
    const replacement = { matchId, gen: gen + 1, roundNumber: 1 };
    expect(shell.getView('h').loading?.nmpzFrame).toBeDefined();
    shell.dispatch({ type: 'pano_loaded', playerId: 'h', roundNumber: 1 });
    shell.dispatch({ type: 'countdown_done', matchId, gen: replacement.gen });
    shell.dispatch({ type: 'view_rendered', playerId: 'h', ...replacement, ...geometry });
    shell.dispatch({ type: 'submit_guess', playerId: 'h', roundNumber: 1, lat: 1, lng: 2 });
    shell.dispatch({ type: 'next_round', roundNumber: 1, playerId: 'h' });
    await shell.flushMatchWrites();
    expect(saved[0]?.rounds).toHaveLength(1);
    expect(saved[0]?.rounds[0]?.privateOpening?.panoId).toBe(requests[2]?.revisit?.panoId);
  } finally {
    shell.dispose();
  }
});

// Value: protects=authenticated roster and typed provider miss; fails_when=an untrusted report or server error skips a scene;
// why_new=diagnostics are client-controlled; seam=shell and provider response; no_claim=socket authentication
test('reports cannot discard an available or unverified view or repeatedly stall loading', async () => {
  for (const error of [undefined, new Error('REQUEST_DENIED'), new Error('network')]) {
    const failures: Error[] = [];
    const { shell, requests } = fixture([prior('only')], {}, failures);
    try {
      shell.dispatch(start);
      await settle();
      const { matchId, gen } = shell.getState();
      shell.dispatch(seat('g', 'late'));
      shell.dispatch(sdkMiss(gen, 'g'));
      shell.dispatch(sdkMiss(gen, 'unknown'));
      shell.dispatch(sdkMiss(gen - 1));
      shell.dispatch({ ...sdkMiss(gen), gen: undefined });
      shell.dispatch({ ...sdkMiss(gen), source: 'map' });
      shell.dispatch({ ...sdkMiss(gen), code: 'UNKNOWN_ERROR' });
      expect(requests).toHaveLength(1);
      if (error) failures.push(error);
      shell.dispatch(sdkMiss(gen));
      shell.dispatch({ type: 'pano_load_timeout', matchId, gen });
      await settle();
      shell.dispatch(sdkMiss(gen));
      expect(requests).toHaveLength(2);
      expect(shell.getState().loadingOrActive?.countdownStartsAt).toBeGreaterThan(0);
      shell.dispatch({ type: 'countdown_done', matchId, gen });
      expect(shell.getView('h').active?.panoId).toBe('only');
      shell.dispatch(sdkMiss(gen));
      expect(requests).toHaveLength(2);
    } finally {
      shell.dispose();
    }
  }
});

// Value: protects=exhaustion after preparation; fails_when=the missing last scene becomes a played round;
// why_new=late miss with a target installed; seam=typed metadata rejection; no_claim=real imagery
test('the last confirmed SDK miss finishes incomplete without an unplayed archive', async () => {
  const failures: Error[] = [];
  const { shell, saved } = fixture([prior('only')], {}, failures);
  try {
    shell.dispatch(start);
    await settle();
    failures.push(new RevisitUnavailable());
    shell.dispatch(sdkMiss(shell.getState().gen));
    await settle();
    await shell.flushMatchWrites();
    const { final } = shell.getView('h');
    expect(final?.completed).toBe(false);
    expect(final?.stopReason).toContain('without a winner');
    expect(final?.rounds).toEqual([]);
    expect(saved).toEqual([]);
  } finally {
    shell.dispose();
  }
});

// Value: protects=provider-specific count and draw; fails_when=shared storage admits an incompatible panorama;
// seam=scored records and room shell; no_claim=live provider availability.
test('mixed archives count and reserve only panoramas for the running server', () => {
  const records = [prior('provider-1'), prior('fake-ru-7')];
  for (const fakeMode of [false, true]) {
    const { shell, requests } = fixture(records, { rounds: 2 }, [], fakeMode);
    try {
      expect(shell.getView('h').dejavuCount).toBe(1);
      expect(shell.dispatch(start)).toBe('invalid');
      expect(requests).toHaveLength(0);
      shell.dispatch({ type: 'update_lobby', playerId: 'h', patch: { rounds: 1 } });
      expect(shell.dispatch(start)).toBe('ok');
      expect(shell.getState().dejavu?.pending?.panoId).toBe(fakeMode ? 'fake-ru-7' : 'provider-1');
      expect(shell.getState().dejavu?.remaining).toHaveLength(0);
    } finally {
      shell.dispose();
    }
  }
});

function edit(shell: RoomShell, patch: LobbySettingsPatch, playerId = 'h') {
  return shell.dispatch({ type: 'update_lobby', playerId, patch });
}

function historical(pano: string, distance: number, heading = 0, exposedAtMs = 11000) {
  const record = prior(pano);
  const first = record.rounds[0];
  const opening = first?.privateOpening;
  const attempt = opening?.attempts[0];
  const answer = first?.answers?.[0];
  if (!opening || !attempt || !answer) throw new Error('Missing prior attempt');
  attempt.exposedAtMs = exposedAtMs;
  opening.heading = heading;
  answer.distanceKm = distance;
  record.matchId += `-${String(exposedAtMs)}`;
  return record;
}

// Value: protects=wire validation and host-only replacement; fails_when=invalid nested patches mutate the lobby;
// why_new=ephemeral filter object; seam=message parser and engine; no_claim=browser controls
test('reject malformed filters at both boundaries and retain the accepted selection', () => {
  const { shell } = fixture(sharedHistory());
  try {
    shell.dispatch(seat('g', 'guest'));
    const valid = { minDays: 30, missOverKm: 500, people: 'majority' } as const;
    const message = (dejavuFilters: unknown) => ({
      type: 'update_lobby',
      seq: 7,
      patch: { dejavuFilters },
    });
    expect(clientMessageSchema.safeParse(message(valid)).success).toBe(true);
    expect(edit(shell, { dejavuFilters: valid })).toBe('ok');
    expect(edit(shell, { dejavuFilters: {} }, 'g')).toBe('forbidden');
    for (const bad of [
      null,
      [],
      { unknown: 1 },
      { minDays: 0 },
      { encounters: 1.5 },
      { minDays: Number.MAX_SAFE_INTEGER + 1 },
      { missOverKm: -1 },
      { missOverKm: Infinity },
      { confirmAfterSec: NaN },
      { confirmAfterSec: -0.1 },
      { wrongCountry: 1 },
      { modes: ['ghost'] },
      { maps: ['moving'] },
      { people: 'half' },
    ]) {
      expect(clientMessageSchema.safeParse(message(bad)).success).toBe(false);
      expect(edit(shell, { dejavuFilters: bad } as LobbySettingsPatch)).toBe('invalid');
    }
    expect(edit(shell, { rounds: 2 })).toBe('ok');
    expect(shell.getView('g')).toMatchObject({
      dejavuCount: 0,
      dejavuUnfilteredCount: 3,
      dejavuFilters: valid,
    });
    expect(shell.getState().settings).not.toHaveProperty('dejavuFilters');
    expect(
      edit(shell, { dejavuFilters: { people: 'all', maps: [], modes: [], wrongCountry: false } }),
    ).toBe('ok');
    expect(shell.getView('h').dejavuCount).toBe(3);
    expect(edit(shell, { dejavuFilters: {} })).toBe('ok');
    expect(shell.getView('g').dejavuFilters).toEqual({});
  } finally {
    shell.dispose();
  }
});

// Value: protects=destination precedence and separate Ghost availability; fails_when=Ghost or another map inherits a filter;
// why_new=atomic combined edits; seam=lobby state and public views; no_claim=Ghost playback
test('switching away discards even simultaneous filters, returning starts unfiltered', () => {
  const { shell } = fixture([prior('private-location')]);
  const dejavuFilters = { minDays: 30 };
  try {
    expect(edit(shell, { dejavuFilters })).toBe('ok');
    expect(shell.getView('h').dejavuCount).toBe(0);
    expect(edit(shell, { ghostMode: true, dejavuFilters })).toBe('ok');
    const ghost = shell.getView('h');
    expect(ghost.ghostMode).toBe(true);
    expect(ghost.dejavuFilters).toBeUndefined();
    expect(ghost.dejavuUnfilteredCount).toBeUndefined();
    expect(shell.getState().dejavuFilters).toBeUndefined();
    expect(edit(shell, { dejavuFilters: { encounters: 100 } })).toBe('ok');
    expect(shell.getView('h').ghostChoices).toEqual(ghost.ghostChoices);
    expect(edit(shell, { ghostMode: false })).toBe('ok');
    expect(shell.getView('h')).toMatchObject({ dejavuFilters: {}, dejavuCount: 1 });
    expect(edit(shell, { map: 'cities', dejavuFilters })).toBe('ok');
    expect(shell.getView('h').dejavuFilters).toBeUndefined();
    expect(edit(shell, { map: 'dejavu', dejavuFilters })).toBe('ok');
    expect(shell.getView('h').dejavuCount).toBe(0);
    expect(edit(shell, { map: 'standard' })).toBe('ok');
    expect(edit(shell, { map: 'dejavu' })).toBe('ok');
    expect(shell.getView('h').dejavuCount).toBe(1);
  } finally {
    shell.dispose();
  }
});

// Value: protects=counts, comparison privacy and camera scope; fails_when=filtered-out newer openings win the tie-break;
// why_new=locked selection precedes deduplication; seam=real archives through reveal; no_claim=browser rendering
test('locked start compares the qualifying view while lobby and preparation expose no evidence', async () => {
  const old = historical('private-location', 1842);
  const newer = historical('private-location', 10, 90, 12000);
  const { shell, requests } = fixture([old, newer]);
  const dejavuFilters = { missOverKm: 500, encounters: 2 };
  try {
    edit(shell, { dejavuFilters, cameraModes: ['moving'] });
    expect(shell.getView('h')).toMatchObject({ dejavuCount: 0, dejavuUnfilteredCount: 1 });
    for (const mode of ['blink', 'nmpz'] as const) {
      edit(shell, { cameraModes: ['moving', mode] });
      expect(shell.getView('h')).toMatchObject({ dejavuCount: 1, dejavuUnfilteredCount: 1 });
    }
    expect(JSON.stringify(shell.getView('h'))).not.toMatch(
      /private-location|previousByProfile|seenAtMs|distanceKm|exposedAtMs/,
    );
    edit(shell, { cameraModes: ['nmpz'] });
    expect(shell.dispatch(start)).toBe('ok');
    expect(edit(shell, { dejavuFilters: {} })).toBe('forbidden');
    expect(shell.getState().dejavuFilters).toEqual(dejavuFilters);
    await settle();
    expect(requests[0]?.revisit?.opening).toEqual(geometry);
    expect(JSON.stringify(requests)).not.toMatch(/previousByProfile|distanceKm|exposedAtMs/);
    play(shell);
    expect(shell.getView('h').results?.entries[0]?.previous).toMatchObject({
      seenAtMs: 11000,
      distanceKm: 1842,
    });
  } finally {
    shell.dispose();
  }
});

// Value: protects=frozen filtered replacement pool; fails_when=unavailable draws admit excluded or newly saved history;
// why_new=both start and retry use M; seam=preparation and match writes; no_claim=provider response
test('only two of three pass; five rounds block and unavailable replacements never relax', async () => {
  const { shell, requests } = fixture(
    [historical('first', 800), historical('second', 501), historical('excluded', 500)],
    { rounds: 5 },
    [new RevisitUnavailable(), new RevisitUnavailable()],
  );
  try {
    edit(shell, { dejavuFilters: { missOverKm: 500 } });
    const view = shell.getView('h');
    expect(view).toMatchObject({ dejavuCount: 2, dejavuUnfilteredCount: 3 });
    expect(view.startBlockedReasons.join(' ')).toContain('2 available, 5 required');
    expect(shell.dispatch(start)).toBe('invalid');
    edit(shell, { rounds: 2 });
    expect(shell.dispatch(start)).toBe('ok');
    shell.dispatch({ type: 'match_write_result', ok: true, record: historical('late', 2000) });
    await settle();
    expect(requests.map((r) => r.revisit?.panoId).sort()).toEqual(['first', 'second']);
    expect(shell.getState().phase).toBe('FINAL');
  } finally {
    shell.dispose();
  }
});

// Value: protects=age snapshots and dynamic start; fails_when=start trusts stale time or history changes miss the cache;
// why_new=server time and durable records; seam=injectable shell clock; no_claim=idle polling
test('a dynamic goal needs one filtered candidate and start rechecks the age boundary', async () => {
  let time = 11000 + 30 * 86400000 - 1;
  const { shell, requests } = fixture(
    [],
    { rounds: 5, winCondition: 'score', scoreTarget: 25000 },
    [],
    false,
    () => time,
  );
  try {
    edit(shell, { dejavuFilters: { minDays: 30 } });
    shell.dispatch({ type: 'match_write_result', ok: true, record: prior('due') });
    expect(shell.getView('h')).toMatchObject({ dejavuCount: 0, dejavuUnfilteredCount: 1 });
    expect(shell.dispatch(start)).toBe('invalid');
    time++;
    expect(shell.getView('h').dejavuCount).toBe(0);
    expect(shell.dispatch(start)).toBe('ok');
    await settle();
    expect(requests[0]?.revisit?.panoId).toBe('due');
  } finally {
    shell.dispose();
  }
});

// Value: protects=both counts across roster, region and history changes; fails_when=a cached group or stale answer survives;
// why_new=the filtered count can change while the raw count stays fixed; seam=room shell; no_claim=storage durability
test('a new visit changes encounter eligibility without adding a panorama', () => {
  const { shell } = fixture([historical('seen', 800), prior('seen', 'guest'), prior('solo')]);
  const counts = (raw: number, filtered: number) => {
    expect(shell.getView('h')).toMatchObject({ dejavuUnfilteredCount: raw, dejavuCount: filtered });
  };
  try {
    edit(shell, { dejavuFilters: { encounters: 1, people: 'all' } });
    counts(2, 2);
    shell.dispatch(seat('g', 'guest'));
    counts(1, 1);
    shell.dispatch({
      type: 'match_write_result',
      ok: true,
      record: historical('seen', 50, 120, 12000),
    });
    counts(1, 0);
    expect(shell.getView('g')).toMatchObject({ dejavuUnfilteredCount: 1, dejavuCount: 0 });
    edit(shell, { region: 'country:FRA' });
    counts(0, 0);
    edit(shell, { region: 'world', dejavuFilters: { encounters: 1, people: 'any' } });
    counts(1, 1);
    shell.dispatch({ type: 'player_disconnect', playerId: 'g', explicitLeave: true });
    counts(2, 1);
    edit(shell, { dejavuFilters: {} });
    counts(2, 2);
  } finally {
    shell.dispose();
  }
});

// Value: protects=selection and frozen comparisons; fails_when=results borrow an older pin after an answerless display;
// why_new=independent confirmation evidence; seam=lobby through reveal; no_claim=legacy recovery
test('a verified confirmation without an answer survives locked selection through reveal', async () => {
  const latest = historical('same-view', 10, 0, 12000);
  const round = latest.rounds[0];
  if (!round) throw new Error('Expected a round');
  delete round.answers;
  const { shell } = fixture([historical('same-view', 1842), latest]);
  try {
    expect(edit(shell, { cameraModes: ['nmpz'], dejavuFilters: { missOverKm: 500 } })).toBe('ok');
    expect(shell.getView('h')).toMatchObject({ dejavuCount: 0, dejavuUnfilteredCount: 1 });
    expect(edit(shell, { dejavuFilters: { encounters: 2, confirmAfterSec: 0 } })).toBe('ok');
    expect(shell.getView('h').dejavuCount).toBe(1);
    expect(shell.dispatch(start)).toBe('ok');
    await settle();
    play(shell);
    expect(shell.getView('h').results?.entries[0]?.previous).toMatchObject({
      seenAtMs: 12000,
      pin: null,
      distanceKm: null,
      outcome: 'confirmed',
    });
  } finally {
    shell.dispose();
  }
});

// Value: protects=age-filter freshness; fails_when=same-pool camera edits reuse stale counts;
// why_new=Blink movement preserves the mode list; seam=injectable shell clock; no_claim=idle polling
test('changing Blink movement refreshes the count at the age boundary', () => {
  let time = 11000 + 30 * 86400000 - 1;
  const { shell } = fixture([prior('due')], {}, [], false, () => time);
  try {
    expect(
      edit(shell, {
        cameraModes: ['blink'],
        blinkMoveEnabled: true,
        dejavuFilters: { minDays: 30 },
      }),
    ).toBe('ok');
    expect(shell.getView('h')).toMatchObject({ dejavuCount: 0, dejavuUnfilteredCount: 1 });
    time++;
    expect(edit(shell, { blinkNmpz: true })).toBe('ok');
    expect(shell.getView('h')).toMatchObject({ dejavuCount: 1, dejavuUnfilteredCount: 1 });
  } finally {
    shell.dispose();
  }
});

test('preparation errors reach the loading snapshot as localizable English messages', async () => {
  for (const [code, english] of [
    ['GEO_GOOGLE_KEY_DENIED', engine.en.googleKeyDenied],
    ['GEO_GOOGLE_QUOTA', engine.en.googleQuota],
    ['GEO_GOOGLE_UNREACHABLE', engine.en.googleUnreachable],
    ['GEO_QUOTA_CEILING', engine.en.quotaCeiling],
  ] as const) {
    const failure = new GeoError({ code, causeDetail: 'private diagnostic' });
    const { shell } = fixture([prior('a')], {}, [failure]);
    try {
      expect(shell.dispatch(start)).toBe('ok');
      await settle();
      const message = shell.getView('h').loading?.prepError;
      expect(message).toBe(english);
      const russian = engine.ru.get(english);
      if (russian === undefined) throw new Error(`Missing Russian translation for ${code}`);
      expect(russianServiceMessage(message ?? '')).toBe(russian);
    } finally {
      shell.dispose();
    }
  }
});
