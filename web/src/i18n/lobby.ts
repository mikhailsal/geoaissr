import type { AvatarGesture } from '../../../shared/avatar';
import { MAP_DESCRIPTIONS_RU, MAP_OPTION_NOTES_RU, type MapId } from '../../../shared/maps';
import { formatNumber, formatPoints, formatRounds, pluralizeRu } from './format';
import { isRu, text } from './locale';

export const lobby = {
  settings: text('Match settings', 'Настройки партии'),
  close: text('Close', 'Закрыть'),
  playerOffline: text('Player offline', 'Игрок не в сети'),
  freeSeat: text('Free seat', 'Освободить место'),
  stage: text('Lobby stage', 'Сцена лобби'),
  stagePages: text('Stage pages', 'Страницы сцены'),
  previous: text('Previous players', 'Предыдущие участники'),
  next: text('Next players', 'Следующие участники'),
  loading: text('Loading characters', 'Загрузка персонажей'),
  loadingTitle: text('Loading characters', 'Загружаем персонажей'),
  progress: text('Character loading progress', 'Готовность персонажей'),
  open: text('Open lobby', 'Открыть лобби'),
  count: (n: number, total: number) => (isRu ? `${n} из ${total}` : `${n} of ${total}`),
  players: text('Players', 'Игроки'),
  ai: text('AI', 'ИИ'),
  aiList: text('AI list', 'Список ИИ'),
  saved: text('Saved AI:', 'Сохранено ИИ:'),
  aiSlot: (slot: number, name: string) =>
    isRu ? `ИИ №${slot} · ${name}` : `AI #${slot} · ${name}`,
  characterGestures: text('Character gestures', 'Жесты персонажа'),
  character: text('My character', 'Мой персонаж'),
  aiSettings: text('AI settings', 'Настройки ИИ'),
  wardrobe: text('Open wardrobe', 'Открыть гардероб'),
  disabled: text('Disabled', 'Выключен'),
  offline: text('Offline', 'Не в сети'),
  you: text('You', 'Вы'),
  host: text('Host', 'Хост'),
  player: text('Player', 'Игрок'),
  ghost: text('Ghost', 'Призрак'),
  wins: (n: number, name: string) =>
    isRu ? `Побед за 6 часов: ${n} — ${name}` : `Wins in the last 6 hours: ${n} — ${name}`,
  gestures: text('Gestures', 'Жесты'),
  showEmotes: text('Show emotes', 'Показать эмоции'),
  showStunts: text('Show stunts', 'Показать трюки'),
  showOnStage: (name: string, gesture: string) =>
    isRu ? `Показать на сцене: ${name} — ${gesture}` : `Show on stage: ${name} — ${gesture}`,
  saveUnavailable: text('Saving is unavailable right now.', 'Сохранение пока недоступно.'),
  saveFailed: text('Could not save your avatar.', 'Не удалось сохранить аватар.'),
  addOff: text('The new AI will be disabled.', 'Новый ИИ будет выключен.'),
  overfull: (excess: number) =>
    isRu
      ? `Не хватает мест: ${excess}. Выключите лишних ИИ в списке.`
      : `Extra seats needed: ${excess}. Disable some opponents in the AI list.`,
  full: (max: number) =>
    isRu
      ? `Все ${max} мест в партии заняты. Чтобы включить ИИ, выключите другого.`
      : `All ${max} seats are taken. To enable an AI, disable another one.`,
  seats: (used: number, max: number) =>
    isRu ? `Места в партии: ${used} из ${max}` : `Seats: ${used} of ${max}`,
};

export const gestureLabels: Record<AvatarGesture, string> = {
  gg: text('Good game', 'Отличная игра'),
  laugh: text('Laugh', 'Смеяться'),
  cheer: text('Celebrate', 'Праздновать'),
  wave: text('Wave', 'Помахать'),
  think: text('Think', 'Задуматься'),
  joy: text('Tears of joy', 'Слёзы радости'),
  cool: text('Show off', 'Показать класс'),
  clap: text('Clap', 'Аплодисменты'),
  box: text('Boxing', 'Бокс'),
  spin: text('360° spin', 'Поворот на 360°'),
  jump: text('Jump', 'Прыжок'),
  flip: text('Flip', 'Сальто'),
  kick: text('Spinning kick', 'Вертушка'),
  split: text('Splits', 'Шпагат'),
  dance: text('Dance', 'Танец'),
  squat: text('Squats', 'Приседания'),
  jacks: text('Jumping jacks', 'Звёздочка'),
  prisyadka: text('Squat dance', 'Вприсядку'),
};

export const rules = {
  host: text('Changes take effect immediately', 'Изменения применяются сразу'),
  guest: text('Only the host can change the rules', 'Правила меняет хост'),
  disconnected: text(
    'Settings will be available when you reconnect',
    'Настройки доступны после восстановления связи',
  ),
  blocked: text('Why the match can’t start', 'Почему нельзя начать'),
  pause: text('Pause between rounds', 'Пауза между раундами'),
  manual: text('Until the host continues', 'До продолжения ведущим'),
  timed: text('For 5 seconds', 'На 5 секунд'),
  blocks: text('After a block of rounds', 'После блока раундов'),
  blockSize: text('Rounds per block', 'Раундов в блоке'),
  advanced: text('Additional rules', 'Дополнительные правила'),
  scoring: text('Scoring and rankings', 'Очки и рейтинг'),
  ending: text('End of round', 'Завершение раунда'),
  replyLanguage: text('AI reply language', 'Язык ответов ИИ'),
  quota: text('Monthly quota', 'Квота за месяц'),
  quotaOwner: text(
    'Only the server owner can confirm the shared quota reset in Rooms.',
    'Только владелец сервера может подтвердить сброс общей квоты в списке комнат.',
  ),
  changeMode: text(
    'Select another mode before deselecting this one.',
    'Чтобы сменить режим, сначала отметьте другой.',
  ),
  oneMode: text('One mode for the whole match.', 'Выбран один режим на всю партию.'),
  order: text('Round order', 'Порядок раундов'),
  shuffle: text('Shuffle', 'В случайном порядке'),
  inOrder: text('In order', 'По очереди'),
  shuffleHint: text(
    'Play each mode once, then reshuffle. The same mode never comes up twice in a row.',
    'Каждый режим по разу, затем перемешиваем заново. Два одинаковых подряд не выпадут.',
  ),
  cycle: (modes: string) =>
    isRu ? `По очереди: ${modes}. Затем сначала.` : `In order: ${modes}. Then repeat.`,
  modeHelp: text('How modes work', 'Как работают режимы'),
  still: text(
    'Everyone sees the same still image. You can place a pin and submit your guess even after it disappears.',
    'Все увидят один неподвижный кадр. Когда он исчезнет, по-прежнему можно ставить точку и отвечать.',
  ),
  growth: text('Increase points each round', 'Рост очков по раундам'),
  growthHint: (start: number, percent: number, max: number) =>
    isRu
      ? `Начиная с раунда ${start} очки и потолок бонуса за страну растут на ${percent}% за раунд. После раунда ${max} рост прекращается.`
      : `From round ${start} through round ${max}, points and the country bonus cap increase by ${percent}% each round.`,
  target: text('Target score', 'Цель (очки)'),
  health: text('Starting health', 'Начальное здоровье'),
  win: text('Win condition', 'Условие победы'),
  rounds: text('Fixed rounds', 'По количеству раундов'),
  score: text('Reach a target score', 'До достижения цели'),
  damage: text('Damage', 'Последний выживший'),
  scoreHint: text(
    'To win, reach or exceed the target score and finish the round in sole first place. If the lead is tied, play continues.',
    'Для победы нужно набрать не меньше указанного числа очков и закончить раунд единоличным лидером. При ничьей игра продолжается.',
  ),
  damageHint: text(
    'The last player standing wins. You need at least two players, including AI. Each round, you take damage equal to the gap between your score and the best surviving player’s score. At zero health, you can still play for points but can’t win. Leaving the room before the match ends drops your health to zero, even if you return. Closing the tab keeps your seat.',
    'Нужно минимум два игрока. ИИ тоже участвуют. Урон за раунд равен отставанию в очках от лучшего из выживших. Без здоровья можно играть за очки, но победить уже нельзя. Если покинуть комнату до конца матча, здоровье обнулится и не восстановится при возвращении. Закрытие вкладки сохраняет место.',
  ),
};

export const goals = {
  damage: text('Damage', 'На выбывание'),
  target: (target: number) =>
    isRu
      ? `До ${pluralizeRu(target, 'очка', 'очков', 'очков')}`
      : `First to ${formatPoints(target)}`,
  spectator: text(
    'You’re spectating. If the match continues, you’ll join next round',
    'Вы зритель. Если игра продолжится, вступите со следующего раунда',
  ),
  round: (n: number) => (isRu ? `раунд ${n}` : `Round ${n}`),
  unranked: text('Unranked', 'Вне зачёта'),
  pointsOnly: text('Unranked · points only', 'Вне зачёта · за очки'),
  out: text('Eliminated · points only', 'Выбыли · за очки'),
  end: (played: number, reached: boolean) => {
    const rounds = formatRounds(played);
    if (isRu)
      return `Завершить матч? Сыграно ${rounds}. ${reached ? 'Цель достигнута.' : 'Победителя не будет.'}`;
    return `End match? ${rounds} played. ${reached ? 'Goal reached.' : 'There will be no winner.'}`;
  },
  participants: text('Round participants', 'Участники раунда'),
  searching: text('searching…', 'ищет…'),
  turn: text('turn', 'ход'),
};

export const mapNotes: Readonly<Record<MapId, string>> = isRu
  ? MAP_OPTION_NOTES_RU
  : {
      standard: 'towns and random locations',
      wild: 'random locations, mostly rural',
      cities: 'population 500,000+',
      megacities: 'population 5 million+',
      capitals: 'national capitals only',
      airports: 'within 5 km of an airport',
      highlands: 'cities above 2,000 m',
      north: 'north of 60° N',
      retro: 'panoramas from before 2012',
      dejavu: 'familiar panoramas',
    };

export const mapDescriptions: Readonly<Record<MapId, string>> = isRu
  ? MAP_DESCRIPTIONS_RU
  : {
      standard:
        'Half the rounds are in cities and towns, half at random locations around the country',
      wild: 'Random locations weighted by country area, usually far from cities',
      cities: 'Densely built-up areas in cities with at least 500,000 residents',
      megacities: 'Only cities with at least 5 million residents',
      capitals: 'National capitals only',
      airports: 'Within 5 km of an airport with scheduled flights',
      highlands: 'Cities above 2,000 m with at least 100,000 residents',
      north: 'Only locations north of 60° N',
      retro: 'Panoramas captured before 2012',
      dejavu: 'Panoramas everyone in the match has seen before. AI doesn’t affect the selection',
    };

const presetLabels = new Map([
  ['Хорошо забытое старое', 'Long time no see'],
  ['Работа над ошибками', 'Learn from mistakes'],
  ['Урок географии', 'Geography lesson'],
  ['Все облажались', 'Everyone missed'],
  ['Второй шанс', 'Second chance'],
]);

export const dejavu = {
  preset: (name: string) => (isRu ? name : (presetLabels.get(name) ?? name)),
  updating: text('Updating shared panorama count…', 'Обновляем число общих панорам…'),
  shared: text('Shared panoramas:', 'Общих панорам:'),
  filtered: text('After filtering:', 'После фильтрации:'),
  shortage: (count: number, required: number, filtered: boolean) => {
    const counts = `${formatNumber(count)} available, ${formatNumber(required)} required`;
    return filtered
      ? `After filtering: ${counts}. Loosen the filters or reduce the number of rounds.`
      : `Not enough shared panoramas for Déjà Vu: ${counts}. Play a regular match with this group, reduce the number of rounds or change the region.`;
  },
  ghostDescription: text(
    'Play against recorded guesses on the same panoramas with the same camera rules and round timer.',
    'Сыграйте против записанных ответов на тех же панорамах с теми же правилами камеры и временем на раунд.',
  ),
  ghostHint: text(
    'You need at least one ghost. We use the latest matching guesses from games everyone played together. With push enabled, your guess can cut a ghost’s time short and vice versa.',
    'Нужен хотя бы один призрак. Берём последние подходящие ответы из общих партий всех игроков. Если включён пуш, ваш ответ может сократить время призраку, а его ответ — вам.',
  ),
  removeGhost: text('Remove ghost', 'Убрать призрака'),
  remove: text('Remove', 'Убрать'),
  add: text('Add ghost', 'Добавить призрака'),
  share: text(
    'Choose “My ghost” to show your past guesses to everyone in this match.',
    'Выберите «Мой призрак», чтобы показать свои прошлые ответы всем в этой партии.',
  ),
  full: text('All seats are taken.', 'Все места заняты.'),
  mine: text('My ghost', 'Мой призрак'),
  panoramas: text('Panoramas:', 'Панорам:'),
  unavailable: text(
    'No other ghosts available. Try changing the rules or region.',
    'Нет других доступных призраков. Попробуйте изменить правила или регион.',
  ),
};
