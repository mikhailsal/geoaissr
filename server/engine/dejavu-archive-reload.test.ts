import { expect, test } from 'bun:test';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { loadWinsHistory } from '../cli/wins-history.ts';
import { createServerLogger } from '../log.ts';
import { roomArchive } from '../rooms/runtime-archive.ts';
import { readMatchRecords } from '../storage/matches.ts';
import { commonViews } from './dejavu-pool.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { createRoomShell } from './shell.ts';

const seedTime = Date.parse('2026-09-01T10:00:00Z');
const opening = { heading: 0, pitch: 0, horizontalFov: 180 };
const target = { ...makeTarget(), fakeSceneIndex: 7 };

function openRoom(file: string, matchId: string, initialTime: number, history?: MatchRecord[]) {
  let now = initialTime;
  const archive = roomArchive(file);
  const settings = makeSettings({ rounds: 1, map: history ? 'dejavu' : 'standard' });
  const room = makeRoom({ matchId, settings });
  const shell = createRoomShell(room, {
    now: () => now,
    matchRecords: history,
    appendMatchRecord: (record) => archive.append(record),
    prepareRound: (request) => Promise.resolve({ ...target, map: request.map, ...request.revisit }),
    saveSettings: () => {},
    confirmQuotaReset: () => Promise.resolve(room.quotaSummary),
    startBotProcesses: () => {},
    stopBotProcess: () => {},
    stopAllBots: () => {},
    releaseBotObserve: () => {},
    clearRoundImages: () => {},
    clearThumbs: () => {},
    logRoundEnd: () => {},
  });
  archive.attach(shell);
  const host = `${matchId}-host`;
  const guest = `${matchId}-guest`;
  for (const playerId of [host, guest]) {
    const isHost = playerId === host;
    shell.dispatch({
      type: 'player_join',
      playerId,
      profileId: isHost ? 'alice' : 'bob',
      secret: playerId,
      name: playerId,
      isHost,
      color: isHost ? 'p-1' : 'p-2',
    });
  }
  shell.dispatch({ type: 'lobby_ready', playerId: guest, gen: shell.getState().gen });
  return {
    shell,
    host,
    guest,
    advance: (ms: number) => {
      now += ms;
    },
    close() {
      archive.detach();
      shell.dispose();
    },
  };
}

type Game = ReturnType<typeof openRoom>;

async function start({ shell, host, guest }: Game) {
  expect(shell.dispatch({ type: 'start_match', playerId: host })).toBe('ok');
  await new Promise<void>((resolve) => setImmediate(resolve));
  const { matchId, gen, roundNumber } = shell.getState();
  for (const playerId of [host, guest])
    shell.dispatch({ type: 'pano_loaded', roundNumber, playerId });
  shell.dispatch({ type: 'countdown_done', matchId, gen });
  for (const playerId of [host, guest]) {
    expect(
      shell.dispatch({ type: 'view_rendered', matchId, gen, roundNumber, playerId, ...opening }),
    ).toBe('ok');
  }
}

async function finish({ shell, host, guest, advance }: Game, lat: number) {
  advance(16_400);
  for (const playerId of [host, guest]) {
    const lng = playerId === host ? 1 : 2;
    expect(shell.dispatch({ type: 'submit_guess', playerId, roundNumber: 1, lat, lng })).toBe('ok');
  }
  expect(shell.dispatch({ type: 'next_round', playerId: host, roundNumber: 1, force: true })).toBe(
    'ok',
  );
  await shell.flushMatchWrites();
  expect(shell.getState().matchWriteError).toBeUndefined();
}

async function seedArchive(file: string) {
  const seed = openRoom(file, 'seed', seedTime);
  try {
    await start(seed);
    await finish(seed, 10);
  } finally {
    seed.close();
  }
  const [record] = readMatchRecords(file).records;
  if (!record) throw new Error('Missing seed match');
  // Write a pre-map row directly: the current writer upgrades version 1 before appending.
  const { map: _map, ...legacy } = record;
  const rounds = record.rounds.map(
    ({
      privateOpening: _view,
      countryId: _country,
      countryName: _name,
      fakeSceneIndex: _index,
      ...round
    }) => ({ ...round, countryNameRu: 'Россия' }),
  );
  appendFileSync(file, `${JSON.stringify({ ...legacy, version: 1, matchId: 'legacy', rounds })}\n`);
}

// Value: protects=durable exposure history beyond the wins window and frozen comparisons;
// fails_when=reload loses evidence, counts legacy answers or substitutes a later peer write;
// why_new=in-memory shell fixtures bypass disk; seam=room archives; no_claim=provider imagery.
test('a restarted room replays a shared opening and keeps its original comparison after a peer saves', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dejavu-history-'));
  const file = path.join(dir, 'matches.jsonl');
  try {
    await seedArchive(file);
    const { records, warning } = loadWinsHistory(file, createServerLogger(dir));
    expect(warning).toBeUndefined();
    expect(records.map((r) => r.matchId)).toEqual(['seed', 'legacy']);
    expect(records[1]?.rounds[0]?.countryName).toBe('Russia');
    expect(records[1]?.rounds[0]?.privateOpening).toBeUndefined();
    expect(records[0]?.rounds[0]).toMatchObject({
      countryId: target.countryId,
      fakeSceneIndex: 7,
      privateOpening: { panoId: target.panoId, ...opening },
    });
    const peerTime = seedTime + 24 * 60 * 60 * 1000;
    const cutoff = peerTime + 5000;
    const eligible = (rows: readonly MatchRecord[]) =>
      commonViews(rows, ['alice', 'bob'], 'world', cutoff);
    expect(eligible(records.slice(1))).toHaveLength(0);
    const peer = openRoom(file, 'peer', peerTime);
    const replay = openRoom(file, 'replay', cutoff, records);
    const { shell, host, guest } = replay;
    try {
      await start(peer);
      expect(shell.getView(host).dejavuCount).toBe(1);
      await start(replay);
      const original = {
        seenAtMs: seedTime,
        pin: { lat: 10, lng: 1 },
        outcome: 'confirmed',
        elapsedMs: 16_400,
        camera: { mode: 'moving' },
      };
      const pending = () => shell.getState().dejavu?.pending?.previousByProfile.alice;
      expect(pending()).toMatchObject(original);
      await finish(peer, 20);
      expect(shell.getMatchRecords().at(-1)?.matchId).toBe('peer');
      // The peer rendered before launch, but saved afterwards. A rescan would replace the pin.
      expect(eligible(shell.getMatchRecords())[0]?.previousByProfile.alice?.pin).toEqual({
        lat: 20,
        lng: 1,
      });
      expect(pending()).toMatchObject(original);
      await finish(replay, 30);
      const entries = shell.getView(host).final?.rounds[0]?.entries;
      expect(entries?.find((entry) => entry.id === host)?.previous).toMatchObject(original);
      expect(entries?.find((entry) => entry.id === guest)?.previous?.pin).toEqual({
        lat: 10,
        lng: 2,
      });
      const saved = readMatchRecords(file).records.at(-1);
      expect(saved?.matchId).toBe('replay');
      expect(saved?.rounds[0]?.answers?.find((a) => a.id === host)?.previous).toMatchObject(
        original,
      );
    } finally {
      replay.close();
      peer.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
