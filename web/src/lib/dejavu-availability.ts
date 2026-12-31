import { dejavuShortage } from '../../../shared/dejavu';
import { isDynamicGoal } from '../../../shared/match-goals';
import type { ClientViewState } from '../../../shared/protocol';

type Availability = Pick<
  ClientViewState,
  | 'map'
  | 'ghostMode'
  | 'dejavuCount'
  | 'dejavuUnfilteredCount'
  | 'dejavuFilters'
  | 'totalRounds'
  | 'winCondition'
  | 'startBlockedReasons'
>;

export function snapshotShortage(view: Availability) {
  if (view.ghostMode || view.map !== 'dejavu' || view.dejavuCount === undefined) return null;
  return dejavuShortage(
    view.dejavuCount,
    isDynamicGoal(view) ? 1 : view.totalRounds,
    view.dejavuFilters,
  );
}

/** Compute the old shortage from the accepted rules, never the optimistic editor values. */
export function pendingAvailability(view: Availability) {
  if (view.ghostMode || view.map !== 'dejavu') return {};
  const stale = snapshotShortage(view);
  return {
    dejavuCount: undefined,
    dejavuUnfilteredCount: undefined,
    startBlockedReasons: [
      'Обновляем число общих панорам…',
      ...view.startBlockedReasons.filter((reason) => reason !== stale),
    ],
  };
}
