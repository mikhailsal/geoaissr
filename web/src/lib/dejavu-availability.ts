import { dejavu } from '../i18n/lobby';
import { isRu } from '../i18n/locale';
import { dejavuShortage, hasDejavuFilters } from '../../../shared/dejavu';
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

/** Keep the shared snapshot string for matching server blockers, not for English display. */
export function shortageLabel(view: Availability, shortage: string): string {
  if (isRu || view.dejavuCount === undefined) return shortage;
  return dejavu.shortage(
    view.dejavuCount,
    isDynamicGoal(view) ? 1 : view.totalRounds,
    hasDejavuFilters(view.dejavuFilters),
  );
}

export function firstStartBlocker(view: Availability): string | undefined {
  const reason = view.startBlockedReasons[0];
  return reason && reason === snapshotShortage(view) ? shortageLabel(view, reason) : reason;
}

/** Compute the old shortage from the accepted rules, never the optimistic editor values. */
export function pendingAvailability(view: Availability) {
  if (view.ghostMode || view.map !== 'dejavu') return {};
  const stale = snapshotShortage(view);
  return {
    dejavuCount: undefined,
    dejavuUnfilteredCount: undefined,
    startBlockedReasons: [
      dejavu.updating,
      ...view.startBlockedReasons.filter((reason) => reason !== stale),
    ],
  };
}
