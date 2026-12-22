import { expect, test } from 'bun:test';
import type { LobbySettingsPatch } from '../../shared/protocol.ts';
import {
  createDefaultSettings,
  matchRecordSchema,
  type SettingsFile,
} from '../../shared/storage-schemas.ts';
import { buildQuotaMetric } from '../storage/quota.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord } from './results.ts';
import { createInitialRoomState, type RoomState } from './types.ts';
import { projectView } from './view.ts';

const MATCH_ID = 'm-growth';

function makeRoom(settings: Partial<SettingsFile>, withBot = true): RoomState {
  const room = createInitialRoomState({
    matchId: MATCH_ID,
    fakeMode: false,
    settings: { ...createDefaultSettings(), roundDurationSec: 90, ...settings },
    quotaSummary: {
      metrics: {
        static: buildQuotaMetric(0, 8000),
        pano: buildQuotaMetric(0, 4000),
        map: buildQuotaMetric(0, 8000),
      },
      staticUsed: 0,
      staticCeiling: 8000,
      staticWorstCase: 10,
      panoUsed: 0,
      panoCeiling: 4000,
      panoWorstCase: 2,
      mapUsed: 0,
      mapCeiling: 8000,
      mapWorstCase: 2,
      needsResetConfirm: false,
      sufficient: true,
    },
    tunnel: { mode: 'local', status: 'local', inviteUrl: null, changedSinceStart: false },
    availableHarnesses: [
      { id: 'claude', available: true, readsOwnerFiles: false, models: ['haiku', 'sonnet'] },
    ],
  });
  const joined = reduce(
    room,
    { type: 'player_join', playerId: 'h', secret: 's', name: 'Хост', color: 'p-1', isHost: true },
    100,
  ).state;
  if (!withBot) return joined;
  return reduce(joined, { type: 'add_bot', playerId: 'h' }, 110).state;
}

/** Plays one round with guesses on the latitude of Moscow. */
function playRound(
  state: RoomState,
  roundNumber: number,
  lng: number,
  at: number,
  botLng = lng,
): RoomState {
  const target = {
    panoId: `pano-${roundNumber}`,
    lat: 55.75,
    lng: 37.61,
    countryId: 'RUS',
    countryNameRu: 'Россия',
    map: 'standard' as const,
    region: 'world' as const,
    fakeSceneIndex: roundNumber - 1,
  };
  let s = reduce(
    state,
    { type: 'round_prepared', matchId: MATCH_ID, gen: state.gen, roundNumber, target },
    at,
  ).state;
  s = reduce(s, { type: 'pano_loaded', playerId: 'h', roundNumber }, at + 100).state;
  s = reduce(s, { type: 'countdown_done', matchId: MATCH_ID, gen: s.gen }, at + 9_000).state;
  const botId = s.settings.bots[0]?.id;
  if (botId) {
    const round = { matchId: MATCH_ID, gen: s.gen, roundNumber, botId };
    const guess = { lat: 55.75, lng: botLng, explanation: 'Берёзы' };
    s = reduce(s, { type: 'bot_guess_recorded', ...round, guess }, at + 10_000).state;
    s = reduce(
      s,
      { type: 'bot_finished', ...round, aborted: false, reason: 'done' },
      at + 11_000,
    ).state;
  }
  return reduce(
    s,
    { type: 'submit_guess', playerId: 'h', roundNumber, lat: 55.75, lng },
    at + 12_000,
  ).state;
}

test('human-only results hide the comparison after a scored round', () => {
  const room = makeRoom(
    { rounds: 1, countryBonusEnabled: false, roundGrowthEnabled: false },
    false,
  );
  const started = reduce(room, { type: 'start_match', playerId: 'h' }, 1000).state;
  const scored = playRound(started, 1, 42.93, 2000);
  expect(scored.results?.humanVsAi).toMatchObject({ visible: false, humansRound: 4000 });
  const final = reduce(scored, { type: 'next_round', playerId: 'h', roundNumber: 1 }, 20_000).state;
  expect(projectView(final, 'h').final?.humanVsAi).toEqual({
    visible: false,
    humansTotal: 4000,
    aiTotal: 0,
  });
});

test('mixed results show the sum of round means, not the match average', () => {
  const room = makeRoom({ rounds: 2, countryBonusEnabled: false, roundGrowthEnabled: false });
  const started = reduce(room, { type: 'start_match', playerId: 'h' }, 1000).state;
  const first = playRound(started, 1, 42.93, 2000, 49.802);
  expect(first.results?.humanVsAi).toMatchObject({ humansRound: 4000, aiRound: 3000 });
  const next = reduce(first, { type: 'next_round', playerId: 'h', roundNumber: 1 }, 20_000).state;
  const second = playRound(next, 2, 59.545, 21_000, 42.93);
  expect(second.results?.humanVsAi).toMatchObject({ humansRound: 2000, aiRound: 4000 });
  const final = reduce(second, { type: 'next_round', playerId: 'h', roundNumber: 2 }, 40_000).state;
  const expected = { visible: true, humansTotal: 6000, aiTotal: 7000 };
  expect(projectView(final, 'h').final?.humanVsAi).toEqual(expected);
  expect(buildMatchRecord(final, 41_000).humanVsAi).toEqual(expected);
});

// Value: protects=later rounds pay humans and bots the grown score, the country cap grows with the
// round and the «за страну» line shows only the country part; fails_when=growth skips bots, scales
// round 1, leaves the cap at its lobby value, or counts the growth as country bonus in the results,
// the final replay or the archive; why_new=round growth is a new setting; seam=reduce → view →
// match record; no_claim=the lobby inputs and the round tag (web)
test('a growing match pays later rounds more and grows the country cap with them', () => {
  let s = makeRoom({
    rounds: 3,
    roundGrowthEnabled: true,
    roundGrowthPercent: 10,
    roundGrowthStartRound: 2,
    countryBonusEnabled: true,
    countryMultiplier: 1.3,
    countryScoreCap: 4000,
  });
  s = reduce(s, { type: 'start_match', playerId: 'h' }, 1_000).state;
  // lng 59.545 is 2000 base points inside Russia; lng 49 is 3102 and hits the 4000 cap at ×1.3.
  const plan = [
    { lng: 59.545, score: 2600, base: 2000 },
    { lng: 59.545, score: 2860, base: 2200 },
    { lng: 49, score: 4840, base: 3753 },
  ];
  const botId = s.settings.bots[0]?.id ?? '';
  for (const [i, row] of plan.entries()) {
    const roundNumber = i + 1;
    if (roundNumber > 1) {
      s = reduce(
        s,
        { type: 'next_round', playerId: 'h', roundNumber: i },
        roundNumber * 20_000,
      ).state;
    }
    s = playRound(s, roundNumber, row.lng, roundNumber * 20_000 + 1_000);
    const entries = s.results?.entries ?? [];
    for (const id of ['h', botId]) {
      expect(entries.find((e) => e.id === id)).toMatchObject({
        roundScore: row.score,
        countryBonusPoints: row.score - row.base,
      });
    }
  }
  expect(s.results?.entries.find((e) => e.id === 'h')?.totalScore).toBe(10_300);
  expect(s.results?.entries.find((e) => e.id === botId)?.totalScore).toBe(10_300);

  const view = projectView(s, 'h');
  expect(view).toMatchObject({ roundGrowthEnabled: true, roundGrowthPercent: 10 });
  const final = reduce(s, { type: 'next_round', playerId: 'h', roundNumber: 3 }, 90_000).state;
  const replay = projectView(final, 'h').final;
  expect(replay?.rounds.map((r) => r.entries.find((e) => e.id === 'h')?.roundScore)).toEqual([
    2600, 2860, 4840,
  ]);
  const archived = matchRecordSchema.parse(buildMatchRecord(final, 91_000));
  expect(archived.roundGrowth).toEqual({
    roundGrowthEnabled: true,
    roundGrowthPercent: 10,
    roundGrowthStartRound: 2,
  });
  expect(archived.participants.find((p) => p.id === 'h')?.totalScore).toBe(10_300);
  const answersOf = (id: string) => archived.rounds.map((r) => r.answers?.find((a) => a.id === id));
  expect(answersOf('h').map((a) => a?.countryBonusPoints)).toEqual([600, 660, 1087]);
  // Statistics subtract these: 2600, 2600 and 4000 points before growth.
  expect(answersOf('h').map((a) => a?.growthPoints)).toEqual([undefined, 260, 840]);
  expect(answersOf(botId).map((a) => a?.countryBonusPoints)).toEqual([600, 660, 1087]);
  expect(answersOf(botId).map((a) => a?.growthPoints)).toEqual([undefined, 260, 840]);
});

// Value: protects=the host's growth settings are saved and reach every player's view; fails_when=
// the lobby patch drops a growth field or the view leaves it out; why_new=round growth is a new
// setting; seam=reduce → view; no_claim=the websocket schema (protocol.test.ts)
test('the lobby saves the round growth settings and shows them to every player', () => {
  const s = makeRoom({});
  const patch = { roundGrowthEnabled: true, roundGrowthPercent: 7, roundGrowthStartRound: 5 };
  const out = reduce(s, { type: 'update_lobby', playerId: 'h', patch }, 200);
  expect(out.ack).toBe('ok');
  expect(out.state.settings).toMatchObject(patch);
  expect(out.effects).toEqual([{ type: 'save_settings', settings: out.state.settings }]);
  expect(projectView(out.state, 'h')).toMatchObject(patch);
});

// Value: protects=growth never starts after the last round: a typed start past it moves to the
// last round, fewer rounds pull the start along, the host reads why, and a one-round match keeps
// the earliest start without a false «last round» notice; fails_when=the lobby stores a start no
// round reaches or tells the host round 2 is the last of a one-round match; why_new=the owner asked
// to forbid growth in rounds that do not exist; seam=reduce; no_claim=the lobby field's own warning
test('the growth start never passes the last round of the match', () => {
  const s = makeRoom({ rounds: 5, roundGrowthEnabled: true, roundGrowthStartRound: 3 });
  const lobby = (state: RoomState, patch: LobbySettingsPatch) =>
    reduce(state, { type: 'update_lobby', playerId: 'h', patch }, 200).state;
  const typed = lobby(s, { roundGrowthStartRound: 9 });
  expect(typed.settings.roundGrowthStartRound).toBe(5);
  expect(typed.settingsNotice).toBe('Рост очков начнётся с раунда 5: это последний раунд партии');
  const fewer = lobby(s, { rounds: 2 });
  expect(fewer.settings.roundGrowthStartRound).toBe(2);
  expect(fewer.settingsNotice).toContain('с раунда 2');
  const inRange = lobby(s, { rounds: 4 });
  expect(inRange.settings.roundGrowthStartRound).toBe(3);
  expect(inRange.settingsNotice).toBeUndefined();
  const single = lobby(s, { rounds: 1 });
  expect(single.settings.roundGrowthStartRound).toBe(2);
  expect(single.settingsNotice).toBeUndefined();
  const off = lobby(lobby(s, { roundGrowthEnabled: false }), { rounds: 2 });
  expect(off.settings.roundGrowthStartRound).toBe(2);
  expect(off.settingsNotice).toBeUndefined();
});
