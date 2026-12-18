import { haversineDistanceKm } from '../../shared/score.ts';
import type { PinComparison, PinHighlight, PinStatistics } from '../../shared/statistics.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';

export function getPinStatistics(
  matches: Iterable<{ record: MatchRecord; self: { id: string } }>,
  matchKey: (record: MatchRecord) => string,
): { pinChanges: PinStatistics; pinComparison?: PinComparison } {
  let rounds = 0;
  let pointRounds = 0;
  let pointsImproved = 0;
  let total = 0n;
  const comparison: PinComparison = { totalChange: '0', firstWins: 0, ties: 0 };
  let distanceChange = 0;
  for (const { record, self } of matches) {
    for (const round of record.rounds) {
      const answer = round.answers?.find(({ id }) => id === self.id);
      const first = answer?.privateGuessTrail?.[0];
      const last = answer?.privateGuessTrail?.at(-1);
      if (!first || !last || answer.privateGuessTrail?.length === 1) continue;
      const target = { lat: round.targetLat, lng: round.targetLng };
      rounds++;
      distanceChange += haversineDistanceKm(last, target) - haversineDistanceKm(first, target);
      const delta = answer.privatePinFeedback?.pointsChange;
      if (delta !== undefined) {
        pointRounds++;
        total += BigInt(delta);
        if (delta > 0) pointsImproved++;
        else if (delta < 0) comparison.firstWins++;
        else comparison.ties++;
        const highlight = (): PinHighlight => ({
          matchId: matchKey(record),
          roundNumber: round.roundNumber,
          country: round.countryNameRu,
          pointsChange: delta,
        });
        if (delta > (comparison.best?.pointsChange ?? 0)) comparison.best = highlight();
        if (delta < (comparison.worst?.pointsChange ?? 0)) comparison.worst = highlight();
      }
    }
  }
  comparison.totalChange = total.toString();
  const pinChanges = {
    rounds,
    pointRounds,
    averageDistanceChangeKm: rounds ? distanceChange / rounds : null,
    averagePointsChange: pointRounds ? Number(total) / pointRounds : null,
    pointsImproved,
  };
  return { pinChanges, pinComparison: pointRounds ? comparison : undefined };
}
