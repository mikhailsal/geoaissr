import type { RoundResultEntryView } from '../../shared/protocol.ts';
import { autoAdvancesAtResults } from '../../shared/round-pacing.ts';
import type { RoomState } from './types.ts';

/** Hidden scores still affect the next round's ranks and HP, including on reconnect. */
export function hideGhostResults(state: RoomState): boolean {
  const latest = state.playedRounds.at(-1);
  return Boolean(
    state.ghostMode &&
    state.phase !== 'FINAL' &&
    latest &&
    autoAdvancesAtResults(state.settings.pauseEveryRounds, latest.roundNumber),
  );
}

/** A gap in the visible ranks would give away the position of an unrevealed seat. */
export function revealedEntries(
  state: RoomState,
  entries: RoundResultEntryView[],
): RoundResultEntryView[] {
  if (!hideGhostResults(state)) return entries;
  return entries
    .filter((entry) => !entry.isGhost)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}
