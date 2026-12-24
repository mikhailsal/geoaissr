import { pickFirstFreeColor, type ParticipantColorId } from '../../shared/colors.ts';
import { goalFields } from '../../shared/match-goals.ts';
import { botSeatLimit, type LobbySummary } from '../../shared/protocol.ts';
import type { ActiveRoundState, FinalMatchState, PlayerState, RoomState } from './types.ts';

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
  return botSeatLimit(occupiedSeats(state).length) - enabled - (state.ghosts?.length ?? 0);
}

type ColorChoice = { id: string; color: ParticipantColorId };
type Assignments = Map<string, ParticipantColorId>;
type Palette = { used: ParticipantColorId[]; reserved: Set<ParticipantColorId> };

/** Claim returning participants' colors before considering any new preferences. */
function newcomers(choices: ColorChoice[], assigned: Assignments, used: ParticipantColorId[]) {
  return choices.filter(({ id }) => {
    const color = assigned.get(id);
    if (!color || used.includes(color)) return true;
    used.push(color);
    return false;
  });
}

/** Give distinct preferences their first choice before resolving conflicts in seat order. */
function assignColors(choices: ColorChoice[], assigned: Assignments, palette: Palette) {
  const { used, reserved } = palette;
  const conflicts: ColorChoice[] = [];
  for (const choice of choices) {
    if (used.includes(choice.color) || reserved.has(choice.color)) {
      conflicts.push(choice);
      continue;
    }
    assigned.set(choice.id, choice.color);
    used.push(choice.color);
  }
  for (const { id, color: preferred } of conflicts) {
    // Reuse a scored departure's color only once every unused color is taken.
    const color =
      pickFirstFreeColor([...used, ...reserved]) ??
      (used.includes(preferred) ? pickFirstFreeColor(used) : preferred);
    if (!color) break; // Overfull lobby: the host must switch off some bots before starting.
    assigned.set(id, color);
    used.push(color);
  }
}

/** Never write temporary playing colors to a saved profile or bot preset. */
export function playingColors(
  state: FinalMatchState & Partial<Pick<RoomState, 'loadingOrActive' | 'phase'>>,
) {
  const humans: Assignments = new Map();
  const bots: Assignments = new Map();
  for (const round of state.playedRounds) {
    for (const entry of Object.values(round.entriesByParticipant)) {
      if (entry.isGhost) continue;
      const assigned = entry.isAi ? bots : humans;
      assigned.set(entry.id, entry.color);
    }
  }
  // A previousFinal snapshot has no phase. Only unfinished matches can promote spectators.
  const final = state.phase === 'FINAL' || state.phase === undefined;
  const active = state.loadingOrActive;
  const used: ParticipantColorId[] = state.ghosts?.map((seat) => seat.color) ?? [];
  for (const bot of active ? Object.values(active.bots) : []) {
    bots.set(bot.slotId, bot.color);
    used.push(bot.color);
  }
  const players: PlayerState[] = [];
  const spectators: PlayerState[] = [];
  for (const id of state.playerOrder) {
    const player = state.players[id];
    if (!player) continue;
    if (player.finalColor) humans.set(id, player.finalColor);
    // A departed human's recorded guess still needs a result color until scoring.
    const playing = active
      ? active.humanGuesses[id] && !player.isSpectator
      : !player.leftRoom && !(final && player.isSpectator);
    if (playing) {
      players.push(player);
    } else if (!player.leftRoom) spectators.push(player);
  }
  const enabled = state.settings.bots.filter((bot) => bot.enabled && !active?.bots[bot.id]);
  const palette = { used, reserved: new Set([...humans.values(), ...bots.values()]) };
  const newPlayers = newcomers(players, humans, used);
  const newBots = newcomers(enabled, bots, used);
  assignColors(newPlayers, humans, palette);
  assignColors(newBots, bots, palette);
  assignColors(newcomers(spectators, humans, used), humans, palette);
  // A full round still scores departed guesses. Share those colors with waiting
  // replacements rather than duplicating a marker belonging to a live seat.
  const vacated = players.filter((p) => p.leftRoom);
  for (const spectator of spectators) {
    if (humans.has(spectator.id)) continue;
    const departure = vacated.shift();
    if (!departure) break;
    const color = humans.get(departure.id);
    if (color) humans.set(spectator.id, color);
  }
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
  const usedColors = playingColors(state).used.filter(
    (color) => !state.ghosts?.some((seat) => seat.color === color),
  );
  return {
    humans,
    aiCount,
    disconnected,
    phase: state.phase,
    roundNumber: state.roundNumber,
    totalRounds: state.settings.rounds,
    ...goalFields(state.settings),
    usedColors,
  };
}
