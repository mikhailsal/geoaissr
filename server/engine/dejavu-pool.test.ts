import { expect, test } from 'bun:test';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PrivateOpening } from '../../shared/opening-view.ts';
import { MATCH_RECORD_VERSION, type MatchRecord } from '../../shared/storage-schemas.ts';
import { readMatchRecords } from '../storage/matches.ts';
import { getStatisticsMatch } from '../storage/statistics.ts';
import { matchKey } from '../storage/statistics-sample.ts';
import type { HistoryRecord } from '../storage/legacy-openings.ts';
import { commonPanoramas, commonViews, distinctPanoramas, priorCamera } from './dejavu-pool.ts';

type Scene = Partial<PrivateOpening> & { countryId?: string; fakeSceneIndex?: number };
function exposure(
  id: string,
  profileId: string,
  exposedAtMs: number,
  noPin: boolean,
): PrivateOpening['attempts'][number] {
  const person = { id, profileId, exposedAtMs, clockShortened: false };
  return noPin
    ? { ...person, outcome: 'no_pin', atTimeout: true }
    : { ...person, outcome: 'confirmed', elapsedMs: 16400 };
}

function match(
  profileId: string,
  exposedAtMs: number,
  scene: Scene = {},
  noPin = false,
): MatchRecord {
  const id = `seat-${String(exposedAtMs)}`;
  const { countryId = 'RUS', fakeSceneIndex, ...geometry } = scene;
  const opening: PrivateOpening = {
    panoId: 'provider-1',
    heading: 0,
    pitch: 0,
    horizontalFov: 90,
    camera: { mode: 'nmpz' },
    roundDurationSec: 60,
    attempts: [exposure(id, profileId, exposedAtMs, noPin)],
    ...geometry,
  };
  return {
    version: MATCH_RECORD_VERSION,
    matchId: `${profileId}-${id}`,
    startedAt: '2026-11-29T00:00:00.000Z',
    endedAt: '2026-11-29T00:01:00.000Z',
    map: 'standard',
    region: 'world',
    plannedRounds: 1,
    playedRounds: 1,
    moveEnabled: false,
    participants: [
      {
        id,
        profileId,
        name: 'Same name',
        isAi: false,
        color: 'p-1',
        totalScore: 0,
        rank: 1,
        answeredRounds: 0,
        totalDistanceKm: 0,
      },
    ],
    humanVsAi: { visible: false, humansTotal: 0, aiTotal: 0 },
    rounds: [
      {
        roundNumber: 1,
        countryId,
        fakeSceneIndex,
        targetLat: 55.7558,
        targetLng: 37.6173,
        countryNameRu: 'Неизвестно',
        humanWaitMs: null,
        bots: [],
        privateOpening: opening,
        answers: [
          {
            id,
            roundScore: 0,
            lat: noPin ? null : 3,
            lng: noPin ? null : 4,
            distanceKm: noPin ? null : 1842,
            privateGuessTrail: [
              { lat: 2, lng: 1 },
              { lat: 3, lng: 4 },
            ],
          },
        ],
      },
    ],
  };
}

// Value: protects=intersection across modes and games; fails_when=names, missing profiles, bots or stale pins qualify;
// why_new=history-based map; seam=archive rows; no_claim=provider availability
test('join exposure by profile and answer by participant, taking the latest attempt before start', () => {
  const newer = match(
    'a',
    9,
    { heading: 359.99, camera: { mode: 'blink', seconds: 3, movement: 'stationary' } },
    true,
  );
  const b = match('b', 6, { heading: -0.02, horizontalFov: 90.04, pitch: 0.04 });
  const games = [newer, match('a', 2), match('a', 10), b];
  const pool = commonViews(games, ['a', 'b'], 'world', 10);
  expect(pool).toHaveLength(1);
  expect(pool[0]?.opening.heading).toBe(359.99);
  expect(pool[0]?.previousByProfile).toEqual({
    a: {
      seenAtMs: 9,
      pin: null,
      distanceKm: null,
      camera: { mode: 'blink', seconds: 3, movement: 'stationary' },
      outcome: 'none',
    },
    b: {
      seenAtMs: 6,
      pin: { lat: 3, lng: 4 },
      distanceKm: 1842,
      camera: { mode: 'nmpz' },
      outcome: 'confirmed',
      elapsedMs: 16400,
    },
  });
  expect(commonViews(games, ['a', 'c'], 'world', 10)).toHaveLength(0);
  expect(commonViews(games, ['b', 'b'], 'world', 10)).toHaveLength(0);
  expect(commonViews(games, [], 'world', 10)).toHaveLength(0);
  const participant = b.participants[0];
  if (!participant) throw new Error('missing participant');
  participant.isAi = true;
  expect(commonViews(games, ['b'], 'world', 10)).toHaveLength(0);
  expect(commonViews(games, ['a'], 'world', 10)).toHaveLength(1);
  participant.isAi = false;
  participant.profileId = 'a';
  expect(commonViews([b], ['b'], 'world', 10)).toHaveLength(0);
});

// Value: protects=normalised geometry and deterministic panorama selection; fails_when=last timestamp beats the least recent player;
// why_new=distinct panorama count; seam=archive rows; no_claim=renderer geometry
test('pick one view per provider ID by most recent minimum, then normalised key', () => {
  const games = [
    match('a', 9, { heading: 10 }),
    match('b', 2, { heading: 10 }),
    match('a', 6, { heading: 30 }),
    match('b', 7, { heading: 30 }),
    match('a', 8, { heading: 20 }),
    match('b', 6, { heading: 20 }),
    match('a', 8, { pitch: 0.06 }),
    match('b', 7),
    match('a', 8, { horizontalFov: 90.06 }),
    match('a', 4, { panoId: 'other' }),
    match('b', 5, { panoId: 'other' }),
  ];
  const common = commonViews(games, ['a', 'b'], 'world', 10);
  expect(common).toHaveLength(4);
  for (const order of [common, [...common].reverse()]) {
    const selected = distinctPanoramas(order);
    expect(selected).toHaveLength(2);
    expect(selected.find((p) => p.panoId === 'provider-1')?.opening.heading).toBe(20);
  }
});

// Value: protects=familiar places count whichever way each player faced; fails_when=different headings hide a panorama or an old pin replaces the latest;
// why_new=commonViews needs one view; seam=archive rows; no_claim=renderer geometry
test('a panorama is shared across headings and prefers a view everyone saw', () => {
  const apart = [match('a', 9, { heading: 10 }), match('b', 7, { heading: 200 })];
  expect(commonViews(apart, ['a', 'b'], 'world', 10)).toHaveLength(0);
  const [pano, ...others] = commonPanoramas(apart, ['a', 'b'], 'world', 10);
  expect(others).toHaveLength(0);
  expect(pano?.opening.heading).toBe(10);
  expect(pano?.previousByProfile).toMatchObject({ a: { seenAtMs: 9 }, b: { seenAtMs: 7 } });
  const together = [...apart, match('a', 2, { heading: 90 }), match('b', 3, { heading: 90 })];
  const [preferred] = commonPanoramas(together, ['a', 'b'], 'world', 10);
  expect(preferred?.opening.heading).toBe(90);
  expect(preferred?.previousByProfile).toMatchObject({ a: { seenAtMs: 9 }, b: { seenAtMs: 7 } });
  expect(commonPanoramas(together, ['a', 'c'], 'world', 10)).toHaveLength(0);
});

// Value: protects=a real view over an unknown one; fails_when=a newer round whose heading was lost replaces the recorded view;
// why_new=other panorama tests know every view; seam=archive rows; no_claim=renderer geometry
test('a recorded view beats a newer round whose view was lost', () => {
  const recorded = match('a', 5, { heading: 200 });
  const source = match('b', 9);
  const lost: HistoryRecord = {
    ...source,
    nmpz: true,
    rounds: source.rounds.map(({ privateOpening: _, ...round }) => ({
      ...round,
      recovered: { panoId: 'provider-1', countryId: 'RUS', endedAtMs: 9 },
    })),
  };
  for (const games of [
    [recorded, lost],
    [lost, recorded],
  ]) {
    const [pano] = commonPanoramas(games, ['a', 'b'], 'world', 10);
    expect(pano?.opening.heading).toBe(200);
    expect(pano?.previousByProfile).toMatchObject({ a: { seenAtMs: 5 }, b: { seenAtMs: 9 } });
  }
});

// Value: protects=actual position and exact identity; fails_when=source region or conflicting fake scenes decide eligibility;
// why_new=regional history selection; seam=archive rows; no_claim=border accuracy
test('filter a transcontinental country by position, excluding ambiguous fake IDs', () => {
  const moscow = match('a', 1, { countryId: 'RUS' });
  const siberia = match('a', 2, { countryId: 'RUS', panoId: 'east' });
  const round = siberia.rounds[0];
  if (!round) throw new Error('missing round');
  round.targetLat = 56;
  round.targetLng = 92.9;
  const games = [moscow, siberia];
  expect(commonViews(games, ['a'], 'asia', 10).map((v) => v.panoId)).toEqual(['east']);
  expect(commonViews(games, ['a'], 'europe', 10).map((v) => v.panoId)).toEqual(['provider-1']);
  expect(commonViews(games, ['a'], 'country:RUS', 10)).toHaveLength(2);
  expect(commonViews(games, ['a'], 'country:FRA', 10)).toHaveLength(0);
  const first = match('a', 3, { panoId: 'fake-ru-0', fakeSceneIndex: 0 });
  const second = match('b', 4, { panoId: 'fake-ru-0', fakeSceneIndex: 1 });
  expect(commonViews([first], ['a'], 'world', 10)[0]?.fakeSceneIndex).toBe(0);
  expect(commonViews([first, second], ['a', 'b'], 'world', 10)).toHaveLength(0);
});

// Value: protects=legacy gaps, mixed schedules and single Blink; fails_when=roster alone counts or missing mode is invented;
// why_new=previous camera context; seam=archived flags; no_claim=pre-capture exposure recovery
test('no exposure without exact evidence; mixed mode unknown without a draw', () => {
  const record = match('a', 3);
  const round = record.rounds[0];
  if (!round) throw new Error('missing round');
  delete round.privateOpening;
  expect(commonViews([record], ['a'], 'world', 10)).toHaveLength(0);
  record.blinkSeconds = 3;
  expect(priorCamera(record, 1)).toEqual({ mode: 'blink', seconds: 3, movement: 'stationary' });
  record.cameraModes = ['blink', 'nmpz'];
  expect(priorCamera(record, 1)).toBeUndefined();
  record.cameraSchedule = ['nmpz'];
  expect(priorCamera(record, 1)).toEqual({ mode: 'nmpz' });
  expect(priorCamera(record, 1, { mode: 'moving' })).toEqual({ mode: 'moving' });
});

// Value: protects=unconfirmed outcomes and detached snapshots; fails_when=confirmed time is invented or later writes replace pins;
// why_new=previous attempt at match start; seam=archive rows; no_claim=live clock behavior
test('only explicitly unconfirmed pins are automatic; earlier answers are copied, not linked', () => {
  const game = match('a', 3);
  const round = game.rounds[0];
  const attempt = round?.privateOpening?.attempts[0];
  const answer = round?.answers?.[0];
  if (!round?.privateOpening || !answer || attempt?.outcome !== 'confirmed')
    throw new Error('missing archive fixture');
  delete attempt.elapsedMs;
  const [confirmed] = commonViews([game], ['a'], 'world', 10);
  expect(confirmed?.previousByProfile.a?.outcome).toBe('confirmed');
  expect(confirmed?.previousByProfile.a?.elapsedMs).toBeUndefined();
  round.privateOpening.attempts = [{ ...attempt, outcome: 'unconfirmed', atTimeout: true }];
  const [automatic] = commonViews([game], ['a'], 'world', 10);
  answer.lat = 42;
  if (!round.privateOpening.camera) throw new Error('missing camera fixture');
  round.privateOpening.camera.mode = 'moving';
  expect(automatic?.previousByProfile.a).toEqual({
    seenAtMs: 3,
    pin: { lat: 3, lng: 4 },
    distanceKm: 1842,
    camera: { mode: 'nmpz' },
    outcome: 'automatic',
  });
  answer.id = 'different-seat';
  expect(commonViews([game], ['a'], 'world', 10)).toHaveLength(0);
});

function readArchive(record: MatchRecord): MatchRecord {
  const file = path.join(tmpdir(), `dejavu-${crypto.randomUUID()}.jsonl`);
  writeFileSync(file, `${JSON.stringify(record)}\n`, { flag: 'wx' });
  try {
    const [saved] = readMatchRecords(file).records;
    if (!saved) throw new Error('archive reader discarded record');
    return saved;
  } finally {
    unlinkSync(file);
  }
}

// Value: protects=partial historical camera context; fails_when=missing controls discard a proven pin or invent a draw;
// why_new=legacy exposure fallback; seam=JSONL reader, pool and replay; no_claim=browser rendering
test('a proven opening without camera context survives storage, selection and replay', () => {
  const source = match('a', 3);
  const opening = source.rounds[0]?.privateOpening;
  if (!opening) throw new Error('missing opening fixture');
  delete opening.camera;
  source.cameraModes = ['blink', 'moving'];
  source.blinkSeconds = 3;
  const previous = commonViews([readArchive(source)], ['a'], 'world', 10)[0]?.previousByProfile.a;
  if (!previous) throw new Error('missing previous attempt');
  expect(previous).toEqual({
    seenAtMs: 3,
    pin: { lat: 3, lng: 4 },
    distanceKm: 1842,
    outcome: 'confirmed',
    elapsedMs: 16400,
  });
  const replay = match('a', 11);
  replay.map = 'dejavu';
  const answer = replay.rounds[0]?.answers?.[0];
  if (!answer) throw new Error('missing replay answer');
  answer.previous = previous;
  const saved = readArchive(replay);
  const detail = getStatisticsMatch([saved], 'a', matchKey(saved));
  expect(detail?.rounds[0]?.answers[0]?.previous).toEqual(previous);

  source.cameraSchedule = ['blink'];
  const camera = () =>
    commonViews([readArchive(source)], ['a'], 'world', 10)[0]?.previousByProfile.a?.camera;
  expect(camera()).toEqual({ mode: 'blink', seconds: 3, movement: undefined });
  source.blinkNmpz = true;
  expect(camera()).toEqual({ mode: 'blink', seconds: 3, movement: 'nmpz' });
  delete source.cameraModes;
  source.cameraSchedule = [];
  expect(camera()).toBeUndefined();
  delete source.cameraSchedule;
  expect(camera()).toEqual({ mode: 'blink', seconds: 3, movement: 'nmpz' });
});
