import { MAX_HUMANS, MAX_PARTICIPANTS } from '../../shared/protocol.ts';
import { occupiedSeats } from '../engine/seats.ts';
import type { RoomState } from '../engine/types.ts';

export function matchInProgress(phase: RoomState['phase']) {
  return phase !== 'LOBBY' && phase !== 'FINAL';
}

export function matchHumanCapacity(enabledBots: number) {
  return Math.min(MAX_HUMANS, MAX_PARTICIPANTS - enabledBots);
}

/** Late arrivals can play from the next round. Only active matches reserve seats for bots. */
export function roomHumanCapacity(state: RoomState) {
  return matchInProgress(state.phase)
    ? matchHumanCapacity(state.settings.bots.filter((bot) => bot.enabled).length)
    : MAX_HUMANS;
}

/** Count live human seats, including spectators. Bots and reservations live separately. */
export function roomActivity(states: readonly RoomState[]) {
  let activeMatches = 0;
  let playersOnline = 0;
  for (const { phase, players } of states) {
    if (matchInProgress(phase)) activeMatches++;
    for (const player of Object.values(players)) {
      if (player.connected && !player.leftRoom) playersOnline++;
    }
  }
  return { rooms: states.length, activeMatches, playersOnline };
}

/** Would starting the enabled bots displace an admitted player who is still joining? */
export function startDisplacesJoin(
  state: RoomState,
  pendingEnrollments: number,
  members?: ReadonlyMap<string, number>,
) {
  if (state.phase !== 'LOBBY') return false;
  const seats = occupiedSeats(state);
  const capacity = matchHumanCapacity(state.settings.bots.filter((bot) => bot.enabled).length);
  if (seats.length > capacity) return false; // Already overfull: let the engine explain why.
  const now = Date.now();
  let pending = pendingEnrollments;
  for (const [id, until] of members ?? []) {
    if (until > now && !seats.some((seat) => seat.profileId === id)) pending++;
  }
  return seats.length + pending > capacity;
}
