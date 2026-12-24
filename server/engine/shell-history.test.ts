import { expect, test } from 'bun:test';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { createRoomShell, type RoomShell, type ShellDeps } from './shell.ts';

const playerId = 'host';
const profileId = 'rematch-profile';
const start = { type: 'start_match', playerId } as const;
const opening = { heading: 0, pitch: 0, horizontalFov: 180 };

function room(
  matchId: string,
  time: number,
  records: MatchRecord[],
  appendMatchRecord: ShellDeps['appendMatchRecord'],
) {
  const settings = makeSettings({ rounds: 1, map: records.length ? 'dejavu' : 'standard' });
  const state = makeRoom({ matchId, settings });
  const shell = createRoomShell(state, {
    now: () => time,
    matchRecords: records,
    appendMatchRecord,
    prepareRound: (req) => Promise.resolve({ ...makeTarget(), map: req.map, ...req.revisit }),
    saveSettings: () => {},
    confirmQuotaReset: () => Promise.resolve(state.quotaSummary),
    startBotProcesses: () => {},
    stopBotProcess: () => {},
    stopAllBots: () => {},
    releaseBotObserve: () => {},
    clearRoundImages: () => {},
    clearThumbs: () => {},
    logRoundEnd: () => {},
  });
  shell.dispatch({
    type: 'player_join',
    playerId,
    profileId,
    secret: matchId,
    name: playerId,
    isHost: true,
    color: 'p-1',
  });
  return {
    shell,
    advance: () => {
      time += 1000;
    },
  };
}

async function play({ shell, advance }: ReturnType<typeof room>, lat: number) {
  expect(shell.dispatch(start)).toBe('ok');
  await new Promise<void>((resolve) => setImmediate(resolve));
  const { matchId, gen, roundNumber } = shell.getState();
  shell.dispatch({ type: 'pano_loaded', playerId, roundNumber });
  shell.dispatch({ type: 'countdown_done', matchId, gen });
  expect(
    shell.dispatch({ type: 'view_rendered', playerId, matchId, gen, roundNumber, ...opening }),
  ).toBe('ok');
  advance();
  expect(shell.dispatch({ type: 'submit_guess', playerId, roundNumber, lat, lng: 1 })).toBe('ok');
}

function finish(shell: RoomShell) {
  expect(shell.dispatch({ type: 'next_round', playerId, roundNumber: 1, force: true })).toBe('ok');
  expect(shell.getState().phase).toBe('FINAL');
}

async function seed() {
  const game = room('seed', 10_000, [], () => Promise.resolve());
  try {
    await play(game, 10);
    finish(game.shell);
    await game.shell.flushMatchWrites();
    return [...game.shell.getMatchRecords()];
  } finally {
    game.shell.dispose();
  }
}

function expectPending(shell: RoomShell) {
  const view = shell.getView(playerId);
  expect(view.dejavuCount).toBeUndefined();
  expect(view.startBlockedReasons.join(' ')).toContain('Сохраняем результаты');
  expect(shell.dispatch(start)).toBe('invalid');
  expect(shell.getState().phase).toBe('LOBBY');
}

// Value: protects=immediate rematch; fails_when=the old pin freezes before the append even begins;
// why_new=existing history tests flush before returning; seam=shell; no_claim=filesystem timing.
test('a quick Déjà Vu rematch waits for the latest attempt even when the count stays equal', async () => {
  const write = Promise.withResolvers<undefined>();
  const game = room('rematch', 20_000, await seed(), () => write.promise);
  const { shell } = game;
  try {
    await play(game, 20);
    finish(shell);
    expect(shell.dispatch({ type: 'play_again', playerId, gen: shell.getState().gen })).toBe('ok');
    expectPending(shell);
    write.resolve(undefined);
    await shell.flushMatchWrites();
    expect(shell.getView(playerId).dejavuCount).toBe(1);
    expect(shell.dispatch(start)).toBe('ok');
    expect(shell.getState().dejavu?.pending?.previousByProfile[profileId]?.pin?.lat).toBe(20);
  } finally {
    write.resolve(undefined);
    shell.dispose();
    await shell.flushMatchWrites();
  }
});

// Value: protects=overlapping room writes; fails_when=one completion unlocks a still-stale roster
// or a failed append leaves it blocked; seam=peer delivery; no_claim=archive I/O.
test('a shared lobby waits for every relevant write, including a failed peer append', async () => {
  const records = await seed();
  const { shell } = room('lobby', 40_000, records, () => Promise.resolve());
  const write = Promise.withResolvers<undefined>();
  const peer = room('peer', 30_000, records, async (record) => {
    await write.promise;
    shell.dispatch({ type: 'match_write_result', ok: true, record });
  });
  const fail = Promise.withResolvers<undefined>();
  const other = room('other', 20_000, records, async () => {
    await fail.promise;
    throw new Error('disk full');
  });
  try {
    await play(peer, 30);
    await play(other, 20);
    const version = shell.getVersion();
    finish(peer.shell);
    finish(other.shell);
    expect(shell.getVersion()).toBeGreaterThan(version);
    expectPending(shell);
    write.resolve(undefined);
    await peer.shell.flushMatchWrites();
    expectPending(shell);
    const pendingVersion = shell.getVersion();
    fail.resolve(undefined);
    await other.shell.flushMatchWrites();
    expect(other.shell.getState().matchWriteError).toBe('disk full');
    expect(shell.getVersion()).toBeGreaterThan(pendingVersion);
    expect(shell.getView(playerId).dejavuCount).toBe(1);
    expect(shell.dispatch(start)).toBe('ok');
    expect(shell.getState().dejavu?.pending?.previousByProfile[profileId]?.pin?.lat).toBe(30);
  } finally {
    write.resolve(undefined);
    fail.resolve(undefined);
    shell.dispose();
    peer.shell.dispose();
    other.shell.dispose();
    await Promise.all([peer.shell.flushMatchWrites(), other.shell.flushMatchWrites()]);
  }
});
