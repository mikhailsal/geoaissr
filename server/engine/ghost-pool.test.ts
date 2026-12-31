import { expect, test } from 'bun:test';
import type { PrivateOpening } from '../../shared/opening-view.ts';
import {
  createDefaultSettings,
  MATCH_RECORD_VERSION,
  type MatchRecord,
  type SettingsFile,
} from '../../shared/storage-schemas.ts';
import { ensureRoundCamera } from './camera.ts';
import { revisitTarget } from './dejavu-match.ts';
import { allGhostOptions, planGhostRounds, type GhostBinding } from './ghost-pool.ts';
import { drawGhost } from './ghost-schedule.ts';
import { makeQuotaSummary } from './quota-test-fixture.ts';
import { reduce } from './reduce.ts';
import { createLoadingStateForRound } from './round-loading.ts';
import { createInitialRoomState, type RoomState } from './types.ts';
import { projectView } from './view.ts';

const now = 1000000;
const moving = { mode: 'moving' } as const;
const locked = { mode: 'nmpz' } as const;
const blink = { mode: 'blink', movement: 'stationary', seconds: 3 } as const;

function lobby(profiles = ['a'], settings: Partial<SettingsFile> = {}): RoomState {
  const state = createInitialRoomState({
    matchId: 'new-match',
    fakeMode: false,
    settings: {
      ...createDefaultSettings(),
      map: 'dejavu',
      rounds: 1,
      roundDurationSec: 90,
      pushEnabled: true,
      ...settings,
    },
    quotaSummary: makeQuotaSummary(),
    tunnel: { mode: 'local', status: 'local', inviteUrl: null, changedSinceStart: false },
    availableHarnesses: [],
  });
  state.ghostMode = true;
  for (const [index, profileId] of profiles.entries()) {
    const id = `live-${index}`;
    state.playerOrder.push(id);
    state.players[id] = {
      id,
      profileId,
      secret: 'secret',
      name: 'Same name',
      color: 'p-1',
      connected: true,
      isHost: index === 0,
      isSpectator: false,
      panoLoaded: false,
      answeredRounds: 0,
      totalScore: 0,
      totalDistanceKm: 0,
    };
  }
  return state;
}

interface Past {
  also?: string[];
  when?: number;
  matchId?: string;
  panoId?: string;
  heading?: number;
  fov?: number;
  budget?: number;
  camera?: PrivateOpening['camera'];
  cut?: boolean;
  elapsed?: number | null;
  auto?: boolean;
  lat?: number | null;
}

function participants(profile: string, also: string[]): MatchRecord['participants'] {
  return [profile, ...also].map((profileId) => ({
    id: `old-${profileId}`,
    profileId,
    name: `Past ${profileId}`,
    isAi: false,
    color: 'p-1',
    totalScore: 0,
    rank: 1,
    answeredRounds: 0,
    totalDistanceKm: 0,
  }));
}

/** Only the first participant saw the scene. Co-players are not exposure evidence. */
function game(profile: string, options: Past = {}): MatchRecord {
  const {
    also = [],
    when = 10,
    matchId = `${profile}-${when}`,
    panoId = 'road',
    heading = 0,
    fov = 90,
    budget = 90,
    camera = moving,
    cut = false,
    elapsed = 17000,
    auto,
    lat = 3,
  } = options;
  const id = `old-${profile}`;
  const exposure = { id, profileId: profile, exposedAtMs: when, clockShortened: cut };
  const attempt: PrivateOpening['attempts'][number] =
    lat === null
      ? { ...exposure, outcome: 'no_pin', atTimeout: true }
      : auto !== undefined
        ? { ...exposure, outcome: 'unconfirmed', atTimeout: auto }
        : { ...exposure, outcome: 'confirmed', elapsedMs: elapsed ?? undefined };
  return {
    version: MATCH_RECORD_VERSION,
    matchId,
    map: 'standard',
    region: 'world',
    startedAt: new Date(0).toISOString(),
    endedAt: new Date(when + 91000).toISOString(),
    plannedRounds: 1,
    playedRounds: 1,
    moveEnabled: true,
    participants: participants(profile, also),
    humanVsAi: { visible: false, humansTotal: 0, aiTotal: 0 },
    rounds: [
      {
        roundNumber: 1,
        countryId: 'RUS',
        countryNameRu: 'Россия',
        targetLat: 55.75,
        targetLng: 37.62,
        humanWaitMs: null,
        bots: [],
        privateOpening: {
          panoId,
          heading,
          pitch: 0,
          horizontalFov: fov,
          camera: { ...camera },
          roundDurationSec: budget,
          attempts: [attempt],
        },
        answers: [
          {
            id,
            lat,
            lng: lat === null ? null : 4,
            distanceKm: lat === null ? null : 1842,
            roundScore: 345,
            privateGuessTrail: [{ lat: 15, lng: 14 }],
          },
        ],
      },
    ],
  };
}

function bindings(...ids: string[]) {
  return ids.map((profileId, index) => ({ profileId, id: `seat-${index}` }));
}

function ghostOptions(
  records: readonly MatchRecord[],
  state: RoomState,
  viewerId: string,
  at: number,
  selected: readonly GhostBinding[] = [],
) {
  return allGhostOptions(records, state, at, selected).get(viewerId) ?? [];
}

function first(records: MatchRecord[], state = lobby(), source = 'a') {
  const { plan } = planGhostRounds(records, state, now, bindings(source));
  return plan && drawGhost(plan, state, 1)?.draw.bySeat.get('seat-0');
}

// Value: protects=provider-specific counts and draws; fails_when=scene indexes identify the provider;
// why_new=mixed archives; seam=ghost selection; no_claim=provider availability
test('ghost counts and frozen answers use only the active panorama provider', () => {
  const real = game('a', { lat: 4 });
  const synthetic = game('a', { panoId: 'fake-road', lat: 5 });
  for (const record of [real, synthetic]) {
    const round = record.rounds[0];
    if (!round) throw new Error('Missing round fixture');
    round.fakeSceneIndex = 0;
  }
  const records = [real, synthetic];
  for (const fakeMode of [true, false]) {
    const state = { ...lobby(), fakeMode };
    expect(ghostOptions(records, state, 'live-0', now)[0]?.count).toBe(1);
    expect(first(records, state)?.pin.lat).toBe(fakeMode ? 5 : 4);
    expect(first([fakeMode ? real : synthetic], state)).toBeUndefined();
  }
});

// Value: protects=room-only opt-in; fails_when=saved settings authorize ghosts;
// why_new=shared map identifier; seam=pool entry points; no_claim=settings serialization
test('only the room flag enables ghost choices and draws on Déjà Vu', () => {
  const state = lobby();
  const records = [game('a')];
  expect(state.settings).not.toHaveProperty('ghostMode');
  expect(ghostOptions(records, state, 'live-0', now)[0]?.count).toBe(1);
  expect(first(records, state)).toBeDefined();
  const settings = { ...state.settings, ghostMode: true };
  const ordinary = { ...state, settings, ghostMode: undefined };
  expect(ghostOptions(records, ordinary, 'live-0', now)).toEqual([]);
  expect(first(records, ordinary)).toBeUndefined();
});

// Value: protects=access to self and shared co-players; fails_when=pairwise games or the host authorize a live friend;
// why_new=private ghost choices; seam=synthetic archive and roster; no_claim=token dispatch
test('only one game shared with the full roster authorizes a multiplayer ghost answer', () => {
  const state = lobby(['a', 'b']);
  const records = [
    game('a'),
    game('b'),
    game('friend', { also: ['a'] }),
    game('friend', { also: ['b'] }),
  ];
  expect(ghostOptions(records, state, 'live-0', now)).toEqual([
    { profileId: 'a', name: 'Same name', count: 0, self: true },
  ]);
  expect(first(records, state, 'friend')).toBeUndefined();
  expect(first(records, state)).toBeUndefined();
  expect(first(records, lobby())).toBeDefined();
  records.push(game('friend', { also: ['a', 'b'], when: 5, lat: 21 }));
  records.push(game('b', { also: ['a'], when: 6 }));
  const choices = allGhostOptions(records, state, now);
  expect(choices.get('live-0')).toEqual([
    { profileId: 'a', name: 'Same name', count: 0, self: true },
    { profileId: 'friend', name: 'Past friend', count: 1, self: false },
  ]);
  expect(choices.get('live-1')).toEqual([
    { profileId: 'b', name: 'Same name', count: 1, self: true },
  ]);
  expect(first(records, state, 'friend')?.pin.lat).toBe(21);
  expect(ghostOptions(records, state, 'unknown', now)).toEqual([]);
  expect(
    ghostOptions(records, state, 'live-0', now, bindings('friend')).map((o) => o.profileId),
  ).toEqual(['a']);
  expect(planGhostRounds(records, state, now, bindings('friend', 'friend')).plan).toBeUndefined();
  expect(planGhostRounds(records, state, now, []).plan).toBeUndefined();
  expect(first(records, lobby(['a', 'a']))).toBeUndefined();
});

// Value: protects=stable human identity and exposed final pins; fails_when=an AI, ghost, seat mismatch or private trail replaces an answer;
// why_new=ghost replay; seam=archived seats; no_claim=websocket authentication
test('exclude non-humans, mismatched participants, unexposed live players and drafts', () => {
  const live = game('a');
  const ghost = game('b', { also: ['a'] });
  const participant = ghost.participants[0];
  const answer = ghost.rounds[0]?.answers?.[0];
  if (!participant || !answer) throw new Error('Incomplete fixture');
  expect(first([ghost], lobby(), 'b')).toBeUndefined();
  participant.isAi = true;
  expect(first([live, ghost], lobby(), 'b')).toBeUndefined();
  participant.isAi = false;
  participant.isGhost = true;
  expect(first([live, ghost], lobby(), 'b')).toBeUndefined();
  delete participant.isGhost;
  answer.ghost = { status: 'hit' };
  expect(first([live, ghost], lobby(), 'b')).toBeUndefined();
  delete answer.ghost;
  answer.id = 'wrong';
  expect(first([live, ghost], lobby(), 'b')).toBeUndefined();
  expect(first([game('a', { lat: null })])).toBeUndefined();
  expect(first([game('a', { when: now })])).toBeUndefined();
});

// Value: protects=verified source budget and timing; fails_when=a cut clock, late confirmation or early automatic pin pushes;
// why_new=per-attempt qualification; seam=server evidence; no_claim=live timer behavior
test('require an uncut allowance even with push off and never invent a missing confirmation', () => {
  const off = lobby(['a'], { pushEnabled: false });
  const untimed = game('a', { elapsed: null });
  expect(first([untimed])).toBeUndefined();
  expect(first([untimed], off)).toEqual({
    pin: { lat: 3, lng: 4 },
    camera: moving,
    outcome: 'confirmed',
  });
  expect(first([game('a', { auto: false })])).toBeUndefined();
  expect(first([game('a', { auto: false })], off)).toEqual({
    pin: { lat: 3, lng: 4 },
    camera: moving,
  });
  expect(first([game('a', { auto: true })])).toEqual({
    pin: { lat: 3, lng: 4 },
    camera: moving,
    outcome: 'automatic',
  });
  expect(first([game('a', { elapsed: 0 })])?.elapsedMs).toBe(0);
  expect(first([game('a', { elapsed: 89999 })])?.elapsedMs).toBe(89999);
  expect(first([game('a', { elapsed: 90000 })])).toBeUndefined();
  const unknown = game('a');
  const evidence = unknown.rounds[0]?.privateOpening;
  if (!evidence) throw new Error('Incomplete fixture');
  Reflect.deleteProperty(evidence, 'roundDurationSec');
  const missingCut = game('a');
  const attempt = missingCut.rounds[0]?.privateOpening?.attempts[0];
  if (!attempt) throw new Error('Incomplete fixture');
  Reflect.deleteProperty(attempt, 'clockShortened');
  const invalid = [
    unknown,
    missingCut,
    game('a', { budget: 120 }),
    game('a', { cut: true }),
    game('a', { auto: true, cut: true }),
  ];
  expect(first(invalid)).toBeUndefined();
  expect(first(invalid, off)).toBeUndefined();
});

// Value: protects=unknown legacy fields; fails_when=an unspecified answer becomes automatic or an unknown camera qualifies;
// why_new=push-off path; seam=incomplete evidence; no_claim=legacy schema recovery
test('push-off accepts unknown timing, never unknown camera conditions', () => {
  const record = game('a');
  const opening = record.rounds[0]?.privateOpening;
  const attempt = opening?.attempts[0];
  if (!opening || !attempt) throw new Error('Incomplete fixture');
  Reflect.deleteProperty(attempt, 'outcome');
  const state = lobby(['a'], { pushEnabled: false });
  expect(first([record])).toBeUndefined();
  expect(first([record], state)).toEqual({ pin: { lat: 3, lng: 4 }, camera: moving });
  Reflect.deleteProperty(opening, 'camera');
  expect(first([record], state)).toBeUndefined();
});

// Value: protects=matching views and actual camera; fails_when=a nearby FOV, region, Blink setting or cross-mode answer passes;
// why_new=stricter than ordinary Déjà Vu; seam=actual opening; no_claim=Street View rendering
test('live players can cross modes but each ghost must match the actual viewing rules', () => {
  const state = lobby(['a'], { cameraModes: ['blink'], blinkSeconds: 3, blinkMoveEnabled: false });
  const live = game('a', { camera: locked, heading: 359.99 });
  const friend = (options: Past) => game('b', { also: ['a'], camera: blink, ...options });
  const games = [live, friend({ fov: 90.04 })];
  expect(first(games, state, 'b')?.camera).toEqual(blink);
  expect(
    first(games, { ...state, settings: { ...state.settings, region: 'country:FRA' } }, 'b'),
  ).toBeUndefined();
  const invalid = [
    friend({ camera: moving }),
    friend({ camera: { ...blink, movement: 'nmpz' } }),
    friend({ camera: { ...blink, seconds: 5 } }),
    friend({ fov: 90.06 }),
    friend({ heading: 2 }),
  ];
  expect(first([live, ...invalid], state, 'b')).toBeUndefined();
});

// Value: protects=most recent eligible attempt and detached draw; fails_when=archive order, score or later edits choose a different answer;
// why_new=ghost history cutoff; seam=frozen plan; no_claim=live persistence
test('choose latest eligible, break ties by match ID and round, freeze no previous pin or source metadata', () => {
  const state = lobby();
  const gameA = game('a', { when: 50, matchId: 'a', lat: 5 });
  const later = game('a', { when: 50, lat: 8, elapsed: 16321 }).rounds[0];
  const answer = later?.answers?.[0];
  if (!later?.privateOpening || !answer) throw new Error('Incomplete fixture');
  later.roundNumber = 2;
  answer.roundScore = 0;
  gameA.rounds.push(later);
  gameA.playedRounds = 2;
  const games = [
    game('a', { when: 50, matchId: 'z' }),
    gameA,
    game('a', { when: 6 }),
    game('a', { when: 80, cut: true }),
  ];
  expect(first([...games].reverse())?.pin.lat).toBe(8);
  const { plan } = planGhostRounds(games, state, now, bindings('a'));
  if (!plan) throw new Error('Expected a reservation');
  answer.lat = 44;
  if (!later.privateOpening.camera) throw new Error('Missing camera fixture');
  later.privateOpening.camera.mode = 'nmpz';
  const draw = drawGhost(plan, state, 1)?.draw;
  expect(draw?.candidate.previousByProfile).toEqual({});
  expect(draw?.bySeat.get('seat-0')).toEqual({
    pin: { lat: 8, lng: 4 },
    camera: moving,
    outcome: 'confirmed',
    elapsedMs: 16321,
  });
});

// Value: protects=multi-ghost intersection and deduplication order; fails_when=the newest view eliminates a compatible older view;
// why_new=ghost-specific pool; seam=archived exposures; no_claim=real panorama availability
test('intersect every ghost by view before deduplicating panorama IDs', () => {
  const state = lobby();
  const records = [
    game('a', { heading: 10, when: 20 }),
    game('a', { heading: 20, when: 30 }),
    game('a', { panoId: 'other' }),
    game('b', { heading: 10, also: ['a'], lat: 12 }),
    game('c', { heading: 20, also: ['a'], lat: 18 }),
    game('c', { panoId: 'other', also: ['a'] }),
  ];
  const count = () =>
    ghostOptions(records, state, 'live-0', now, bindings('b')).find((o) => o.profileId === 'c')
      ?.count;
  expect(count()).toBe(0);
  expect(planGhostRounds(records, state, now, bindings('b', 'c')).plan).toBeUndefined();
  records.push(game('c', { heading: 10, also: ['a'], lat: 22 }));
  expect(count()).toBe(1);
  const { plan } = planGhostRounds(records, state, now, bindings('b', 'c'));
  if (!plan) throw new Error('Expected a shared view');
  const draw = drawGhost(plan, state, 1)?.draw;
  expect(draw?.candidate.opening.heading).toBe(10);
  expect(draw?.bySeat.get('seat-0')?.pin.lat).toBe(12);
  expect(draw?.bySeat.get('seat-1')?.pin.lat).toBe(22);
});

// Value: protects=fixed schedule matching; fails_when=a greedy choice strands a later slot or a union count permits an impossible game;
// why_new=mixed-mode historical replay; seam=planned slots; no_claim=shuffle distribution
test('reserve constrained slots and reject shortages even with enough distinct panoramas', () => {
  const state = lobby(['a'], { rounds: 2, cameraModes: ['moving', 'nmpz'] });
  const records = [game('a'), game('a', { camera: locked }), game('a', { panoId: 'spare' })];
  const { plan, count } = planGhostRounds(records, state, now, bindings('a'));
  expect(count).toBe(2);
  if (!plan) throw new Error('A two-slot assignment exists');
  const firstDraw = drawGhost(plan, state, 1);
  if (!firstDraw) throw new Error('Missing first slot');
  expect(firstDraw.draw.candidate.panoId).toBe('spare');
  expect(drawGhost(firstDraw.plan, state, 2)?.draw.candidate.panoId).toBe('road');
  expect(drawGhost(firstDraw.plan, state, 1)).toBeUndefined();
  const impossible = lobby(['a'], { rounds: 4, cameraModes: ['moving', 'nmpz'] });
  const shortage = planGhostRounds(
    [...records, game('a', { panoId: 'extra' }), game('a', { panoId: 'more' })],
    impossible,
    now,
    bindings('a'),
  );
  expect(shortage.count).toBe(4);
  expect(shortage.plan).toBeUndefined();
});

// Value: protects=retry matching and the frozen shuffle; fails_when=a missing scene consumes a camera or reappears;
// why_new=exact mixed schedule; seam=draw reservation; no_claim=network retry policy
test('an unavailable scene is consumed, then the same shuffled camera is rematched', () => {
  const state = lobby(['a'], { rounds: 2, cameraShuffle: true, cameraModes: ['moving', 'nmpz'] });
  state.cameraSchedule = ['nmpz', 'moving'];
  const records = [
    game('a'),
    game('a', { panoId: 'x', camera: locked }),
    game('a', { panoId: 'y', camera: locked }),
  ];
  const { plan } = planGhostRounds(records, state, now, bindings('a'));
  if (!plan) throw new Error('Expected reservations');
  const lost = drawGhost(plan, state, 1);
  if (!lost) throw new Error('Missing first slot');
  const retry = drawGhost(lost.plan, state, 1);
  if (!retry) throw new Error('Missing substitute');
  expect(retry.draw.candidate.panoId).not.toBe(lost.draw.candidate.panoId);
  expect(retry.draw.bySeat.get('seat-0')?.camera).toEqual(locked);
  expect(drawGhost(retry.plan, state, 2)?.draw.candidate.panoId).toBe('road');
  expect(drawGhost(retry.plan, state, 1)).toBeUndefined();
});

function loading(state: RoomState, records: MatchRecord[]) {
  const { plan } = planGhostRounds(records, state, now, bindings('a'));
  if (!plan) throw new Error('Expected a full schedule');
  return createLoadingStateForRound(
    {
      ...state,
      ghostPlan: plan,
      ghosts: [{ id: 'seat-0', name: 'Replay', color: 'p-2', isGhost: true }],
      dejavu: { profiles: plan.profiles, remaining: [] },
    },
    1,
    now,
  ).nextState;
}

function unavailable(state: RoomState, at: number) {
  const { matchId, gen, roundNumber } = state;
  return reduce(state, { type: 'revisit_unavailable', matchId, gen, roundNumber }, at).state;
}

function playAndAdvance(state: RoomState, at: number) {
  const { matchId, gen, roundNumber } = state;
  const pending = state.dejavu?.pending;
  if (!pending) throw new Error('Missing reservation');
  const target = {
    ...revisitTarget(pending),
    map: state.settings.map,
    region: state.settings.region,
  };
  const playerId = 'live-0';
  state = reduce(state, { type: 'round_prepared', matchId, gen, roundNumber, target }, at).state;
  state = reduce(state, { type: 'pano_loaded', playerId, roundNumber }, at + 1).state;
  state = reduce(state, { type: 'countdown_done', matchId, gen }, at + 5000).state;
  state = reduce(
    state,
    { type: 'submit_guess', playerId, roundNumber, lat: 1, lng: 2 },
    at + 10000,
  ).state;
  const delayed = state.settings.pauseEveryRounds !== 1;
  const entries = projectView(state, playerId).results?.entries;
  expect(entries?.some((entry) => entry.isGhost)).toBe(!delayed);
  return delayed
    ? reduce(state, { type: 'deadline_tick', kind: 'results', matchId, gen: state.gen }, at + 15000)
        .state
    : reduce(state, { type: 'next_round', playerId, roundNumber }, at + 15000).state;
}

// Value: protects=partial fixed matches; fails_when=a miss drops playable rounds or leaks a preview;
// why_new=full reservations at launch only; seam=provider miss and results events; no_claim=provider uptime
for (const [pauseEveryRounds, lostRound] of [
  [1, 1],
  [5, 3],
] as const) {
  test(`missing round ${lostRound} of five still plays four views with pause ${pauseEveryRounds}`, () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const records = ids.map((panoId) => game('a', { panoId, matchId: panoId }));
    const room = lobby(['a'], { rounds: 5, pauseEveryRounds });
    expect(planGhostRounds(records.slice(1), room, now, bindings('a')).plan).toBeUndefined();
    let state = loading(room, records);
    const requested = new Set<string | undefined>();
    for (let round = 1; round <= 4; round++) {
      const at = now + round * 20000;
      if (round === lostRound) {
        requested.add(state.dejavu?.pending?.panoId);
        state = unavailable(state, at);
      }
      expect(state.phase).toBe('ROUND_LOADING');
      expect(state.roundNumber).toBe(round);
      requested.add(state.dejavu?.pending?.panoId);
      state = playAndAdvance(state, at + 1);
    }
    expect(requested).toEqual(new Set(ids));
    expect(state.phase).toBe('FINAL');
    const final = projectView(state, 'live-0').final;
    expect(final?.completed).toBe(false);
    expect(final?.rounds).toHaveLength(4);
    expect(final?.rounds.every((round) => round.entries.some((entry) => entry.isGhost))).toBe(true);
  });
}

// Value: protects=longest mixed prefix; fails_when=a retry strands a constrained slot or skips a camera;
// why_new=shared panorama across modes; seam=loading retry; no_claim=shuffle distribution
test('a lost moving view leaves three playable slots by reserving the shared view for moving', () => {
  const room = lobby(['a'], { rounds: 4, cameraModes: ['moving', 'nmpz'] });
  const state = loading(room, [
    game('a', { panoId: 'x' }),
    game('a', { panoId: 'y' }),
    game('a', { panoId: 'shared' }),
    game('a', { panoId: 'shared', camera: locked }),
    game('a', { panoId: 'locked', camera: locked }),
  ]);
  const retry = unavailable(state, now + 1);
  expect(retry.ghostDraw?.bySeat.get('seat-0')?.camera).toEqual(moving);
  expect(retry.ghostPlan?.reserved[0]?.candidate.panoId).toBe('locked');
  expect(retry.ghostPlan?.reserved.map((draw) => draw.bySeat.get('seat-0')?.camera)).toEqual([
    locked,
    moving,
  ]);
  const used = [state.ghostDraw, retry.ghostDraw, ...(retry.ghostPlan?.reserved ?? [])];
  expect(new Set(used.map((draw) => draw?.candidate.panoId))).toEqual(
    new Set(['x', 'y', 'shared', 'locked']),
  );
});

// Value: protects=dynamic first-slot validation and exhaustion; fails_when=an unavailable mode repeats or silently switches;
// why_new=score and HP ghost play; seam=dynamic camera cycle; no_claim=match finish orchestration
test('open-ended play requires the actual first camera, not a full schedule, and never repeats', () => {
  const state = lobby(['a'], { winCondition: 'score', cameraModes: ['moving', 'nmpz'] });
  const records = [game('a', { camera: locked })];
  expect(planGhostRounds(records, state, now, bindings('a')).plan).toBeUndefined();
  records.push(game('a'));
  const { plan } = planGhostRounds(records, state, now, bindings('a'));
  if (!plan) throw new Error('Only the first slot is required');
  const firstDraw = drawGhost(plan, state, 1);
  if (!firstDraw) throw new Error('Missing first slot');
  expect(drawGhost(firstDraw.plan, ensureRoundCamera(state, 2), 2)).toBeUndefined();
});

// Value: protects=Ghost availability; fails_when=an answerless exposure qualifies the table for a replay;
// why_new=ordinary Déjà Vu accepts missing answer rows; seam=Ghost eligibility; no_claim=lobby UI
test('a verified display alone still cannot authorize a Ghost replay', () => {
  const live = game('a');
  const source = game('b', { also: ['a'] });
  const round = live.rounds[0];
  if (!round) throw new Error('Missing live round');
  expect(first([live, source], lobby(), 'b')).toBeDefined();
  delete round.answers;
  expect(first([live, source], lobby(), 'b')).toBeUndefined();
});
