import { isRu, text } from './locale';
export const resultText = {
  bonusIncluded: text(
    'Country bonus included in the round score',
    'Бонус за страну включён в очки за раунд',
  ),
  bonusCapped: text(
    'Correct country, but the bonus cap was reached.',
    'Страна угадана, но достигнут лимит очков для бонуса.',
  ),
  bonusZero: text(
    'Correct country, but the bonus added no points',
    'Страна угадана, но бонус не добавил очков',
  ),
  including: text('Including', 'В том числе'),
  forCountry: text('country bonus', 'за страну'),
  backFinal: text('Back to results', 'К итогам'),
  backRound: text('Back to round', 'К раунду'),
  ghostTitle: text('Ghost Déjà Vu', 'Призрачное дежавю'),
  unranked: text(
    'Unranked. Wins don’t count toward the leaderboard or the 6-hour win count.',
    'Без рейтинга. Победы не идут в таблицу и счётчик за 6 часов.',
  ),
  ghost: text('Ghost', 'Призрак'),
  inactive: text(
    'No player placed a pin for three rounds. The host can resume the game.',
    'Три раунда без меток от игроков. Ведущий может продолжить игру.',
  ),
  winner: text('Winner', 'Победитель'),
  survivor: text('One player left', 'Остался один участник'),
  targetReached: text('Goal reached', 'Цель достигнута'),
  tied: text('The leaders are tied — play continues', 'У лидеров поровну — игра продолжается'),
  firstBlock: text('first block or new player', 'первый блок или новый участник'),
  unchanged: text('unchanged', 'без изменений'),
  blockSummary: text('Block summary', 'Итоги блока'),
  rounds: text('Rounds', 'Раунды'),
  blockStandings: text('Block ranks and scores', 'Места и очки за блок'),
  blockRank: text('Block rank', 'Место в блоке'),
  player: text('Player', 'Участник'),
  blockScore: text('Block score', 'Очки за блок'),
  matchRank: text('Match rank', 'Место в партии'),
  blockReview: text('Block review', 'Разбор блока'),
  points: text('Points', 'Очки'),
  targetDistance: text('Distance to target', 'Расстояние до ответа'),
  bonus: text('Country bonus', 'Бонус за страну'),
  teamScore: text('Humans vs. AI score', 'Счёт люди против ИИ'),
  humans: text('Humans', 'Люди'),
  roundAverage: text('Round average', 'В среднем за раунд'),
  matchTotal: text('Match total', 'За партию'),
  ai: text('AI', 'ИИ'),
  roundSummary: text('Round summary', 'Сводка за раунд'),
  matchScore: text('Match score', 'Очки за партию'),
  of: text('of', 'из'),
  combined: text('Combined', 'Все вместе'),
  approximate: text(
    'Approximate scale. The country bonus cap wasn’t recorded for this match.',
    'Шкала приблизительная. В этой партии лимит бонуса за страну не записан.',
  ),
  quota: text('Not enough quota for the next round.', 'Квоты на следующий раунд недостаточно.'),
  retryHint: text(
    'Try again or end the match from the host menu.',
    'Повторите попытку или завершите матч в меню ведущего.',
  ),
  retry: text('Try again', 'Попробовать снова'),
  blockResults: text('Block results', 'Результаты блока'),
  resultsMap: text('Results map', 'Карта результатов'),
  roundResults: text('Round results', 'Результаты раунда'),
  results: text('Results', 'Результаты'),
  roundScore: text('Round score', 'Очки за раунд'),
  waiting: text('Waiting for players to return', 'Ждём возвращения игроков'),
  finalSoon: text('Match results coming soon', 'Скоро — итоги партии'),
  nextSoon: text('Next round starting soon', 'Скоро начнётся следующий раунд'),
  yourScore: text('Your score', 'Ваш результат'),
  fromTarget: text('from target', 'до цели'),
  interrupted: text('Match interrupted · no winner', 'Матч прерван · без победителя'),
  noWinner: text('Match ended without a winner', 'Матч завершён без победителя'),
  matchResults: text('Match results', 'Итоги матча'),
  total: text('Total', 'Всего'),
  roundRank: text('Round rank', 'Место в раунде'),
  distance: text('Distance', 'Дистанция'),
  thisRound: text('Round', 'За раунд'),
  eliminated: text('Eliminated player', 'Выбывший участник'),
  noRounds: text('No rounds were saved for this match.', 'Раунды этой партии не сохранились.'),
  round: text('Round', 'Раунд'),
  standings: text('Standings', 'Рейтинг за игру'),
  matrix: text('Scores by round', 'Очки по раундам'),
  survival: text(
    'Rank is based on survival. Scores include rounds after elimination.',
    'Места — по выживанию. Очки учитывают и раунды после выбытия.',
  ),
  sum: text('Total', 'Итого'),
  left: text('Left', 'Выход'),
  knockout: text('Knockout', 'Нокаут'),
  openThoughts: text('View AI thoughts for this round', 'Открыть мысли бота в этом раунде'),
  ranks: text('Ranks by round', 'Места после раундов'),
  rankHistory: text('Rank after each round', 'Место после каждого раунда'),
  chart: text('Rank chart', 'График мест'),
  highlight: text('Highlight a player on the chart', 'Выделить игрока на графике'),
  rank: text('Rank', 'Место'),
  roundMap: text('Round results map', 'Карта результатов раунда'),
  beforeElimination: text('Before elimination', 'До выбытия'),
  notRanked: text('Unranked', 'Вне зачёта'),
  profile: text('Profile and AI wins', 'Профиль и победы ИИ'),
  editProfile: text('Edit profile', 'Изменить профиль'),
  resetWins: text('Reset wins for', 'Сбросить победы'),
  shortRound: text('R', 'Р'),
  remaining: (alive: number, total: number) =>
    isRu ? `В борьбе за победу: ${alive} из ${total}` : `Still in play: ${alive} of ${total}`,
  roundTitle: (round: number) => (isRu ? `Результаты раунда ${round}` : `Round ${round} results`),
  archiveScale: (maximum: string) =>
    isRu
      ? `Шкала до ${maximum} очков. Для каждого раунда берём большее из двух значений — максимум за расстояние с учётом роста или лучший результат. В этой партии лимит бонуса за страну не записан.`
      : `Scale maximum: ${maximum}. Each round uses the higher of the maximum distance score with growth or the best actual score. The country bonus cap wasn’t recorded for this match.`,
  teamLimit: (round: boolean, maximum: string) =>
    isRu
      ? `Максимум за ${round ? 'раунд' : 'партию'} для каждой команды — ${maximum}`
      : `Maximum per team for the ${round ? 'round' : 'match'}: ${maximum}`,
  scoreSummary: (earned: string, capacity: string, percent: string) =>
    isRu
      ? `Всего набрано ${earned} из ${capacity} (${percent}). Серым показаны недобранные очки.`
      : `Total score: ${earned} of ${capacity} (${percent}). Gray shows missed points.`,
  pinFeedback: (points: string) =>
    isRu
      ? `Одна из ваших прежних меток принесла бы на ${points} больше.`
      : `One of your earlier pins would have scored ${points} more.`,
  openReplay: (country: string, round: number) =>
    isRu ? `Открыть разбор · ${country} · Р${round}` : `Open replay · ${country} · R${round}`,
  chartPoint: (name: string, round: number, rank: number) =>
    isRu ? `${name} · раунд ${round} · место ${rank}` : `${name} · round ${round} · rank ${rank}`,
};
