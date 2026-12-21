import type { RoomState } from '../engine/types.ts';

export function matchInProgress(phase: RoomState['phase']) {
  return phase !== 'LOBBY' && phase !== 'FINAL';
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
