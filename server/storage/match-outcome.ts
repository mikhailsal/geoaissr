import { isCompletedMatch, isDynamicGoal } from '../../shared/match-goals.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';

/** Practice scores remain in the archive, but never enter competitive tallies. */
export function matchOutcome(record: MatchRecord) {
  const completed = !record.stopReason && isCompletedMatch(record);
  const ranked = !record.ghostMode && !record.participants.some((p) => p.isGhost);
  const damage = record.winCondition === 'damage' ? (record.damage ?? []) : undefined;
  const ids = damage && new Set(damage.map((seat) => seat.id));
  const contestants = new Set(record.participants.filter((p) => !ids || ids.has(p.id)));
  const survivors = damage?.filter((seat) => seat.health > 0);
  const leaders = [...contestants].filter((p) =>
    survivors
      ? contestants.size >= 2 && survivors.length === 1 && survivors[0]?.id === p.id
      : p.rank === 1,
  );
  const leader = leaders.length === 1 ? leaders[0] : undefined;
  return {
    contestants,
    competitive: ranked && completed && contestants.size >= 2,
    winner: ranked && completed ? leader : undefined,
    // Legacy replays also display the leading player's avatar after an early stop.
    replayLeader:
      !leader?.isGhost && (completed || (!record.stopReason && !isDynamicGoal(record)))
        ? leader
        : undefined,
  };
}
