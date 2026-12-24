import { expect, test } from 'bun:test';
import type { MatchRecord, SettingsFile } from '../../shared/storage-schemas.ts';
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
) {
  const requests: PrepareRoundRequest[] = [];
  const saved: MatchRecord[] = [];
  const room = makeRoom({ settings: makeSettings({ map: 'dejavu', rounds: 1, ...settings }) });
  const shell = createRoomShell(room, {
    now: () => now,
    matchRecords: records,
    prepareRound(request) {
      requests.push(request);
      const failure = failures.shift();
      if (failure) return Promise.reject(failure);
      return Promise.resolve({ ...makeTarget(), map: request.map, ...request.revisit });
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

// Value: protects=typed misses, generation fence and pending retry; fails_when=a transient retry substitutes a scene or a miss consumes a round;
// why_new=exact lookups can vanish; seam=preparation dependency; no_claim=provider availability
test('a retry keeps its target, a missing panorama redraws the same round, old events do nothing', async () => {
  const { shell, requests } = fixture(
    [prior('a'), prior('b')],
    { cameraModes: ['moving', 'stationary'] },
    [new Error('временно'), new RevisitUnavailable()],
  );
  try {
    expect(shell.dispatch(start)).toBe('ok');
    const { matchId, gen, cameraSchedule } = shell.getState();
    await settle();
    expect(shell.getView('h').loading?.prepError).toBe('временно');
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
    expect(final?.stopReason).toContain('без победителя');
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
    expect(view.final?.stopReason).toContain('без победителя');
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
    expect(saved[0]?.stopReason).toContain('без победителя');
  } finally {
    shell.dispose();
  }
});
