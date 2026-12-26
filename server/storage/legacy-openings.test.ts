import { expect, test } from 'bun:test';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MATCH_RECORD_VERSION, type MatchRecord } from '../../shared/storage-schemas.ts';
import { loadMatchHistory, recoverMatchReplay } from '../cli/wins-history.ts';
import { commonPanoramas, commonViews } from '../engine/dejavu-pool.ts';
import type { RoomShell } from '../engine/shell.ts';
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
  let pruned = 0;
  const logger = {
    log: (_event: unknown, data: unknown) => {
      errors.push(data);
    },
    pruneOld: () => (pruned += 1),
  } as ServerLogger;
  return {
    paths,
    errors,
    load: () => loadMatchHistory(paths, logger).records,
    /** Finish startup the way the server does and count log cleanups. */
    start: () => {
      const records = loadMatchHistory(paths, logger).records;
      const shell = {
        getMatchRecords: () => records,
        getState: () => ({}),
      } as unknown as RoomShell;
      recoverMatchReplay(paths, shell, logger);
      return pruned;
    },
    close: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Value: protects=old games count after their logs expire, without rewriting history or losing replay guesses; fails_when=recovery stays in memory or a later archive write drops it;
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
  const record = match(7);
  const [last, unseen] = record.rounds.slice(5);
  if (!last || !unseen) throw new Error('missing round');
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
  unseen.privateUnexposed = {
    camera: { mode: 'moving' },
    roundDurationSec: 60,
    attempts: [
      {
        id: 'seat-alice',
        profileId: 'alice',
        clockShortened: false,
        outcome: 'confirmed',
      },
    ],
  };
  const site = installation(record, [
    roundEnd(1, 'after the match', 606),
    roundEnd(2, 'elsewhere', 60, 37.6174),
    roundEnd(3, 'first', 60),
    roundEnd(3, 'second', 61),
    roundEnd(4, 'fake-ru-1', 60),
    roundEnd(5, 'logged just after the match', 600.02),
    roundEnd(6, 'from the log', 60),
    roundEnd(7, 'nobody saw it', 60),
  ]);
  try {
    const rounds = site.load()[0]?.rounds ?? [];
    expect(rounds.map((round) => round.recovered?.panoId)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      'logged just after the match',
      undefined,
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

// Value: protects=the only record of old panoramas; fails_when=startup removes logs whose panoramas were not saved;
// why_new=other tests save successfully; seam=startup recovery; no_claim=which files the cleanup picks.
test('logs are not cleaned up until the panoramas they name are saved', () => {
  const site = installation(match(1), [roundEnd(1, 'one', 60)]);
  const { legacyAnswersFile } = site.paths;
  try {
    writeFileSync(legacyAnswersFile, 'not an archive');
    expect(site.start()).toBe(0);
    expect(site.errors).toContainEqual({ context: 'recover_legacy_openings' });
    expect(readFileSync(legacyAnswersFile, 'utf8')).toBe('not an archive');
    rmSync(legacyAnswersFile);
    expect(site.start()).toBe(1);
    expect(readFileSync(legacyAnswersFile, 'utf8')).toContain('"one"');
  } finally {
    site.close();
  }
});

// Value: protects=a view is assumed only when the camera rules prove it; fails_when=Blink or an unknown draw opens facing north unseen;
// why_new=other recovered rounds use one interactive mode; seam=files on disk; no_claim=rendering.
test('a recovered round has a known view only if its camera could turn', () => {
  const blink = { cameraModes: ['blink' as const], blinkSeconds: 3 };
  const cases: [Partial<MatchRecord>, number][] = [
    [{ moveEnabled: false }, 1],
    [{ ...blink, blinkMoveEnabled: true }, 1],
    [{ ...blink, blinkNmpz: true }, 0],
    [{ cameraModes: ['moving', 'nmpz'] }, 0],
  ];
  for (const [rules, views] of cases) {
    const site = installation(match(1, rules), [roundEnd(1, 'one', 60)]);
    try {
      const records = site.load();
      expect(commonViews(records, people, 'world', Date.now())).toHaveLength(views);
      expect(commonPanoramas(records, people, 'world', Date.now())).toHaveLength(1);
    } finally {
      site.close();
    }
  }
});

// Value: protects=rematches in one room, which share a match ID; fails_when=saved panoramas are keyed by match ID alone;
// why_new=other recovery tests hold one match; seam=files on disk; no_claim=clock skew repair.
test('two games with the same match ID keep their own panoramas', () => {
  const site = installation(match(1), [roundEnd(1, 'one', 60), roundEnd(1, 'two', 1260)]);
  const rematch = match(1, { startedAt: at(1200), endedAt: at(1800) });
  try {
    appendFileSync(site.paths.matchesFile, `${JSON.stringify(rematch)}\n`);
    for (let start = 0; start < 2; start += 1) {
      const panoramas = site.load().map((record) => record.rounds[0]?.recovered?.panoId);
      expect(panoramas).toEqual(['one', 'two']);
      rmSync(site.paths.logsDir, { recursive: true, force: true });
      mkdirSync(site.paths.logsDir);
    }
  } finally {
    site.close();
  }
});
