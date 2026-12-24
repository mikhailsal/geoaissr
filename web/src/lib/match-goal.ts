import { isDynamicGoal } from '../../../shared/match-goals';
import type { ClientViewState } from '../../../shared/protocol';
import {
  DEFAULT_SCORE_TARGET,
  DEFAULT_STARTING_HEALTH,
  type MatchGoalSettings,
} from '../../../shared/storage-schemas';
import { formatNumberRu, formatRoundsRu, pluralizeRu } from '../i18n/format';
import { RU } from '../i18n/ru';

export function goalLabel(goal: MatchGoalSettings): string {
  if (goal.winCondition === 'damage') {
    return `На выбывание · ${formatNumberRu(goal.startingHealth ?? DEFAULT_STARTING_HEALTH)} HP`;
  }
  if (goal.winCondition === 'score') {
    const target = goal.scoreTarget ?? DEFAULT_SCORE_TARGET;
    return `До ${pluralizeRu(target, 'очка', 'очков', 'очков')}`;
  }
  return '';
}

type RoundGoal = MatchGoalSettings & Pick<ClientViewState, 'roundNumber' | 'totalRounds'>;

export function spectatorLabel(
  view: RoundGoal & Pick<ClientViewState, 'viewerSpectatesUntilMatchEnd'>,
): string {
  if (view.viewerSpectatesUntilMatchEnd) return RU.round.spectatorFinalRound;
  if (isDynamicGoal(view))
    return 'Вы зритель. Если игра продолжится, вступите со следующего раунда';
  return view.roundNumber >= view.totalRounds
    ? RU.round.spectatorFinalRound
    : RU.round.spectatorRound;
}

export function roundTitle(view: RoundGoal): string {
  return isDynamicGoal(view)
    ? `раунд ${view.roundNumber}`
    : RU.round.roundTitle(view.roundNumber, view.totalRounds);
}

export function liveGoalLabel(
  view: MatchGoalSettings & Pick<ClientViewState, 'damage' | 'viewerId' | 'viewerIsSpectator'>,
): string {
  if (view.winCondition !== 'damage') return goalLabel(view);
  if (view.viewerIsSpectator || !view.damage) return 'На выбывание';
  const me = view.damage.find((entry) => entry.id === view.viewerId);
  if (!me) return 'Вне зачёта · за очки';
  return me.health > 0 ? `${formatNumberRu(me.health)} HP` : 'Выбыли · за очки';
}

export function endMatchPrompt(
  goal: MatchGoalSettings & { goalReached?: boolean },
  played: number,
  total: number,
): string {
  if (!isDynamicGoal(goal)) return RU.lobby.endMatchConfirm(played, total);
  const result = goal.goalReached ? 'Цель достигнута.' : 'Победителя не будет.';
  return `Завершить матч? Сыграно ${formatRoundsRu(played)}. ${result}`;
}
