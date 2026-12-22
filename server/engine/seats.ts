import { pickFirstFreeColor, type ParticipantColorId } from '../../shared/colors.ts';
import { botSeatLimit, type LobbySummary } from '../../shared/protocol.ts';
import type { ActiveRoundState, PlayerState, RoomState } from './types.ts';

/** Temporary disconnects reserve seats; retained scores from explicit departures do not. */
export function occupiedSeats(state: RoomState): PlayerState[] {
  return state.playerOrder
    .map((id) => state.players[id])
    .filter((p): p is PlayerState => Boolean(p && !p.leftRoom));
}

export function playingHumansInRound(state: RoomState, active: ActiveRoundState): PlayerState[] {
  return occupiedSeats(state).filter(
    (p) => !p.isSpectator && active.humanGuesses[p.id] !== undefined,
  );
}

export function remainingBotSeats(state: RoomState): number {
  const enabled = state.settings.bots.filter((bot) => bot.enabled).length;
  return botSeatLimit(occupiedSeats(state).length) - enabled;
}

type ColorChoice = { id: string; color: ParticipantColorId };

/** Give distinct preferences their first choice before resolving conflicts in seat order. */
function assignColors(choices: ColorChoice[], used: ParticipantColorId[]) {
  const assigned = new Map<string, ParticipantColorId>();
  for (const { id, color } of choices) {
    if (used.includes(color)) continue;
    assigned.set(id, color);
    used.push(color);
  }
  for (const { id } of choices) {
    if (assigned.has(id)) continue;
    const color = pickFirstFreeColor(used);
    if (!color) break; // Overfull lobby: the host must switch off some bots before starting.
    assigned.set(id, color);
    used.push(color);
  }
  return assigned;
}

/** Never write temporary playing colors to a saved profile or bot preset. */
export function playingColors(state: RoomState) {
  const used: ParticipantColorId[] = [];
  // Keep running bots' markers stable through late joins and persisted profile edits.
  const bots = new Map<string, ParticipantColorId>();
  const active = state.loadingOrActive;
  for (const bot of active ? Object.values(active.bots) : []) {
    bots.set(bot.slotId, bot.color);
    used.push(bot.color);
  }
  // A departed human's recorded guess still appears in this round's results. A
  // replacement waits as a spectator until the next round and must not displace it.
  const players = active
    ? state.playerOrder.flatMap((id) => {
        const player = state.players[id];
        return player && active.humanGuesses[id] && !player.isSpectator ? [player] : [];
      })
    : occupiedSeats(state);
  const humans = assignColors(players, used);
  const enabled = state.settings.bots.filter((bot) => bot.enabled && !bots.has(bot.id));
  for (const [id, color] of assignColors(enabled, used)) bots.set(id, color);
  return { humans, bots, used };
}

export function nextBotColor(state: RoomState): ParticipantColorId {
  const { used } = playingColors(state);
  const saved = state.settings.bots.map((bot) => bot.color);
  return pickFirstFreeColor([...used, ...saved]) ?? pickFirstFreeColor(used) ?? 'p-12';
}

export function computeLobbySummary(state: RoomState): LobbySummary {
  const players = occupiedSeats(state);
  const humans = players.filter((p) => p.connected).map((p) => p.name);
  const disconnected = players.filter((p) => !p.connected).map((p) => p.name);
  const aiCount = state.settings.bots.filter((b) => b.enabled).length;
  const usedColors = playingColors(state).used;
  return {
    humans,
    aiCount,
    disconnected,
    phase: state.phase,
    roundNumber: state.roundNumber,
    totalRounds: state.settings.rounds,
    usedColors,
  };
}
