import { expect, test } from 'bun:test';
import { makeRoom, makeTarget } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord } from './results.ts';
import { projectView } from './view.ts';

function finishFullMatch() {
  let state = reduce(makeRoom(), {
    type: 'player_join',
    playerId: 'h',
    secret: 'host',
    name: 'Host',
    color: 'p-1',
    isHost: true,
  }).state;
  for (let i = 0; i < 11; i++) state = reduce(state, { type: 'add_bot', playerId: 'h' }).state;
  state = reduce(state, { type: 'start_match', playerId: 'h' }, 1000).state;
  const { matchId } = state;
  state = reduce(
    state,
    {
      type: 'round_prepared',
      matchId,
      gen: state.gen,
      roundNumber: 1,
      target: makeTarget(),
    },
    1100,
  ).state;
  state = reduce(state, { type: 'pano_loaded', playerId: 'h', roundNumber: 1 }, 1200).state;
  state = reduce(state, { type: 'countdown_done', matchId, gen: state.gen }, 10_800).state;
  state = reduce(
    state,
    { type: 'deadline_tick', matchId, gen: state.gen, kind: 'round' },
    101_800,
  ).state;
  return reduce(state, { type: 'end_match', playerId: 'h' }, 102_000);
}

test('a final-screen arrival joins the next lobby without entering the completed standings', () => {
  const { state: final, effects } = finishFullMatch();
  const archive = effects.find((effect) => effect.type === 'append_match_record');
  if (!archive) throw new Error('missing completed match');
  const { participants } = buildMatchRecord(archive.match, archive.endedAt);
  const standings = projectView(final, 'h').final?.standings;
  expect(standings).toHaveLength(12);
  const joined = reduce(final, {
    type: 'player_join',
    playerId: 'guest',
    profileId: 'guest-profile',
    secret: 'guest',
    name: 'Guest',
    color: 'p-1',
    isHost: false,
  }).state;
  expect(joined.players.guest?.isSpectator).toBe(true);
  expect(projectView(joined, 'h').final?.standings).toEqual(standings);
  expect(projectView(joined, 'guest').final?.standings).toEqual(standings);
  expect(buildMatchRecord(joined, archive.endedAt).participants).toEqual(participants);

  const lobby = reduce(joined, { type: 'play_again', playerId: 'guest', gen: final.gen }).state;
  expect(lobby.phase).toBe('LOBBY');
  expect(lobby.players.guest?.isSpectator).toBe(false);
  expect(lobby.players.guest?.profileId).toBe('guest-profile');
  expect(projectView(lobby, 'h').final?.standings).toEqual(standings);
});
