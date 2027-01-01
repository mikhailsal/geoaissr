import { expect, test } from 'bun:test';
import type { Previous } from '../../shared/dejavu.ts';
import { matchRecordSchema } from '../../shared/storage-schemas.ts';
import { matchOutcome } from '../storage/match-outcome.ts';
import { checkValue } from '../storage/preflight-schemas.ts';
import { getStatisticsMatch } from '../storage/statistics.ts';
import { matchKey } from '../storage/statistics-sample.ts';
import { finishExhausted, handlePlayAgain } from './final.ts';
import { handlePlayerJoinOrReclaim } from './lobby.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { buildMatchRecord, finishActiveRoundToResults } from './results.ts';
import type { PlayerState, RoomState } from './types.ts';
import { projectView } from './view.ts';

const previousPin = { lat: 17.12345, lng: 38 };
const prior: Previous = {
  seenAtMs: 901,
  pin: previousPin,
  distanceKm: 1842,
  camera: { mode: 'blink', seconds: 3, movement: 'stationary' },
  outcome: 'confirmed',
  elapsedMs: 16400,
};
const missing: Previous = { seenAtMs: 800, pin: null, distanceKm: null, outcome: 'none' };
const draft = { lat: 3.94321, lng: 26 };
const pin = { lat: 55, lng: 37 };

function seat(id: string, isHost: boolean): PlayerState {
  return {
    id,
    profileId: `profile-${id}`,
    name: 'Саша',
    secret: 'secret',
    color: isHost ? 'p-1' : 'p-2',
    isHost,
    connected: true,
    isSpectator: false,
    panoLoaded: true,
    totalScore: 0,
    answeredRounds: 0,
    totalDistanceKm: 0,
  };
}

function active(pauseEveryRounds: number, previousRound?: RoomState): RoomState {
  const roundNumber = (previousRound?.roundNumber ?? 0) + 1;
  const opening = { heading: 137, pitch: 0, horizontalFov: 90 };
  const target = { ...makeTarget(roundNumber), opening, map: 'dejavu' as const };
  const previousByProfile = {
    'profile-h': { ...prior, pin: { ...previousPin }, sourceMatchId: 'never-send' },
    'profile-g': missing,
    'profile-other': { ...prior, seenAtMs: 87654321 },
  };
  const start = 10_000 * roundNumber;
  return makeRoom({
    matchStartedAt: new Date(1000).toISOString(),
    settings: makeSettings({ map: 'dejavu', rounds: 3, pauseEveryRounds }),
    phase: 'ROUND_ACTIVE',
    playerOrder: ['h', 'g'],
    players: previousRound?.players ?? { h: seat('h', true), g: seat('g', false) },
    playedRounds: previousRound?.playedRounds ?? [],
    roundNumber,
    dejavu: {
      profiles: { h: 'profile-h', g: 'profile-g' },
      remaining: [],
      pending: { ...target, key: 'private-key', previousByProfile },
    },
    loadingOrActive: {
      roundNumber,
      startedLoadingAt: start - 5000,
      startImagesReady: true,
      startImagesReadyAt: start - 3000,
      countdownStartsAt: start - 3000,
      target,
      roundStartedAt: start,
      roundDeadlineAt: start + 90_000,
      endsAt: start + 90_000,
      allHumansConfirmedAt: null,
      humanGuesses: {
        h: {
          pin,
          trail: [draft, pin],
          confirmed: true,
          confirmedAt: start + 500,
          clockShortened: false,
          exposure: { profileId: 'profile-h', exposedAtMs: start + 30 },
        },
        g: { pin: null, confirmed: false, confirmedAt: null },
      },
      bots: {},
    },
  });
}

function score(state: RoomState) {
  return finishActiveRoundToResults(state, state.roundNumber * 10_000 + 1000, 'timeout').state;
}

function expectHidden(state: RoomState) {
  for (const id of ['h', 'g']) {
    const json = JSON.stringify(projectView(state, id, 10_100));
    expect(json).not.toMatch(
      /"previous"|seenAtMs|17\.12345|private-key|previousByProfile|privateOpening|never-send/,
    );
  }
}

// Value: protects=delayed reveal; fails_when=reconnect or a suspended preview publishes a prior answer; no_claim=network transport.
test('active and waiting previews hide comparisons until the block boundary', () => {
  const playing = active(2);
  expectHidden(playing);
  const preview = score(playing);
  expectHidden(preview);
  if (!preview.results) throw new Error('Expected a results preview');
  const waiting = {
    ...preview,
    results: { ...preview.results, autoAdvance: false, awaitingPlayers: true },
  };
  expectHidden(waiting);
  const reconnected = handlePlayerJoinOrReclaim(waiting, {
    kind: 'reconnect',
    playerId: 'g',
    profileId: 'profile-g',
    isHost: false,
  });
  expectHidden(reconnected.state);
  const next = active(2, preview);
  expectHidden(next);
  const block = score(next);
  for (const id of ['h', 'g']) {
    const view = projectView(block, id);
    expect(view.results?.block?.rounds).toHaveLength(2);
    for (const round of view.results?.block?.rounds ?? []) {
      expect(round.entries.find((entry) => entry.id === 'h')?.previous).toEqual(prior);
      expect(round.entries.find((entry) => entry.id === 'g')?.previous).toEqual(missing);
    }
    expect(JSON.stringify(view)).not.toMatch(/private-key|previousByProfile|87654321|never-send/);
  }
});

// Value: protects=automatic reveal; fails_when=five-second results defer comparisons to final; no_claim=timer scheduling.
test('automatic results reveal comparisons immediately even when advancement pauses', () => {
  const playing = active(0);
  expectHidden(playing);
  const scored = score(playing);
  const { results } = scored;
  if (!results) throw new Error('Expected automatic results');
  expect(results.autoAdvance).toBe(true);
  const paused = { ...results, autoAdvance: false, pausedForInactivity: true };
  for (const state of [scored, { ...scored, results: paused }]) {
    const view = projectView(state, 'g').results;
    expect(view?.block).toBeUndefined();
    expect(view?.entries.find((entry) => entry.id === 'h')?.previous).toEqual(prior);
    expect(view?.entries.find((entry) => entry.id === 'g')?.previous).toEqual(missing);
  }
});

// Value: protects=profile join and freeze; fails_when=wrong seat scores a comparison or a later write mutates it; no_claim=pool selection.
test('ordinary reveal freezes only this playing profile’s public attempt without changing score', () => {
  const playing = active(1);
  const scored = score(playing);
  const baseline = score({ ...playing, dejavu: undefined });
  const original = playing.dejavu?.pending?.previousByProfile['profile-h']?.pin;
  if (!original) throw new Error('Expected a previous pin');
  original.lat = -80;
  const results = projectView(scored, 'g').results;
  expect(results?.entries.find((entry) => entry.id === 'h')?.previous).toEqual(prior);
  expect(results?.entries.find((entry) => entry.id === 'g')?.previous).toEqual(missing);
  expect(scored.players).toEqual(baseline.players);
  const swapped = active(1);
  swapped.players['h'] = { ...seat('h', true), profileId: 'profile-other' };
  expect(score(swapped).playedRounds[0]?.entriesByParticipant['h']?.previous).toBeUndefined();
});

// Value: protects=truncated block; fails_when=stopped leader wins, retained guest loses replay or sees host drafts; no_claim=provider errors.
test('exhaustion reveals only played rounds including retained final and archive', () => {
  const preview = score(active(3));
  expectHidden(preview);
  const { state: final, effects } = finishExhausted(active(3, preview), 20_000);
  const saved = effects.find((effect) => effect.type === 'append_match_record');
  if (!saved) throw new Error('Expected interrupted match record');
  const { stopReason } = final;
  expect(stopReason).toContain('without a winner');
  const host = projectView(final, 'h').final;
  expect(host?.rounds).toHaveLength(1);
  expect(host?.rounds[0]?.entries.find((entry) => entry.id === 'h')?.guessTrail).toEqual([
    draft,
    pin,
  ]);
  const lobby = handlePlayAgain(
    final,
    { type: 'play_again', playerId: 'h', gen: final.gen },
    21_000,
  ).state;
  for (const state of [final, lobby]) {
    const guest = projectView(state, 'g').final;
    expect(guest?.stopReason).toBe(stopReason);
    expect(guest?.completed).toBe(false);
    expect(guest?.rounds[0]?.entries.find((entry) => entry.id === 'h')?.previous).toEqual(prior);
    expect(JSON.stringify(guest)).not.toMatch(/3\.94321|privateOpening|profile-h|never-send/);
  }
  const raw: unknown = JSON.parse(JSON.stringify(buildMatchRecord(saved.match, saved.endedAt)));
  expect(checkValue('matches', raw)).toBe(true);
  const record = matchRecordSchema.parse(raw);
  expect(record.rounds[0]).toMatchObject({ countryId: 'RUS', fakeSceneIndex: 0 });
  expect(matchOutcome(record).replayLeader).toBeUndefined();
  const future = buildMatchRecord(score(active(1)), 50_000);
  for (const answer of future.rounds[0]?.answers ?? []) answer.previous = missing;
  const detail = getStatisticsMatch([record, future], 'profile-g', matchKey(record));
  expect(detail?.stopReason).toBe(stopReason);
  expect(detail?.rounds).toHaveLength(1);
  expect(detail?.rounds[0]?.answers.find((answer) => answer.id === 'h')?.previous).toEqual(prior);
  expect(JSON.stringify(detail)).not.toMatch(/3\.94321|privateOpening|profile-h|never-send/);
});
