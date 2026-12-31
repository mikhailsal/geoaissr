import type { DifficultyPreset, PersonalityPreset } from '$shared/bot-tools';
import type { PlayedCamera } from '$shared/camera';
import type { CountryBonusSettings, RoundGrowthSettings } from '$shared/storage-schemas';
import { MAX_ROUND_SCORE } from '../../../shared/score';
import { formatNumberRu, formatPercentRu, formatPointsRu, formatRoundsRu } from './format';

export const PRESET_LABELS: Record<DifficultyPreset, string> = {
  novice: 'Новичок',
  amateur: 'Любитель',
  master: 'Мастер',
  custom: 'Свои настройки',
};

/** The shutter and both replays name the same draw, even for incomplete old records. */
export function formatRoundCamera(camera: PlayedCamera): string {
  const labels = {
    moving: RU.lobby.cameraMoving,
    stationary: RU.lobby.cameraStationary,
    nmpz: RU.lobby.cameraNmpz,
  };
  if (camera.mode !== 'blink') return labels[camera.mode];
  const parts: string[] = [RU.lobby.cameraBlink];
  if (camera.seconds !== undefined) parts.push(`${camera.seconds} с`);
  if (camera.movement) {
    const name = labels[camera.movement];
    parts.push(camera.movement === 'nmpz' ? name : name.toLowerCase());
  }
  return parts.join(' · ');
}

function notPressedReady(names: readonly string[]): string {
  return `${names.join(', ')} ${names.length === 1 ? 'ещё не нажал(а)' : 'ещё не нажали'} «Готов».`;
}

export const PERSONALITY_LABELS: Record<PersonalityPreset, string> = {
  neutral: 'Нейтральный',
  braggart: 'Хвастун',
  humble: 'Скромник',
  scientist: 'Учёный',
};

export const EFFORT_LABELS = {
  low: 'Низкий',
  medium: 'Средний',
  high: 'Высокий',
} as const;

export const RU = {
  appName: 'geoaissr',
  fakeModeBadge: 'Тестовый режим',
  connection: {
    reconnecting: (attempt: number) => `Связь потеряна. Переподключаемся, попытка ${attempt}`,
    reconnectFailed:
      'Не удаётся подключиться. Возможно, у хоста сменился адрес: попросите новую ссылку',
    backOnline: 'Снова на связи',
    replacedTab: 'Игра открыта в другой вкладке',
    hostOffline: 'Хост отключился. Ждём его возвращения',
    tunnelChanged: 'Адрес игры сменился. Отправьте друзьям новую ссылку',
    localOnly: 'Игра только на этом компьютере',
    checkingLink: 'Ссылка проверяется…',
  },
  join: {
    checkingLink: 'Проверяем ссылку…',
    noToken: 'Нужна пригласительная ссылка. Попросите её у хоста',
    invalidLink: 'Ссылка устарела или неверна. Попросите у хоста новую',
    serverUnreachable: 'Сервер не отвечает. Возможно, хост закрыл игру',
    retry: 'Повторить',
    nameLabel: 'Ваше имя',
    invalidName: 'Удалите из имени управляющие символы.',
    nameHint: 'От 1 до 20 символов',
    colorLabel: 'Цвет фишки',
    submitEnter: 'Войти',
    submitSpectate: 'Смотреть раунд',
    submitting: 'Входим…',
    nickTaken: 'Ник занят',
    nickTakenDisconnected: 'Для возвращения используйте код профиля на главной странице',
    colorTaken: 'Цвет уже занят',
    roomFull: 'Комната полна: 8 из 8',
    spectatorNotice: (round: number, total: number) =>
      `Идёт раунд ${round} из ${total}. Вы посмотрите его как зритель и сыграете со следующего`,
    reconnectHint: (names: readonly string[]) =>
      `Отключились: ${names.join(', ')}. Для возвращения используйте код профиля на главной странице`,
    narrowWarning: 'Игра рассчитана на компьютер. На телефоне играть неудобно',
    enterAnyway: 'Всё равно войти',
  },
  historyFilters: {
    title: 'Фильтры истории',
    reset: 'Сбросить',
    hint: 'Пустые поля не ограничивают выбор. Давность проверяется для всех, остальные условия должны совпасть у одного и того же игрока. В списке достаточно одного совпадения.',
    invalid:
      'Введите целое число от 1 для дней и встреч или неотрицательное число для расстояния и времени.',
    minDays: 'Не встречались последние (дней)',
    missOverKm: 'Ошибка больше (км)',
    confirmAfterSec: 'Ответ позже (секунд)',
    encounters: 'Количество встреч',
    wrongCountry: 'Страна не угадана',
    modes: 'Прошлый режим',
    maps: 'Карта прошлой попытки',
    people: 'Кому подходят условия',
    any: 'Хотя бы один',
    majority: 'Большинство',
    all: 'Все',
  },
  lobby: {
    offlineTag: 'отключился',
    copyInvite: 'Скопировать приглашение',
    copiedInvite: 'Скопировано',
    roundsLabel: 'Раунды',
    durationLabel: 'Время раунда (с)',
    cameraMode: 'Режим панорамы',
    cameraMoving: 'С движением',
    cameraStationary: 'Без движения',
    cameraNmpz: 'NMPZ',
    cameraBlink: 'Blink',
    blinkSeconds: 'Время просмотра панорамы (с)',
    cameraBlinkHint: 'Панорама исчезнет, но ставить точку и отвечать можно с начала раунда.',
    cameraMovingHint: 'Можно перемещаться по улице, поворачивать и приближать панораму.',
    cameraStationaryHint: 'Можно поворачивать и приближать панораму, но нельзя перемещаться.',
    cameraNmpzHint: 'Один кадр для всех, без движения, поворота и приближения.',
    showMatchStandings: 'Показывать рейтинг между раундами',
    countryBonusEnabled: 'Множитель за угаданную страну',
    countryMultiplier: 'Множитель',
    countryScoreCap: 'Потолок умножения (очки)',
    countryBonusHint:
      'Бонус действует одинаково для людей и ИИ. За метку в правильной стране очки умножаются до указанного потолка. Если базовый результат выше потолка, он сохраняется.',
    roundGrowthEnabled: 'Рост очков к концу партии',
    roundGrowthPercent: 'Прирост за раунд (%)',
    roundGrowthStartRound: 'Начиная с раунда',
    roundGrowthHint: (percent: number, start: number, rounds: number, lastMax: number) =>
      start > rounds
        ? `В партии ${formatRoundsRu(rounds)}, а очки растут не раньше второго: прироста не будет.`
        : `С раунда ${start} каждый раунд стоит на ${percent}% больше предыдущего, потолок бонуса за страну растёт так же. В последнем раунде за расстояние можно получить до ${formatNumberRu(lastMax)} очков вместо ${formatNumberRu(MAX_ROUND_SCORE)}.`,
    pushEnabled: 'Пуш: сократить время после ответа',
    pushSecondsLabel: 'Оставить после пуша (с)',
    pushSecondsHint: 'От 1 до 60 с',
    allowBotPush: 'Разрешить ИИ пушить',
    mapLabel: 'Карта',
    mapEmptyInRegion: 'нет в выбранном регионе',
    regionLabel: 'Регион',
    regionCountriesGroup: 'Страны',
    regionSearchLabel: 'Поиск региона или страны',
    regionSearchPlaceholder: 'Начните печатать: страна или регион',
    regionNothingFound: 'Ничего не найдено. На этой карте такой страны нет',
    regionEmptyOnMap: 'нет на выбранной карте',
    waitWindowLabel: 'Ожидание ИИ (с)',
    waitWindowHint: 'но не раньше 60-й секунды',
    pushedWaitWindowHint: (seconds: number) => `После пуша у ИИ останется не больше ${seconds} с.`,
    minDurationBumpNotice: 'Длительность поднята до 60 с для партии с ИИ',
    startBtn: 'Начать',
    preparingFirstRound: 'Готовим раунд…',
    quotaResetPrompt:
      'Расход за месяц неизвестен: файл квоты повреждён. Сверьте расход в Cloud Console',
    quotaResetAction: 'Начать счёт с нуля',
    advanced: 'Дополнительно',
    turnZeroLabel: 'Только стартовые снимки',
    turnHint: 'Ход — это дополнительный взгляд или шаг сверх четырёх стартовых снимков',
    visionBtn: 'Проверить зрение',
    visionRunning: 'Проверяем зрение…',
    visionNotChecked: 'Не проверено на этих настройках',
    agyPrivacyWarning: 'Читает файлы владельца; не храните секреты в домашнем каталоге',
    removeBot: 'Удалить',
    endMatchMenu: 'Завершить партию',
    endMatchConfirm: (played: number, total: number) =>
      `Завершить? Сыграно ${played} из ${total} раундов`,
    confirmEndBtn: 'Завершить',
    cancelBtn: 'Отмена',
    viewingFinal: 'Смотрит итоги',
    readyBtn: 'Я готов',
    ready: 'Готов',
    unready: 'Не готов',
    prompt: 'Вы не готовы',
    promptAction: 'Вы не готовы. Подтвердить готовность',
    allWaiting: 'Все ждут вас',
    actionFailed: 'Не получилось. Повторите',
    actionArea: 'Начало партии',
    waitForHost: (name?: string) => (name ? `Ждём хоста: ${name}` : 'Ждём хоста'),
    notReadyBody: (names: string[], unready: string[] = []) => {
      const readers = `${names.join(', ')} ${names.length === 1 ? 'ещё смотрит' : 'ещё смотрят'} итоги партии.`;
      return [readers, unready.length ? notPressedReady(unready) : '', 'Точно начинаем новую игру?']
        .filter(Boolean)
        .join(' ');
    },
  },
  round: {
    blinkTimer: (seconds: number) => `Панорама · ${seconds} с`,
    blinkExpired: 'Время вышло, дальше по памяти',
    nmpzFrame: 'Общий кадр панорамы NMPZ',
    nmpzReport: 'Сообщить о проблеме с изображением',
    nmpzHdFallback: 'Детальная панорама не загрузилась. Показан запасной кадр.',
    nmpzDownloadError: 'Не удалось загрузить общий кадр',
    nmpzDownloadRetry: 'Загрузить кадр снова',
    roundTitle: (cur: number, total: number) => `раунд ${cur} из ${total}`,
    /** The round's total growth over round 1: at 5 % round 3 reads «очки +10,3%». */
    growthTag: (factor: number) => `очки +${formatPercentRu((factor - 1) * 100)}%`,
    countryRule: (rules: CountryBonusSettings) =>
      rules.countryBonusEnabled
        ? `за страну ×${String(rules.countryMultiplier).replace('.', ',')}, потолок умножения ${formatPointsRu(rules.countryScoreCap)}`
        : 'без бонуса за страну',
    growthRule: (growth: RoundGrowthSettings) =>
      `рост очков +${growth.roundGrowthPercent}% за раунд с раунда ${growth.roundGrowthStartRound}`,
    growthTitle: (max: number) =>
      `Очки раунда выросли: за расстояние до ${formatNumberRu(max)} вместо ${formatNumberRu(MAX_ROUND_SCORE)}`,
    loadingPano: 'Загружаем панораму…',
    loadingResults: 'Подводим итоги раунда…',
    waitingForPlayers: (names: readonly string[]) => `Ждём: ${names.join(', ')}`,
    prepFailedHost: 'Панорама не найдена',
    prepFailedGuest: 'Раунд не начался. Хост решает, что делать',
    guessBtn: 'Угадать',
    submittingBtn: 'Отправляем…',
    placePinPrompt: 'Поставьте метку на карте',
    pinSaved: 'Метка сохранена: засчитается, если время выйдет',
    answerAccepted: (confirmed: number, total: number) =>
      `Ответ принят. Ответили ${confirmed} из ${total}`,
    offlineNoChanges: 'Нет связи: изменения не отправлены',
    timeUpSavedPin: 'Время вышло. Засчитана ваша метка',
    timeUpNoAnswer: 'Время вышло. Ответа нет: 0 очков',
    allHumansAnsweredAiThinking: 'Все ответили. ИИ думают',
    panoError: 'Панорама не загрузилась',
    mapsBlocked:
      'Google Maps не загрузился. Отключите блокировщик для этого сайта и обновите страницу',
    mapLoadError: 'Карта не загрузилась',
    spectatorRound: 'Вы зритель. Играете со следующего раунда',
    spectatorFinalRound: 'Вы зритель до конца партии',
    openMapBtn: 'Карта',
    closeMapBtn: 'Скрыть карту',
    mapSize: 'Размер карты',
    shrinkMap: 'Уменьшить размер карты',
    enlargeMap: 'Увеличить размер карты',
    pinMapSize: 'Зафиксировать размер карты',
    unpinMapSize: 'Снять фиксацию размера карты',
    answeredTag: 'ответил',
    abortedTag: 'оборван',
    loadingTag: 'загружает панораму',
  },
  playStyle: {
    label: 'Стиль игры',
    intuit: 'Интуит',
    detective: 'Детектив',
    brain: 'Мозг',
    eyes: 'Глаза',
    intuitHint: 'Один процесс: сам смотрит кадры и ставит точку',
    detectiveHint:
      'Два процесса: «глаза» видят кадры и описывают их, «мозг» кадров не видит, рассуждает по описаниям и ставит точку. Токены считаются за оба. «Проверить зрение» проверяет глаза',
    minBudgetHint: (minSec: number) => `Детективу нужно не меньше ${minSec} с`,
    detectiveNmpz: 'В NMPZ глаза описывают один общий кадр, а мозг ставит точку по описанию.',
    fallbackBudget: (roundSec: number, minSec: number) =>
      `Раунд длится ${roundSec} с, а Детективу нужно не меньше ${minSec} с: в этой партии бот сыграет как Интуит`,
    eyesLegend: 'Глаза детектива',
    eyesHarness: 'CLI-харнесс глаз',
    eyesModel: 'Модель глаз',
    eyesSameAsBrain: (harness: string, model: string) => `как у мозга (${harness} · ${model})`,
    eyesEffort: 'Усилия глаз (effort)',
    eyesHint:
      'Глаза описывают кадры: обычно хватает низких усилий, и они отвечают быстрее. Усилия мозга задаются ниже',
    brainEffort: 'Усилия мозга (effort)',
    brainHarness: 'CLI-харнесс мозга',
    brainModel: 'Модель мозга',
    isolationUnconfirmed:
      'Изоляция зрения не подтверждена: защита agy не оставила записей, и мозг мог открыть кадры глаз',
  },
  results: {
    correctCountry: 'Правильный ответ:',
    noAnswersAtAll: 'Никто не ответил',
    noHumanAnswer: 'нет ответа, 0',
    noBotGuess: 'нет догадки',
    nextBtn: 'Дальше',
    waitHostNext: 'Хост запустит следующий раунд',
    waitHostFinal: 'Хост покажет итоги',
    finalBtn: 'К итогам',
    finalPending: 'Открываем итоги…',
    nextPending: 'Переходим к раунду…',
    readyPending: 'Отправляем…',
    actionFailed: 'Действие не выполнено. Попробуйте ещё раз.',
    readyBtn: 'Готов',
    readyDone: 'Вы готовы',
    readyMark: 'готов',
    readyCount: (ready: number, total: number) => `Готовы: ${String(ready)} из ${String(total)}`,
    notReadyTitle: 'Не все готовы',
    notReadyBody: (names: string[]) => `${notPressedReady(names)} Точно запускаем?`,
    notReadyGo: 'Запускать',
    notReadyCancel: 'Отмена',
    notReadyConfirm: 'Я уверен',
    whyBtn: 'почему?',
    hideWhyBtn: 'свернуть',
    noMovesMade: 'Ходов не делал, ответил по стартовым снимкам',
  },
  final: {
    winnerHuman: (name: string) => `Победил: ${name}`,
    winnerAi: (name: string) => `Победил ИИ: ${name}`,
    bestHuman: (name: string) => `Лучший из людей: ${name}`,
    tieHeading: (names: readonly string[]) => `Места поделили: ${names.join(', ')}`,
    earlyFinish: (played: number, planned: number) => `Сыграно ${played} из ${planned} раундов`,
    emptyFinal: 'Партия завершена до первого результата',
    backToLobby: 'В лобби',
    lobbyPending: 'Возвращаемся в лобби…',
    botCardPending: 'Загружаем мысли бота…',
    botCardFailed: 'Не удалось загрузить мысли бота.',
    matchWriteErr: 'Партия не записана в историю. На экране итог верный',
  },
} as const;
