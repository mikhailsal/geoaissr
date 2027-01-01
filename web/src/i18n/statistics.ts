import { formatNumber, pluralizeRu } from './format';
import { isRu, text } from './locale';
import { getParticipantColor, type ParticipantColorId } from '../../../shared/colors';

export const stats = {
  title: text('Statistics', 'Статистика'),
  lobby: text('Back to lobby', 'В лобби'),
  overview: text('Overview', 'Обзор'),
  history: text('Past games', 'Прошлые игры'),
  winsTable: text('Wins table', 'Таблица побед'),
  section: text('Statistics section', 'Раздел статистики'),
  backToList: text('Back to game list', 'К списку игр'),
  saving: text('Saving changes…', 'Сохраняем изменения…'),
  saveError: text('Could not confirm changes.', 'Не удалось подтвердить изменения.'),
  retry: text('Retry', 'Повторить'),
  selectGame: text('Choose a game', 'Выбор партии'),
  selectPlayer: text('Choose a player', 'Выбор игрока'),
  loadingStats: text('Loading statistics…', 'Загружаем статистику…'),
  loadError: text('Could not load statistics.', 'Не удалось загрузить статистику.'),
  noExcluded: text('No excluded games yet.', 'Исключённых партий пока нет.'),
  backToHistory: text('Back to past games', 'К прошлым играм'),
  noResults: text(
    'No games match this filter. Try another filter or restore games from Excluded.',
    'Нет партий по этому фильтру. Смените фильтр или верните партии из раздела «Исключённые».',
  ),
  empty: text(
    'Play your first game to see statistics and review rounds.',
    'Сыграйте первую партию, чтобы увидеть статистику и разобрать раунды.',
  ),
  excludedGames: text('Excluded games', 'Исключённые партии'),
  gameError: text('Could not load game.', 'Не удалось загрузить партию.'),
  loadingGame: text('Loading game…', 'Загружаем партию…'),

  allGames: text('All games', 'Все партии'),
  completed: text('Completed', 'Завершённые'),
  unfinished: text('Unfinished', 'Незавершённые'),
  allExcluded: text('All excluded games · no filters', 'Все исключённые партии · без фильтров'),
  include: text('Games to include', 'Какие партии учитывать'),
  excluded: text('Excluded', 'Исключённые'),

  results: text('Game results', 'Результаты партий'),
  date: text('Date', 'Дата'),
  mode: text('Mode', 'Режим'),
  rounds: text('Rounds', 'Раунды'),
  rank: text('Rank', 'Место'),
  points: text('Points', 'Очки'),
  avgDistance: text('Average distance', 'Средняя дистанция'),
  countryHits: text('Countries guessed', 'Угадано стран'),
  actions: text('Actions', 'Действия'),
  myRank: text('My rank', 'Моё место'),
  solo: text('Solo game', 'Одиночная игра'),
  growth: text(' · with score growth', ' · с ростом очков'),
  nextError: text('Could not load the next page.', 'Не удалось загрузить следующую страницу.'),
  loading: text('Loading…', 'Загружаем…'),
  showMore: text('Show more', 'Показать ещё'),
  gameActions: text('Game actions', 'Действия с партией'),
  restore: text('Restore to statistics', 'Вернуть в статистику'),
  exclude: text('Exclude from statistics', 'Исключить из статистики'),
  private: text(
    'Only affects your statistics. The wins table stays the same.',
    'Только для вас. Таблица побед не изменится.',
  ),

  summary: text('Summary', 'Сводка'),
  sharedGames: text('Games together', 'Совместные партии'),
  answered: text('Answered', 'Ответов'),
  skipped: text('No guess', 'Без ответа'),
  accuracy: text('Accuracy', 'За точность'),
  outOf: text('out of', 'из'),
  withoutBonuses: text('Average without bonuses', 'Среднее без бонусов'),
  toTarget: text('Distance to target', 'До цели'),
  medianAverage: text('Median · average', 'Медиана · в среднем'),
  correct: text('Correct country', 'В нужной стране'),
  noData: text('No data', 'Нет данных'),
  pointsPerRound: text('Points per round', 'Очков за раунд'),
  withBonuses: text('Includes bonuses and skipped rounds', 'С учётом бонусов и пропусков'),
  incomplete: text('Some records are incomplete.', 'В архиве есть неполные данные.'),
  incompleteDetail: text(
    'If rounds are missing, we use the game length. The exact number of skipped rounds is unknown.',
    'Если не все раунды сохранились, берём длину партии. Точное число пропусков неизвестно.',
  ),
  accuracySample: text('Guesses used for accuracy', 'Ответов для оценки точности'),
  medianSample: text('for the median', 'для медианы'),
  growthNote: text(
    'Averages exclude score growth when the extra points are known. Past games shows actual scores.',
    'Средние — без роста очков там, где известна надбавка. В «Прошлых играх» — фактический счёт.',
  ),
  scoring: text('How scores work', 'Как считаются результаты'),
  accuracyNote: text(
    'is your average distance score, scaled to the region. The smaller the region, the more the same error costs. Excludes skipped rounds, bonuses and score growth. Guesses counted:',
    '— средние очки за расстояние по шкале региона. Чем меньше регион, тем дороже тот же промах. Без пропусков, бонусов и роста. Учтено ответов:',
  ),
  median: text('Median', 'Медиана'),
  medianNote: text(
    'distance is the midpoint: half your guesses were this close or closer. A single distant guess affects it less than it affects the average. Distances recorded:',
    'делит промахи пополам: половина не дальше этой отметки. Один очень далёкий ответ меньше влияет на неё, чем на среднее. Сохранено расстояний:',
  ),
  countryNote: text(
    'is the share of guesses in the right country, counting only guesses with a known country result.',
    '— доля попаданий среди ответов, для которых известен результат проверки страны.',
  ),
  pointsNote: text(
    'is the average across rounds, not games. Country bonuses count when enabled. Skipped rounds score zero. Scores by country and mode use the same rules.',
    '— среднее по раундам, а не по партиям. Бонус за страну учитывается, если он действовал. Пропуск даёт ноль. Так же считаются очки по странам и режимам.',
  ),
  byMode: text('By mode', 'По режимам'),
  modeResults: text('Results by mode', 'Результаты по режимам'),

  you: text('You', 'Вы'),
  ai: text('AI', 'ИИ'),
  player: text('Player', 'Игрок'),
  playerGames: text('Games', 'Партий'),
  games: text('Games', 'Игры'),

  matchSummary: text('Match results', 'Итоги матча'),
  jumpToReplay: text('Go to replay', 'К разбору'),
  partialReplay: text(
    'Some guesses are missing. Final ranks and scores come from the match record. A dash means no data.',
    'В архиве сохранились не все ответы. Итоговые места и очки взяты из записи матча. Прочерк означает, что данных нет.',
  ),
  noPins: text(
    "Player pins weren't saved for this older game.",
    'В этой старой партии отметки игроков не сохранились.',
  ),
  noRounds: text('No rounds were saved for this game.', 'Раунды этой партии не сохранились.'),
  whoseResults: text('Whose results', 'Чьи результаты'),

  distance: text('Distance', 'Дистанция'),
  countries: text('Countries', 'Страны'),
  resultsTrend: text('Performance trends', 'Динамика результатов'),
  trend: text('Trends', 'Динамика'),
  chartSize: text('Games on chart', 'Количество игр на графике'),
  chartMetric: text('Chart metric', 'Показатель графика'),
  loadingGames: text('Loading games…', 'Загружаем игры…'),
  gamesError: text('Could not load games.', 'Не удалось загрузить игры.'),
  chartNote: text(
    'includes country bonuses and skipped rounds',
    'с бонусами за страну и пропусками',
  ),
  openGame: text('Open game', 'Открыть игру'),
  noMetric: text('No data for this metric.', 'Для этого показателя нет данных.'),
  topCountries: text('Top countries', 'Лучшие страны'),
  rankingThreshold: text(
    'Rankings appear after three rounds in one country.',
    'Рейтинг появится после трёх раундов в одной стране.',
  ),
  rankingNote: text(
    '3+ rounds · includes bonuses and skipped rounds',
    'От 3 раундов · с бонусами и пропусками',
  ),
  recent: text('Recent games', 'Недавние партии'),

  byCharacter: text('By character', 'По персонажам'),
  byModel: text('By model', 'По моделям'),
  allTime: text('All your saved games to date.', 'Ваши сохранённые партии за всё время.'),
  groupAI: text('Group AI by', 'Группировка ИИ'),
  withOthers: text('Only with other people', 'Только с другими людьми'),
  othersNote: text(
    'Only games with at least one other human player. AI players still count.',
    'Фильтр оставляет партии, где кроме вас играл хотя бы один человек. ИИ тоже идут в зачёт.',
  ),
  characterNote: text(
    'Each bot counts separately, even if several use the same model.',
    'Каждый бот учитывается отдельно, даже если у нескольких ботов одна модель.',
  ),
  modelNote: text(
    'If several bots used the same AI model, the game counts once for that model.',
    'Если несколько ботов играли на одной модели ИИ, для неё это одна партия.',
  ),
  winsNote: text(
    "We count completed games with at least two players. A tie for first counts as a game but nobody gets a win. In Damage, only players who started with HP count. The game filter and exclusions don't affect this table.",
    'Считаем завершённые партии с двумя и более участниками. Если первое место разделили, партия идёт в зачёт, но победу не получает никто. В режиме на выбывание учитываем только тех, кто начал матч с запасом HP. Фильтр и исключения на таблицу побед не влияют.',
  ),
  participant: text('Player', 'Участник'),
  wins: text('Wins', 'Победы'),
  winRate: text('Win rate', '% побед'),
  noHumanWins: text(
    'No completed games with other people yet.',
    'Пока нет завершённых партий с другими людьми.',
  ),
  noWins: text(
    'No completed games with opponents yet.',
    'Пока нет завершённых партий с соперниками.',
  ),

  allOpponents: text('All opponents', 'Все соперники'),
  humans: text('People only', 'Только люди'),
  bots: text('AI only', 'Только ИИ'),
  unknownCountry: text('Unknown country', 'Страна неизвестна'),
  pts: text('pts', 'очк.'),
  leading: text('Where you lead', 'Где вы впереди'),
  trailing: text('Where you trail', 'Где вы отстаёте'),
  tied: text('Tied', 'Поровну'),
  noComparisons: text('No comparison data', 'Нет данных для сравнения'),
  comparison: text('Opponent comparison', 'Сравнение с соперниками'),
  youVs: text('You and your opponents', 'Вы и соперники'),
  compareWith: text('Compare with', 'С кем сравнить'),
  compareNote: text(
    'Compare accuracy scores in the same rounds, without bonuses or score growth.',
    'Сравниваем очки за точность в одних и тех же раундах. Без бонусов и роста.',
  ),
  gap: text('Gap per round', 'Разница за раунд'),
  yourAverage: text('Your average', 'Вы в среднем'),
  opponentsAverage: text('Opponents’ average', 'Соперники в среднем'),
  opponentAverage: text('Opponent’s average', 'Соперник в среднем'),
  commonRounds: text('Shared rounds', 'Общих раундов'),
  ahead: text('Ahead', 'Вы впереди'),
  behind: text('Behind', 'Вы позади'),
  sharedNote: text(
    'Only rounds where you and at least one selected opponent guessed count. If several did, we use their average for that round.',
    'Берём только раунды, где ответили вы и хотя бы один выбранный соперник. Если их несколько, сравниваем со средним за этот раунд.',
  ),
  gapThreshold: text(
    'Average gap per round. Highlights require at least 3 shared rounds in a country.',
    'Разница в среднем за раунд. В подборках — от 3 общих раундов в стране.',
  ),
  needShared: text(
    'Play at least 3 shared rounds in one country to see your strengths.',
    'Чтобы выделить сильные стороны, нужно хотя бы 3 общих раунда в одной стране.',
  ),
  sharedTies: text(
    'Your averages are tied in every country with 3 or more shared rounds.',
    'В странах с 3 и более общими раундами средний результат одинаковый.',
  ),
  gapByCountry: text('Gap by country', 'Разница по всем странам'),
  avgGap: text('Average gap per round.', 'Разница в среднем за раунд.'),
  noShared: text(
    'To compare scores, you and an opponent need to place pins in the same round and finish the game.',
    'Сравнение появится, когда вы и соперник поставите метки в одном раунде и завершите партию.',
  ),

  country: text('Country', 'Страна'),
  appearances: text('Appearances', 'Выпадала'),
  countryCorrect: text('Correct country', 'Страна угадана'),
  medianError: text('Median error', 'Промах · медиана'),
  countryResults: text('Results by country', 'Результаты по странам'),
  byCountry: text('By country · personal results', 'По странам · личный результат'),
  appearancesNote: text(
    'Appearances count every target in the country, even in skipped rounds. Correct guesses are out of guesses with a known country result. Error is the distance from the pin to the target.',
    '«Выпадала» — сколько раз цель была в этой стране, даже если ответа не было. Попадания — из ответов, для которых известен результат. Промах — по меткам на карте.',
  ),
  countryScores: text(
    'These are your average scores, not your lead over opponents. We include bonuses and skipped rounds but subtract known score growth. Highlights require at least 3 rounds.',
    'Здесь важен ваш средний счёт, а не отрыв от соперников. Учитываем бонусы и пропуски, вычитаем известную надбавку за рост. В подборках — от 3 раундов.',
  ),
  strongCountries: text('Strongest countries', 'Сильные страны'),
  weakCountries: text('Room for improvement', 'Над чем поработать'),
  countryThreshold: text(
    'Play at least 3 rounds in one country to compare average scores.',
    'Чтобы сравнить средние очки по странам, нужно хотя бы 3 раунда в одной стране.',
  ),
  allCountries: text('All countries', 'Все страны'),
  mixups: text('Countries you mix up', 'Какие страны вы путаете'),
  mixupNote: text(
    'The target is on the left and your final pin on the right. Counts show these mistakes out of all guesses checked for the target country.',
    'Слева — где была цель, справа — где оказалась ваша последняя метка. Показываем число таких ошибок из всех проверенных ответов по стране цели.',
  ),
  ambiguous: text(
    'Pins at sea or in ambiguous locations are not shown.',
    'Не показываем метки в море и точки, где нельзя однозначно определить страну.',
  ),

  finalBetter: text('Final pin better', 'Последняя лучше'),
  equalScore: text('Same score', 'Очки равны'),
  firstBetter: text('First pin better', 'Первая лучше'),
  round: text('Round', 'Раунд'),
  pinMoves: text('Pin movements', 'Перемещения метки'),
  pinTitle: text('First or final pin?', 'Первая или последняя метка?'),
  noMoves: text(
    'No pin movements recorded yet. Change your guess in a round to see a comparison here.',
    'Пока нет раундов с записанным перемещением метки. Здесь появится сравнение, когда вы измените ответ.',
  ),
  pinNote: text(
    'Only rounds where you changed your guess count. The difference is the final pin score minus the first.',
    'Только раунды, где вы меняли ответ. Считаем разницу: последняя метка минус первая.',
  ),
  finalWins: text('Final pin wins', 'Последняя выгоднее'),
  firstWins: text('First pin wins', 'Первая выгоднее'),
  tiedOverall: text('Tied overall', 'По сумме ничья'),
  over: text('across', 'за'),
  improved: text('Score improved', 'Очков стало больше'),
  pinPoints: text('Under game rules', 'Очки по правилам партии'),
  pinAverage: text(
    'on average per round with a pin change.',
    'в среднем за раунд со сменой метки.',
  ),
  noPinScores: text(
    'These games recorded distances but not score changes.',
    'В этих партиях сохранились расстояния, но не разница в очках.',
  ),
  sameDistance: text(
    'Average distance to the target stayed the same',
    'В среднем расстояние до цели не изменилось',
  ),
  finalDistance: text('On average, the final pin was', 'Последняя метка в среднем на'),
  closer: text('closer to the target', 'ближе к цели'),
  farther: text('farther from the target', 'дальше от цели'),
  onlyDistance: text(
    'Only distances are available for some rounds.',
    'Для части раундов известны только расстояния.',
  ),
  reviewRound: text('Open round replay', 'Открыть разбор раунда'),
  biggestGain: text('Biggest gain', 'Самый большой выигрыш'),
  biggestLoss: text('Biggest loss', 'Самая большая потеря'),

  absent: text('Did not play', 'Не участвовал'),
  missingRound: text('Round data not saved', 'Данные раунда не сохранились'),
  unranked: text('Unranked', 'Вне зачёта'),
  leftAfter: text('Left after round', 'Выход после раунда'),
  leftDuring: text('Left during round', 'Выход в раунде'),
  knockout: text('Knocked out in round', 'Нокаут в раунде'),
  panorama: text('Street View', 'Панорама'),
  topo: text('Topo map', 'Топокарта'),
  vegetation: text('Vegetation', 'Растительность'),
  replay: text('Game replay', 'Разбор партии'),
  showTrails: text('Show guess trails', 'Показать ход догадок'),
  noTrailData: text(
    'No pin movement data for this round',
    'В этом раунде нет данных о перемещениях меток',
  ),
  noTrails: text('No movements', 'Нет перемещений'),
  trailNote: text(
    'Distance to target: from the first pin (circle) to the final pin.',
    'Расстояние до ответа: от первой метки (кружок) до итоговой.',
  ),
  trails: text('Guess trails', 'Ход догадок'),
  scoreAfter: text('Score after round', 'Счёт после раунда'),
  noScore: text('Total score unavailable', 'Накопленный счёт недоступен'),
  roundPoints: text('Round points', 'Очки за раунд'),
  thisRound: text('This round', 'За раунд'),

  characterSections: text('Character sections', 'Разделы персонажа'),
  wardrobe: text('Wardrobe', 'Гардероб'),
  profile: text('Profile', 'Профиль'),
  aiSettings: text('AI settings', 'Настройки ИИ'),

  limitReached: text('Limit reached', 'Лимит исчерпан'),
  quotaDanger: text('May exceed limit', 'Риск превышения'),
  quotaWarn: text('Close to limit', 'На грани лимита'),
  quotaOK: text('Within monthly limit', 'Укладываемся в месяц'),
  day: text('day', 'сутки'),

  unknownDate: text('Unknown date', 'Дата неизвестна'),
  moving: text('Moving', 'с перемещением'),
  stationary: text('No Move', 'без перемещения'),
  shuffle: text('Random order', 'в случайном порядке'),
  ordered: text('In order', 'по очереди'),
  interrupted: text('Match interrupted', 'Матч прерван'),
  frameLobby: text('Open archived frames in the lobby', 'Архивные кадры можно открыть в лобби'),
  frameQuota: text(
    'Archived frames unavailable due to quota limits',
    'Архивные кадры сейчас недоступны по квоте',
  ),
  frameUnavailable: text('Frame unavailable', 'Кадр недоступен'),

  playerNumber: text('#', '№'),
  latestGames: (n: number) =>
    isRu ? `Последние ${formatNumber(n)} игр` : `Last ${formatNumber(n)} games`,
  allGamesCount: (n: number) =>
    isRu ? `Все игры (${formatNumber(n)})` : `All games (${formatNumber(n)})`,
  gameCount: (n: number) =>
    isRu
      ? pluralizeRu(n, 'игра', 'игры', 'игр')
      : `${formatNumber(n)} ${n === 1 ? 'game' : 'games'}`,
  times: (n: number) =>
    isRu
      ? pluralizeRu(n, 'раз', 'раза', 'раз')
      : `${formatNumber(n)} ${n === 1 ? 'time' : 'times'}`,
  more: (n: number) => (isRu ? `Ещё ${formatNumber(n)}` : `${formatNumber(n)} more`),
  rankChange: (change: number) => {
    const n = Math.abs(change);
    return isRu
      ? `${change > 0 ? 'Подъём' : 'Снижение'} на ${pluralizeRu(n, 'место', 'места', 'мест')} с прошлого раунда`
      : `${change > 0 ? 'Up' : 'Down'} ${formatNumber(n)} ${n === 1 ? 'place' : 'places'} since last round`;
  },
  place: (rank: number) => (isRu ? `${rank}-е место` : `Rank ${formatNumber(rank)}`),
};

const colors: Record<ParticipantColorId, string> = {
  'p-1': 'orange',
  'p-2': 'raspberry',
  'p-3': 'lilac',
  'p-4': 'purple',
  'p-5': 'blue',
  'p-6': 'teal',
  'p-7': 'emerald',
  'p-8': 'lime',
  'p-9': 'brown',
  'p-10': 'gray',
  'p-11': 'pink',
  'p-12': 'sky blue',
};
export function opponentColor(id: ParticipantColorId): string {
  return isRu ? getParticipantColor(id).labelRu : colors[id];
}
