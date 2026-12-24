import { previousSchema } from '../../shared/dejavu.ts';
import type { RoundResultEntryView } from '../../shared/protocol.ts';
import { blockSizeAtResults } from '../../shared/round-pacing.ts';
import type { RoomState } from './types.ts';

/** Snapshot just this human's public comparison, never the source record or candidate. */
export function scoredComparison(state: RoomState, playerId: string) {
  const profile = state.players[playerId]?.profileId;
  const pool = state.dejavu;
  if (state.settings.map !== 'dejavu' || !profile || pool?.profiles[playerId] !== profile)
    return {};
  const candidate = pool.pending;
  if (!candidate || candidate.panoId !== state.loadingOrActive?.target?.panoId) return {};
  const previous = previousSchema.safeParse(candidate.previousByProfile[profile]);
  return previous.success ? { previous: previous.data } : {};
}

/** Quota and attendance can pause a preview without turning it into a reveal. */
export function roundRevealEntry(
  state: RoomState,
  entry: RoundResultEntryView,
): RoundResultEntryView {
  const { pauseEveryRounds } = state.settings;
  if (
    !entry.previous ||
    pauseEveryRounds <= 1 ||
    blockSizeAtResults(pauseEveryRounds, state.roundNumber)
  ) {
    return entry;
  }
  const { previous: _hidden, ...preview } = entry;
  return preview;
}
