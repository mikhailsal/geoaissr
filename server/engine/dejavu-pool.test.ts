import { hasDejavuFilters, practicePresets, type DejavuFilters } from '../../shared/dejavu.ts';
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
import {
  commonPanoramas,
  commonViews,
  distinctPanoramas,
  priorCamera,
  selectPanoramas,
} from './dejavu-pool.ts';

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

function evidence(record: HistoryRecord) {
  const round = record.rounds[0];
  const opening = round?.privateOpening;
  const attempt = opening?.attempts[0];
  const answer = round?.answers?.[0];
  if (!round || !opening || !answer || !attempt) throw new Error('Missing attempt fixture');
  return { round, opening, attempt, answer };
}

const day = 86_400_000;
function practice(
  records: HistoryRecord[],
  filters: DejavuFilters,
  profiles = ['a'],
  now = 31 * day,
) {
  return selectPanoramas('view', filters, records, profiles, 'world', now).remaining;
}

// Value: protects=off state and preset replacements; fails_when=a preset carries a stale predicate;
// why_new=whole-object replacement; seam=shared settings; no_claim=UI layout
test('all five presets are complete selections and no-op values never activate filtering', () => {
  expect(practicePresets).toEqual({
    'Хорошо забытое старое': { minDays: 30 },
    'Работа над ошибками': { missOverKm: 500, people: 'any' },
    'Урок географии': { wrongCountry: true, people: 'any' },
    'Все облажались': { missOverKm: 1000, people: 'all' },
    'Второй шанс': { encounters: 1, people: 'any' },
  });
  const inactive: DejavuFilters = { people: 'all', wrongCountry: false, modes: [], maps: [] };
  expect(hasDejavuFilters(inactive)).toBe(false);
  expect(hasDejavuFilters({ missOverKm: 0 })).toBe(true);
  expect(hasDejavuFilters({ confirmAfterSec: 0 })).toBe(true);
  const records = [match('a', 1), match('a', 2, { heading: 90 })];
  expect(practice(records, inactive)).toEqual(practice(records, {}));
});

// Value: protects=raw distance and latest final pin; fails_when=rounding or fallback admits an older miss;
// why_new=strict threshold; seam=archived answers; no_claim=display rounding
test('pick the latest attempt first even if distance is missing or the pin improved', () => {
  const old = match('a', 1);
  evidence(old).answer.distanceKm = 3000;
  const latest = match('a', 2);
  const { answer } = evidence(latest);
  const results = () => practice([latest, old], { missOverKm: 500 });
  for (const distance of [10, 500, null]) {
    answer.distanceKm = distance;
    expect(results()).toHaveLength(0);
  }
  answer.distanceKm = 500.001;
  expect(results()[0]?.previousByProfile.a?.distanceKm).toBe(500.001);
  expect(practice([old, match('a', 3, {}, true)], { missOverKm: 0 })).toHaveLength(0);
});

// Value: protects=explicit negative verdict; fails_when=unknown or missing pin qualifies;
// why_new=country predicate independent of bonus; seam=archived answers; no_claim=boundary detection
test('wrong country requires a pin and explicit false regardless of the bonus setting', () => {
  const old = match('a', 1);
  evidence(old).answer.correctCountry = false;
  const latest = match('a', 2);
  const filter = { wrongCountry: true };
  expect(practice([old], filter)).toHaveLength(1);
  expect(practice([old, latest], filter)).toHaveLength(0);
  evidence(latest).answer.correctCountry = true;
  expect(practice([latest], filter)).toHaveLength(0);
  const noPin = match('a', 3, {}, true);
  evidence(noPin).answer.correctCountry = false;
  expect(practice([old, noPin], filter)).toHaveLength(0);
  expect(practice([old, noPin], { encounters: 2 })).toHaveLength(1);
});

// Value: protects=manual confirmation time; fails_when=automatic pins, unknown or equal times pass;
// why_new=active time rather than a deadline; seam=private outcome; no_claim=timer scheduling
test('confirmation must be manual and strictly later in milliseconds', () => {
  const latest = match('a', 2);
  const { opening, attempt } = evidence(latest);
  if (attempt.outcome !== 'confirmed') throw new Error('Expected confirmation');
  const late = () => practice([match('a', 1), latest], { confirmAfterSec: 16.4 });
  expect(late()).toHaveLength(0);
  attempt.elapsedMs = 1001;
  expect(practice([latest], { confirmAfterSec: 1.001 })).toHaveLength(0);
  attempt.elapsedMs = 16401;
  expect(late()).toHaveLength(1);
  delete attempt.elapsedMs;
  expect(practice([match('a', 1), latest], { confirmAfterSec: 0 })).toHaveLength(0);
  opening.attempts = [{ ...attempt, outcome: 'unconfirmed', atTimeout: true }];
  expect(practice([latest], { confirmAfterSec: 0 })).toHaveLength(0);
  expect(practice([latest], { missOverKm: 500 })).toHaveLength(1);
});

// Value: protects=OR within lists and actual source; fails_when=pool flags or first map match;
// why_new=Ghost humans and Blink are distinct; seam=archived camera and map; no_claim=Ghost scheduling
test('actual camera and latest source map distinguish Blink and live Ghost players', () => {
  const source = match('a', 2, { camera: { mode: 'blink', movement: 'moving', seconds: 3 } });
  source.map = 'dejavu';
  source.ghostMode = true;
  source.cameraModes = ['moving', 'nmpz'];
  const draw = (filters: DejavuFilters) => practice([match('a', 1), source], filters);
  expect(draw({ modes: ['moving', 'nmpz'] })).toHaveLength(0);
  expect(draw({ maps: ['standard', 'dejavu'] })).toHaveLength(0);
  expect(draw({ modes: ['stationary', 'blink'], maps: ['cities', 'ghost'] })).toHaveLength(1);
  delete source.ghostMode;
  delete evidence(source).opening.camera;
  expect(draw({ maps: ['ghost'] })).toHaveLength(0);
  expect(draw({ maps: ['dejavu'] })).toHaveLength(1);
  expect(draw({ modes: ['nmpz'] })).toHaveLength(0);
  source.cameraSchedule = ['nmpz'];
  expect(draw({ modes: ['nmpz'] })).toHaveLength(1);
});

// Value: protects=within-person AND before aggregation; fails_when=ties count or different people split the work;
// why_new=three group policies; seam=shared histories; no_claim=network behavior
test('majority is strict and all predicates must hold for each counted human', () => {
  const players = ['a', 'b', 'c'];
  const records = players.map((id) => match(id, 1));
  const [a, b, c] = records;
  if (!a || !b || !c) throw new Error('Missing roster');
  evidence(b).answer.distanceKm = 36;
  evidence(c).answer.distanceKm = 780;
  const miss = { missOverKm: 500 };
  expect(practice(records, miss, players)).toHaveLength(1);
  expect(practice(records, { ...miss, people: 'majority' }, players)).toHaveLength(1);
  expect(practice(records, { ...miss, people: 'all' }, players)).toHaveLength(0);
  expect(
    practice([...records, match('d', 1, {}, true)], { ...miss, people: 'majority' }, [
      ...players,
      'd',
    ]),
  ).toHaveLength(0);
  const { attempt } = evidence(b);
  if (attempt.outcome !== 'confirmed') throw new Error('Expected confirmation');
  attempt.elapsedMs = 60001;
  expect(practice([a, b], { ...miss, confirmAfterSec: 60 }, ['a', 'b'])).toHaveLength(0);
  expect(practice([b], { confirmAfterSec: 60, people: 'majority' }, ['b'])).toHaveLength(1);
});

// Value: protects=universal age across headings and regions; fails_when=one recent no-pin visit is ignored;
// why_new=exact 24-hour cutoff; seam=timestamped views; no_claim=client clocks
test('age equality passes, but one later visit vetoes the group even on any', () => {
  const records = [match('a', day), match('b', day)];
  const players = ['a', 'b'];
  expect(practice(records, { minDays: 30 }, players)).toHaveLength(1);
  records.push(match('b', day + 1, { heading: 120, countryId: 'FRA' }, true));
  const draw = (filters: DejavuFilters) =>
    selectPanoramas('view', filters, records, players, 'country:RUS', 31 * day);
  expect(draw({ minDays: 30, missOverKm: 500, people: 'any' })).toEqual({
    remaining: [],
    unfilteredCount: 1,
  });
  expect(draw({ minDays: 29, encounters: 2 }).remaining).toHaveLength(1);
  expect(draw({ encounters: 2, people: 'all' }).remaining).toHaveLength(0);
});

// Value: protects=distinct valid rounds including lost headings; fails_when=reports, bad targets or future visits inflate counts;
// why_new=panorama-wide encounter index; seam=in-memory recovery; no_claim=legacy file discovery
test('count recovered and repeated rounds once each without letting a lost heading supply a view', () => {
  const first = match('a', 1);
  const { attempt, opening } = evidence(first);
  opening.attempts.push({ ...attempt });
  const source = match('a', 2);
  const lost: HistoryRecord = {
    ...source,
    nmpz: true,
    rounds: source.rounds.map(({ privateOpening: _, ...round }) => ({
      ...round,
      recovered: { panoId: 'provider-1', countryId: 'RUS', endedAtMs: day + 1 },
    })),
  };
  const invalid = match('a', day + 2);
  evidence(invalid).round.targetLat = 91;
  const other = match('b', day + 3);
  evidence(other).attempt.profileId = 'a';
  const records = [first, structuredClone(first), lost, invalid, other, match('a', 31 * day)];
  expect(practice([lost], {})).toHaveLength(0);
  expect(practice(records, { encounters: 2 })[0]?.previousByProfile.a?.seenAtMs).toBe(1);
  expect(practice(records, { minDays: 30 })).toHaveLength(0);
  expect(practice(records, { encounters: 1 })).toHaveLength(0);
  const second = structuredClone(evidence(first).round);
  second.roundNumber = 2;
  first.rounds.push(second);
  expect(practice(records, { encounters: 3 })).toHaveLength(1);
});

// Value: protects=filter before shared-view tie-break; fails_when=latest panorama fallback replaces the qualifying answer;
// why_new=two camera scopes; seam=candidate selection; no_claim=rendering
test('locked draws choose the best qualifying view, free look compares the latest panorama attempt', () => {
  const records = [match('a', 1), match('a', 2, { heading: 60 }), match('a', 3, { heading: 90 })];
  const latest = records[2];
  if (!latest) throw new Error('Missing latest');
  evidence(latest).answer.distanceKm = 10;
  const filters = { missOverKm: 500, encounters: 3 };
  const result = selectPanoramas('view', filters, records, ['a'], 'world', 10);
  expect(result.unfilteredCount).toBe(1);
  expect(result.remaining).toHaveLength(1);
  expect(result.remaining[0]?.opening.heading).toBe(60);
  expect(result.remaining[0]?.previousByProfile.a?.seenAtMs).toBe(2);
  expect(selectPanoramas('panorama', filters, records, ['a'], 'world', 10).remaining).toHaveLength(
    0,
  );
});

// Value: protects=verified displays without archived answers; fails_when=a newer visit disappears or revives an old miss;
// why_new=optional answer rows; seam=archive reader and both camera scopes; no_claim=browser render timing
test('a verified no-pin display without answers replaces the earlier attempt and counts as a visit', () => {
  const older = match('a', 1);
  evidence(older).answer.correctCountry = false;
  const latest = match('a', day + 1, {}, true);
  delete evidence(latest).round.answers;
  const records = [readArchive(latest), older];
  for (const by of ['view', 'panorama'] as const) {
    const query = (filters: DejavuFilters) =>
      selectPanoramas(by, filters, records, ['a'], 'world', 31 * day);
    for (const filter of [
      { minDays: 30 },
      { encounters: 1 },
      { missOverKm: 500 },
      { wrongCountry: true },
      { confirmAfterSec: 0 },
    ]) {
      expect(query(filter)).toEqual({ unfilteredCount: 1, remaining: [] });
    }
    expect(
      query({ encounters: 2, modes: ['nmpz'], maps: ['standard'] }).remaining[0]?.previousByProfile
        .a,
    ).toEqual({
      seenAtMs: day + 1,
      outcome: 'none',
      camera: { mode: 'nmpz' },
      pin: null,
      distanceKm: null,
    });
  }
});

// Value: protects=per-view evidence and panorama-wide visits; fails_when=one missing answer hides another heading or supplies a pin;
// why_new=partial multiplayer archive; seam=common views, filtering and comparisons; no_claim=Ghost scheduling
test('an absent row keeps independent time evidence on its own view and never borrows a pin', () => {
  const older = match('a', 1);
  const otherView = match('a', 2, { heading: 90 });
  const latest = match('a', 3);
  const peer = match('b', 4);
  const { round, opening } = evidence(latest);
  const person = peer.participants[0];
  if (!person) throw new Error('Missing peer');
  latest.participants.push(person);
  round.answers = [evidence(peer).answer];
  opening.attempts.push(evidence(peer).attempt);
  const records = [older, otherView, latest];
  const [shared] = commonViews(records, ['a', 'b'], 'world', 10);
  expect(shared?.previousByProfile.a).toMatchObject({
    seenAtMs: 3,
    outcome: 'confirmed',
    elapsedMs: 16400,
    pin: null,
    distanceKm: null,
  });
  expect(shared?.previousByProfile.b?.distanceKm).toBe(1842);
  expect(practice(records, { confirmAfterSec: 16, encounters: 3 })[0]?.previousByProfile.a).toEqual(
    shared?.previousByProfile.a,
  );
  const miss = { missOverKm: 500, encounters: 3 };
  expect(practice(records, miss)[0]?.opening.heading).toBe(90);
  expect(selectPanoramas('panorama', miss, records, ['a'], 'world', 10).remaining).toHaveLength(0);
});

// Value: protects=trusted exposure boundary; fails_when=contradictions count as missing answers or recovered pins;
// why_new=optional answer handling; seam=history joins; no_claim=storage migrations
test('unsupported or contradictory evidence cannot qualify or change panorama-wide visits', () => {
  const orphan = match('a', 2);
  evidence(orphan).answer.id = 'unknown-seat';
  const partial = match('a', 3);
  evidence(partial).answer.lat = null;
  const contradiction = match('a', 4);
  evidence(contradiction).opening.attempts = [exposure('seat-4', 'a', 4, true)];
  const mismatch = match('b', 5);
  evidence(mismatch).attempt.profileId = 'a';
  delete evidence(mismatch).round.answers;
  const forged = match('a', 6);
  evidence(forged).answer.ghost = { status: 'hit' };
  const ambiguous = match('a', 7);
  const { round, answer } = evidence(ambiguous);
  round.answers = [answer, { ...answer, distanceKm: 0 }];
  const unsupported = match('a', 8);
  const lost = evidence(unsupported).round;
  delete lost.privateOpening;
  delete lost.answers;
  const invalid = [orphan, partial, contradiction, mismatch, forged, ambiguous, unsupported];
  expect(practice(invalid, {})).toHaveLength(0);
  expect(
    practice([match('a', 1), ...invalid], { encounters: 1 })[0]?.previousByProfile.a?.seenAtMs,
  ).toBe(1);
});

// Value: protects=recovered exposure evidence; fails_when=an invalid pin qualifies as a miss;
// why_new=legacy answers lack display reports; seam=in-memory recovery; no_claim=archive parsing
test('a recovered miss needs a finite pin within geographic bounds', () => {
  const record: HistoryRecord = match('a', 1);
  const { round, answer } = evidence(record);
  delete round.privateOpening;
  round.recovered = { panoId: 'provider-1', countryId: 'RUS', endedAtMs: 1 };
  const misses = () => practice([record], { missOverKm: 500 });
  expect(misses()).toHaveLength(1);
  for (const pin of [
    { lat: 91, lng: 4 },
    { lat: 3, lng: -181 },
    { lat: NaN, lng: 4 },
    { lat: 3, lng: Infinity },
  ]) {
    Object.assign(answer, pin);
    expect(misses()).toHaveLength(0);
  }
});
