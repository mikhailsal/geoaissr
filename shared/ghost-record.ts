import { z } from 'zod';
import { PARTICIPANT_COLOR_IDS } from './colors.ts';
import type { ArchivedAnswer, MatchRecord } from './storage-schemas.ts';

export const matchParticipantSummarySchema = z.object({
  isGhost: z.literal(true).optional(),
  profileId: z.string().optional(),
  id: z.string(),
  name: z.string(),
  isAi: z.boolean(),
  color: z.enum(PARTICIPANT_COLOR_IDS),
  totalScore: z.number().int().nonnegative(),
  rank: z.number().int().positive(),
  answeredRounds: z.number().int().nonnegative(),
  totalDistanceKm: z.number().nonnegative(),
});

function resolvedAnswer(answer: ArchivedAnswer): boolean {
  const { ghost, lat, lng, distanceKm } = answer;
  if (
    !ghost ||
    answer.previous ||
    answer.bot ||
    answer.privateGuessTrail ||
    answer.privatePinFeedback
  )
    return false;
  if (ghost.status === 'hit') return lat !== null && lng !== null && distanceKm !== null;
  return (
    lat === null &&
    lng === null &&
    distanceKm === null &&
    answer.roundScore === 0 &&
    ghost.elapsedMs === undefined &&
    ghost.outcome === undefined &&
    !ghost.camera
  );
}

/** A replay seat cannot confer history access or carry the source player's evidence. */
export function validGhostRecord(record: MatchRecord): boolean {
  const seats = record.participants.filter((p) => p.isGhost);
  if (!record.ghostMode)
    return (
      !seats.length && !record.rounds.some((round) => round.answers?.some((answer) => answer.ghost))
    );
  if (!seats.length || seats.some((p) => p.isAi || p.profileId !== undefined)) return false;
  const ids = new Set(seats.map((p) => p.id));
  if (new Set(record.participants.map((p) => p.id)).size !== record.participants.length)
    return false;
  return record.rounds.every((round) => {
    if (round.privateOpening?.attempts.some((attempt) => ids.has(attempt.id))) return false;
    if (round.privateUnexposed?.attempts.some((attempt) => ids.has(attempt.id))) return false;
    const missing = new Set(ids);
    for (const answer of round.answers ?? []) {
      if (ids.has(answer.id)) {
        if (!missing.delete(answer.id) || !resolvedAnswer(answer)) return false;
      } else if (answer.ghost || answer.previous) return false;
    }
    return !missing.size;
  });
}
