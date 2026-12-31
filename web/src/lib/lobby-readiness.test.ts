import { expect, test } from 'bun:test';
import { lobbyReadiness, viewerHoldsLobby } from './lobby-readiness';

type Room = Parameters<typeof viewerHoldsLobby>[0];
type Seat = Room['players'][number];

const seat = (id: string, fields: Partial<Seat> = {}): Seat => ({
  id,
  connected: true,
  isHost: false,
  ...fields,
});
const host = seat('host', { isHost: true });
const room = (players: Seat[], ready: string[], viewerId = 'me'): Room => ({
  players,
  viewerId,
  lobbyReadyIds: ready,
});

test('the last unready guest is found across the whole room, not one stage page', () => {
  const crowd = Array.from({ length: 9 }, (_, i) => seat(`guest-${i}`));
  const ids = crowd.map((guest) => guest.id);
  expect(viewerHoldsLobby(room([host, seat('me'), ...crowd], ids))).toBe(true);
  // The ninth guest stands on another page and still counts.
  expect(viewerHoldsLobby(room([host, seat('me'), ...crowd], ids.slice(0, -1)))).toBe(false);
  // Someone who dropped off is not waited for.
  const dropped = seat('dropped', { connected: false });
  expect(viewerHoldsLobby(room([host, seat('me'), dropped, ...crowd], ids))).toBe(true);
  // Ready viewers and the host have nothing to confirm.
  expect(viewerHoldsLobby(room([host, seat('me'), ...crowd], [...ids, 'me']))).toBe(false);
  expect(viewerHoldsLobby(room([host, ...crowd], ids, 'host'))).toBe(false);
});

test('nobody is hurried alone with the host, during a final or on a stale status', () => {
  const lena = seat('lena');
  const me = seat('me');
  expect(viewerHoldsLobby(room([host, me], []))).toBe(false);
  expect(viewerHoldsLobby(room([host, me, seat('lena', { connected: false })], ['lena']))).toBe(
    false,
  );
  for (const reader of [
    [host, me, lena, seat('reader', { viewingFinal: true })],
    [seat('host', { isHost: true, viewingFinal: true }), me, lena],
    [host, seat('me', { viewingFinal: true }), lena],
  ]) {
    expect(viewerHoldsLobby(room(reader, ['lena']))).toBe(false);
  }
  expect(viewerHoldsLobby(room([host, seat('me', { connected: false }), lena], ['lena']))).toBe(
    false,
  );
  const mixed = room([host, me, lena, seat('away', { connected: false })], ['lena', 'away']);
  const labels = ['host', 'me', 'lena', 'away', 'bot-1'].map((id) => lobbyReadiness(mixed, id));
  expect(labels).toEqual([undefined, 'unready', 'ready', undefined, undefined]);
});

test('someone reading the last final has no readiness label, even with a recorded answer', () => {
  const readers = [
    seat('host', { isHost: true, viewingFinal: true }),
    seat('me', { viewingFinal: true }),
    seat('lena', { viewingFinal: true }),
  ];
  const reading = room(readers, ['lena']);
  expect(readers.map(({ id }) => lobbyReadiness(reading, id))).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
});

test('a cancelled snapshot mutes only the cue, never the status, until the flag clears', () => {
  const waiting = room([host, seat('me'), seat('lena')], ['lena']);
  const cancelled = { ...waiting, lobbyCancelled: true as const };
  expect(viewerHoldsLobby(cancelled)).toBe(false);
  expect(lobbyReadiness(cancelled, 'me')).toBe('unready');
  expect(viewerHoldsLobby({ ...cancelled, lobbyCancelled: undefined })).toBe(true);
});
