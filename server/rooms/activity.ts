import { MAX_HUMANS, MAX_PARTICIPANTS } from '../../shared/protocol.ts';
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
