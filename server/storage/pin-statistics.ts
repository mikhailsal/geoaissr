import { haversineDistanceKm } from '../../shared/score.ts';
import type { PinStatistics } from '../../shared/statistics.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';

export function getPinStatistics(
  matches: Iterable<{ record: MatchRecord; self: { id: string } }>,
): PinStatistics {
  let rounds = 0;
  let pointRounds = 0;
  let pointsImproved = 0;
  let pointChange = 0;
  let distanceChange = 0;
  for (const { record, self } of matches) {
    for (const round of record.rounds) {
      const answer = round.answers?.find(({ id }) => id === self.id);
      const first = answer?.privateGuessTrail?.[0];
      const last = answer?.privateGuessTrail?.at(-1);
      if (!first || !last) continue;
      const target = { lat: round.targetLat, lng: round.targetLng };
      rounds++;
      distanceChange += haversineDistanceKm(last, target) - haversineDistanceKm(first, target);
      const delta = answer?.privatePinFeedback?.pointsChange;
      if (delta !== undefined) {
        pointRounds++;
        pointChange += delta;
        if (delta > 0) pointsImproved++;
      }
    }
  }
  return {
    rounds,
    pointRounds,
    averageDistanceChangeKm: rounds ? distanceChange / rounds : null,
    averagePointsChange: pointRounds ? pointChange / pointRounds : null,
    pointsImproved,
  };
}
