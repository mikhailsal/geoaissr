import type { RoundResultEntryView } from '../../shared/protocol.ts';
import { autoAdvancesAtResults } from '../../shared/round-pacing.ts';
import type { FinalMatchState, RoomState } from './types.ts';

/** A retained final uses the original seat even after profile recovery rekeys the lobby seat. */
export function privateGhostMatch(
  state: RoomState,
  match: FinalMatchState,
  viewerId: string,
): boolean {
  if (!match.ghostMode) return false;
  const viewer = state.players[viewerId];
  if (!viewer?.profileId) return true;
  if (match === state && state.phase === 'LOBBY') return !state.ghostLobby?.options.has(viewerId);
  const seat = match.players[viewer.finalViewerId ?? viewerId];
  if (seat?.profileId !== viewer.profileId) return true;
  if (match.ghostViewerProfiles) return !match.ghostViewerProfiles.includes(viewer.profileId);
  if (state.dejavu) return state.dejavu.profiles[viewerId] !== viewer.profileId;
  return match.settings.map === 'dejavu' || seat.isSpectator;
}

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
  hidden: boolean,
  entries: RoundResultEntryView[],
): RoundResultEntryView[] {
  if (!hidden) return entries;
  return entries
    .filter((entry) => !entry.isGhost)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}
