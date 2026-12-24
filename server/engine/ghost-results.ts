import type { RoundResultEntryView } from '../../shared/protocol.ts';
import { resolveGhosts } from './ghost-clock.ts';
import type { createPinScorer } from './pin-scoring.ts';
import type { RoomState } from './types.ts';

/** Replay only the resolved final pin, with the live match's scoring rules. */
export function scoreGhostsForRound(
  state: RoomState,
  scorePin: ReturnType<typeof createPinScorer>,
): Omit<RoundResultEntryView, 'rank'>[] {
  if (!state.ghostMode) return [];
  const resolved = resolveGhosts(state);
  const previous = state.playedRounds.at(-1)?.entriesByParticipant;
  return (state.ghosts ?? []).map(({ id, name, color }): Omit<RoundResultEntryView, 'rank'> => {
    const answer = resolved.get(id);
    const pin = answer?.pin;
    const score = pin ? scorePin(pin) : { distanceKm: null, roundScore: 0 };
    return {
      id,
      name,
      color,
      isAi: false,
      isGhost: true,
      ghost: answer?.ghost ?? { status: 'miss' },
      wins6h: 0,
      lat: pin?.lat ?? null,
      lng: pin?.lng ?? null,
      ...score,
      totalScore: (previous?.[id]?.totalScore ?? 0) + score.roundScore,
      thumbs: [],
    };
  });
}
