import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MATCH_RECORD_VERSION, type MatchRecord } from '../../shared/storage-schemas.ts';
import { loadMatchHistory } from '../cli/wins-history.ts';
import { commonPanoramas, commonViews } from '../engine/dejavu-pool.ts';
import type { ServerLogger } from '../log.ts';
import { resolveAppPaths } from '../paths.ts';
import { recoverLegacyAnswers } from './legacy-answers.ts';
import { checkValue } from './preflight-schemas.ts';

const START = Date.parse('2026-11-29T10:00:00.000Z');
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString();
const people = ['alice', 'bob'];

function match(rounds: number, extra: Partial<MatchRecord> = {}): MatchRecord {
  return {
    version: MATCH_RECORD_VERSION,
    matchId: 'reused',
    startedAt: at(0),
    endedAt: at(600),
    map: 'standard',
    region: 'world',
    plannedRounds: rounds,
    playedRounds: rounds,
    moveEnabled: true,
    participants: people.map((profileId) => ({
      id: `seat-${profileId}`,
      profileId,
      name: profileId,
      isAi: false,
      color: 'p-1' as const,
      totalScore: 0,
      rank: 1,
      answeredRounds: rounds,
      totalDistanceKm: 0,
    })),
    humanVsAi: { visible: false, humansTotal: 0, aiTotal: 0 },
    rounds: Array.from({ length: rounds }, (_, i) => ({
      roundNumber: i + 1,
      targetLat: 55.7558 + i / 100,
      targetLng: 37.6173,
      countryNameRu: 'Россия',
      humanWaitMs: null,
      bots: [],
      answers: people.map((profileId) => ({
        id: `seat-${profileId}`,
        roundScore: 0,
        lat: 3,
        lng: 4,
        distanceKm: 1842,
      })),
    })),
    ...extra,
  };
}

function roundEnd(roundNumber: number, panoId: string, seconds: number, lng = 37.6173) {
  const target = { panoId, lat: 55.7558 + (roundNumber - 1) / 100, lng, countryId: 'RUS' };
  return JSON.stringify({ event: 'round_end', ts: at(seconds), data: { roundNumber, target } });
}

function installation(record: MatchRecord, lines: string[]) {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-legacy-openings-'));
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(dir, 'config'),
    GEOAISSR_DATA_DIR: path.join(dir, 'data'),
  });
  mkdirSync(paths.logsDir, { recursive: true });
  writeFileSync(paths.matchesFile, `${JSON.stringify(record)}\n`);
  writeFileSync(path.join(paths.logsDir, '2026-11-29.jsonl'), lines.join('\n'));
  const errors: unknown[] = [];
  const logger = {
    log: (_event: unknown, data: unknown) => {
      errors.push(data);
    },
  } as ServerLogger;
  return {
    paths,
    errors,
    load: () => loadMatchHistory(paths, logger).records,
    close: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Value: protects=old games count after their logs are removed, without rewriting history or losing replay guesses; fails_when=recovery stays in memory or a later archive write drops it;
// why_new=other recovery tests cover bots only; seam=files on disk through room history; no_claim=provider availability.
test('panoramas named only in the logs stay shared after those logs are gone', () => {
  const site = installation(match(2), [
    'broken "round_end"',
    roundEnd(1, 'one', 60),
    roundEnd(2, 'two', 120),
  ]);
  const { paths } = site;
  try {
    const guess = { lat: 1, lng: 2, usedDraft: false };
    writeFileSync(paths.legacyAnswersFile, JSON.stringify({ version: 1, answers: { bot: guess } }));
    const history = readFileSync(paths.matchesFile, 'utf8');
    site.load();
    rmSync(paths.logsDir, { recursive: true });
    mkdirSync(paths.logsDir);
    const records = site.load();
    const pool = commonPanoramas(records, people, 'world', Date.now());
    expect(pool.map((p) => p.panoId)).toEqual(['one', 'two']);
    expect(pool[0]).toMatchObject({
      countryId: 'RUS',
      opening: { heading: 0, pitch: 0, horizontalFov: 180 },
    });
    expect(pool[0]?.previousByProfile.alice).toEqual({
      seenAtMs: START + 60_000,
      pin: { lat: 3, lng: 4 },
      distanceKm: 1842,
      camera: { mode: 'moving' },
    });
    expect(readFileSync(paths.matchesFile, 'utf8')).toBe(history);
    const archive: unknown = JSON.parse(readFileSync(paths.legacyAnswersFile, 'utf8'));
    expect(archive).toMatchObject({ answers: { bot: guess } });
    expect(checkValue('legacyAnswers', archive)).toBe(true);
    expect(site.errors).toEqual([]);
  } finally {
    site.close();
  }
});

// Value: protects=recovered answers and panoramas share one file; fails_when=either writer drops the other's rows;
// why_new=both recoveries run at every start; seam=archive file; no_claim=concurrent processes.
test('recovering a bot answer keeps the panoramas saved before it', () => {
  const record = match(1);
  const round = record.rounds[0];
  if (!round) throw new Error('missing round');
  const site = installation(record, [roundEnd(1, 'one', 60)]);
  const { paths } = site;
  try {
    site.load();
    const guess = { lat: 55.7558, lng: 37.6173 };
    const data = { matchId: 'reused', slotId: 'bot', roundNumber: 1, ok: true };
    writeFileSync(
      path.join(paths.logsDir, '2026-11-29.jsonl'),
      JSON.stringify({
        event: 'bot_tool_call',
        ts: at(30),
        data: { ...data, tool: 'final_guess', args: guess },
      }),
    );
    const bot = {
      botId: 'bot',
      name: 'Robot',
      harness: 'claude',
      model: 'test',
      hadGuessBeforeStop: true,
      timeToFirstGuessMs: 1,
      timeToLastGuessMs: 1,
      turnsUsed: 1,
      score: 5000,
      distanceKm: 0,
      terminationReason: 'finished',
    } as const;
    const { answers: _answers, ...rest } = round;
    const withBot = { ...record, rounds: [{ ...rest, bots: [bot] }] };
    recoverLegacyAnswers(paths.legacyAnswersFile, paths.logsDir, [withBot], () => {
      throw new Error('recovery failed');
    });
    const saved = JSON.parse(readFileSync(paths.legacyAnswersFile, 'utf8')) as {
      answers: object;
      openings: object;
    };
    expect(Object.values(saved.answers)).toHaveLength(1);
    expect(Object.values(saved.openings)).toEqual([
      { panoId: 'one', countryId: 'RUS', endedAtMs: START + 60_000 },
    ]);
  } finally {
    site.close();
  }
});

// Value: protects=only exact, unambiguous evidence; fails_when=another game, place, fake scene or a recorded round borrows a panorama;
// why_new=round_end has no match ID; seam=files on disk; no_claim=clock skew repair.
test('a round without one exact match in the logs stays unknown', () => {
  const record = match(6);
  const last = record.rounds[5];
  if (!last) throw new Error('missing round');
  last.privateOpening = {
    panoId: 'recorded',
    heading: 0,
    pitch: 0,
    horizontalFov: 180,
    camera: { mode: 'moving' },
    roundDurationSec: 60,
    attempts: [
      {
        id: 'seat-alice',
        profileId: 'alice',
        exposedAtMs: START,
        clockShortened: false,
        outcome: 'confirmed',
      },
    ],
  };
  const site = installation(record, [
    roundEnd(1, 'after the match', 601),
    roundEnd(2, 'elsewhere', 60, 37.6174),
    roundEnd(3, 'first', 60),
    roundEnd(3, 'second', 61),
    roundEnd(4, 'fake-ru-1', 60),
    roundEnd(5, 'exact', 60),
    roundEnd(6, 'from the log', 60),
  ]);
  try {
    const rounds = site.load()[0]?.rounds ?? [];
    expect(rounds.map((round) => round.recovered?.panoId)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      'exact',
      undefined,
    ]);
  } finally {
    site.close();
  }
});

// Value: protects=recovered rounds never invent a view or an attendee; fails_when=an NMPZ heading is assumed or a seat without a pin counts;
// why_new=recorded rounds always carry both; seam=files on disk; no_claim=where the player looked.
test('a recovered NMPZ round has no known view, and only a saved pin proves attendance', () => {
  const record = match(1, { nmpz: true, moveEnabled: false });
  const site = installation(record, [roundEnd(1, 'one', 60)]);
  try {
    const records = site.load();
    expect(commonViews(records, people, 'world', Date.now())).toHaveLength(0);
    expect(commonPanoramas(records, people, 'world', Date.now())).toHaveLength(1);
    const bob = records[0]?.rounds[0]?.answers?.find((a) => a.id === 'seat-bob');
    if (!bob) throw new Error('missing answer');
    bob.lat = null;
    bob.lng = null;
    expect(commonPanoramas(records, people, 'world', Date.now())).toHaveLength(0);
    expect(commonPanoramas(records, ['alice'], 'world', Date.now())).toHaveLength(1);
  } finally {
    site.close();
  }
});
