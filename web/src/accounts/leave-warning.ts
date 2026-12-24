import type { ClientViewState } from '$shared/protocol';

type LeaveView = Pick<
  ClientViewState,
  'winCondition' | 'goalReached' | 'viewerIsSpectator' | 'viewerId' | 'damage'
>;

export function healthAtStake(view: LeaveView): boolean {
  if (view.winCondition !== 'damage' || view.goalReached || view.viewerIsSpectator) return false;
  // Delayed blocks hide the roster. Warn everyone still playing without inferring survival.
  return view.damage?.some((seat) => seat.id === view.viewerId && seat.health > 0) ?? true;
}
