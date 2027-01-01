import { expect, test } from 'bun:test';
import { DISCONNECTED_GUEST_GRACE_MS } from '../../shared/protocol.ts';
import { reduce } from './reduce.ts';
import { makeRoom } from './reduce-test-fixtures.ts';
import { projectView } from './view.ts';

function room() {
  const host = reduce(
    makeRoom(),
    {
      type: 'player_join',
      playerId: 'h',
      secret: 'h',
      isHost: true,
      color: 'p-1',
      name: 'Host',
    },
    1,
  ).state;
  return reduce(
    host,
    {
      type: 'player_join',
      playerId: 'g',
      secret: 'g',
      isHost: false,
      color: 'p-2',
      name: 'Guest',
    },
    2,
  ).state;
}

test('both readiness commands require the current lobby and an eligible guest', () => {
  const lobby = room();
  const guest = lobby.players.g;
  if (!guest) throw new Error('Missing guest');
  for (const type of ['lobby_ready', 'lobby_unready'] as const) {
    const event = { type, playerId: 'g', gen: lobby.gen };
    const state = { ...lobby, lobbyReadyIds: type === 'lobby_ready' ? [] : ['g'] };
    for (const playerId of ['h', 'unknown']) {
      expect(reduce(state, { ...event, playerId }, 3).ack).toBe('forbidden');
    }
    for (const change of [{ connected: false }, { finalViewerId: 'g' }]) {
      const updated = { ...state, players: { ...state.players, g: { ...guest, ...change } } };
      const rejected = reduce(updated, event, 4);
      expect(rejected.ack).toBe('forbidden');
      expect(rejected.state.lobbyReadyIds).toEqual(state.lobbyReadyIds);
    }
    expect(reduce(state, { ...event, gen: lobby.gen + 1 }, 5).ack).toBe('invalid');
    expect(reduce({ ...state, phase: 'FINAL' }, event, 6).ack).toBe('invalid');
  }
});

test('only an actual withdrawal advances the warning and silences the cancelling guest', () => {
  let state = room();
  const send = (type: 'lobby_ready' | 'lobby_unready') => {
    const change = reduce(state, { type, gen: state.gen, playerId: 'g' }, 3);
    expect(change.ack).toBe('ok');
    state = change.state;
  };
  send('lobby_unready');
  expect(projectView(state, 'g').lobbyCancelled).toBeUndefined();
  for (const revision of [1, 2, 3]) {
    send('lobby_ready');
    send('lobby_ready');
    expect(state.lobbyReadyIds).toEqual(['g']);
    expect(projectView(state, 'g').lobbyCancelled).toBeUndefined();
    send('lobby_unready');
    send('lobby_unready');
    expect(state.lobbyReadyIds).toEqual([]);
    expect(projectView(state, 'g').lobbyCancelled).toBe(true);
    expect(projectView(state, 'h').lobbyCancelled).toBeUndefined();
    expect(projectView(state, 'h').lobbyCancellation).toBe(revision);
  }
});

test('a cancellation follows the profile across seat expiry until the next confirmation', () => {
  let state = room();
  const guest = { playerId: 'g', profileId: 'profile', isHost: false };
  state = reduce(state, { type: 'player_reconnect', ...guest }, 3).state;
  state = reduce(state, { type: 'lobby_ready', playerId: 'g', gen: state.gen }, 4).state;
  state = reduce(state, { type: 'lobby_unready', playerId: 'g', gen: state.gen }, 5).state;
  state = reduce(state, { type: 'player_disconnect', playerId: 'g' }, 6).state;
  const later = 6 + DISCONNECTED_GUEST_GRACE_MS;
  state = reduce(state, { type: 'expire_disconnected_guest', playerId: 'g' }, later).state;
  expect(state.players.g).toBeUndefined();
  const join = {
    type: 'player_join',
    ...guest,
    secret: 'new',
    name: 'Guest',
    color: 'p-2',
  } as const;
  const stranger = reduce(state, { ...join, profileId: 'different' }, later).state;
  expect(projectView(stranger, 'g').lobbyCancelled).toBeUndefined();
  state = reduce(state, { ...join, playerId: 'new' }, later).state;
  expect(projectView(state, 'new').lobbyCancelled).toBe(true);
  expect(projectView(state, 'new').lobbyReadyIds).toEqual([]);
  expect(state.lobbyCancellation).toBe(1);
  state = reduce(state, { type: 'lobby_ready', playerId: 'new', gen: state.gen }, later).state;
  expect(projectView(state, 'new').lobbyCancelled).toBeUndefined();
});
