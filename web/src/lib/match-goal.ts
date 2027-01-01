import { goals } from '../i18n/lobby';
import { isDynamicGoal } from '../../../shared/match-goals';
import type { ClientViewState } from '../../../shared/protocol';
import {
  DEFAULT_SCORE_TARGET,
  DEFAULT_STARTING_HEALTH,
  type MatchGoalSettings,
} from '../../../shared/storage-schemas';
import { formatNumber } from '../i18n/format';
import { UI } from '../i18n/messages';

export function goalLabel(goal: MatchGoalSettings): string {
  if (goal.winCondition === 'damage') {
    return `${goals.damage} · ${formatNumber(goal.startingHealth ?? DEFAULT_STARTING_HEALTH)} HP`;
  }
  if (goal.winCondition === 'score') {
    const target = goal.scoreTarget ?? DEFAULT_SCORE_TARGET;
    return goals.target(target);
  }
  return '';
}

type RoundGoal = MatchGoalSettings & Pick<ClientViewState, 'roundNumber' | 'totalRounds'>;

export function spectatorLabel(
  view: RoundGoal & Pick<ClientViewState, 'viewerSpectatesUntilMatchEnd'>,
): string {
  if (view.viewerSpectatesUntilMatchEnd) return UI.round.spectatorFinalRound;
  if (isDynamicGoal(view)) return goals.spectator;
  return view.roundNumber >= view.totalRounds
    ? UI.round.spectatorFinalRound
    : UI.round.spectatorRound;
}

export function roundTitle(view: RoundGoal): string {
  return isDynamicGoal(view)
    ? goals.round(view.roundNumber)
    : UI.round.roundTitle(view.roundNumber, view.totalRounds);
}

export function liveGoalLabel(
  view: MatchGoalSettings & Pick<ClientViewState, 'damage' | 'viewerId' | 'viewerIsSpectator'>,
): string {
  if (view.winCondition !== 'damage') return goalLabel(view);
  if (view.viewerIsSpectator || !view.damage) return goals.damage;
  const me = view.damage.find((entry) => entry.id === view.viewerId);
  if (!me) return goals.pointsOnly;
  return me.health > 0 ? `${formatNumber(me.health)} HP` : goals.out;
}

export function endMatchPrompt(
  goal: MatchGoalSettings & { goalReached?: boolean },
  played: number,
  total: number,
): string {
  if (!isDynamicGoal(goal)) return UI.lobby.endMatchConfirm(played, total);
  return goals.end(played, !!goal.goalReached);
}
