import { z } from 'zod';
import type { BotJournal } from './bot-journal.ts';
import type { LatLng } from './score.ts';

export const MAX_GUESS_TRAIL_POINTS = 64;
export const privateGuessTrailSchema = z
  .array(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }))
  .min(2)
  .max(MAX_GUESS_TRAIL_POINTS);

export const pinPointFeedbackSchema = z.object({
  pointsChange: z.number().int(),
  bestEarlierGain: z.number().int().nonnegative(),
});
export type PinPointFeedback = z.infer<typeof pinPointFeedbackSchema>;

/** Collapse adjacent duplicates and keep the first point and the most recent points. */
export function appendGuessPoint(points: LatLng[], point: LatLng): LatLng[] {
  const last = points.at(-1);
  if (last?.lat === point.lat && (last.lng - point.lng) % 360 === 0) return points;
  return points.length < MAX_GUESS_TRAIL_POINTS
    ? [...points, point]
    : [...points.slice(0, 1), ...points.slice(2), point];
}

export function botGuessTrail(
  journal: BotJournal | undefined,
  final: { lat: number | null; lng: number | null },
): LatLng[] | undefined {
  if (!journal || final.lat === null || final.lng === null) return undefined;
  let points: LatLng[] = [];
  for (const { currentGuess } of journal.steps) {
    if (currentGuess) points = appendGuessPoint(points, currentGuess);
  }
  points = appendGuessPoint(points, { lat: final.lat, lng: final.lng });
  return points.length > 1 ? points : undefined;
}
