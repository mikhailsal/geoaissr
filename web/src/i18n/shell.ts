import type { AudioKind } from '../../../shared/audio-preferences';
import { isRu, language, text, type Language } from './locale';

// One-use links stay in memory while Auth switches languages without a page load.
function translator(selected: Language) {
  return (en: string, ru: string) => (selected === 'ru' ? ru : en);
}

export function languageTextFor(selected: Language) {
  const text = translator(selected);
  return {
    label: text('Interface language', 'Язык интерфейса'),
    reload: text('Reloads the page', 'Страница перезагрузится'),
    afterForm: text(
      'The page reloads after you sign in or create an account',
      'Страница перезагрузится после входа или создания аккаунта',
    ),
    russian: 'Русский',
    english: 'English',
    failed: text(
      'Could not save your language. Allow site storage and try again.',
      'Не удалось сохранить язык. Разрешите сайту хранить данные и попробуйте ещё раз.',
    ),
  };
}

export const languageText = languageTextFor(language);

export function shellTextFor(selected: Language) {
  const text = translator(selected);
  return {
    profile: text('Profile', 'Профиль'),
    account: text('Account', 'Аккаунт'),
    close: text('Close', 'Закрыть'),
    signOut: text('Sign out', 'Выйти'),
    signIn: text('Sign in', 'Войти'),
    confirmSignIn: text('Confirm sign-in', 'Подтвердите вход'),
    profileCode: text('Profile code', 'Код профиля'),
    copyBeforeReload: text(
      'This browser hasn’t saved your profile code. Copy it before switching languages on the sign-in page. You’ll need it to sign back in.',
      'Браузер не сохранил ваш код профиля. Скопируйте его перед сменой языка на странице входа. Код понадобится для повторного входа.',
    ),
    newPassword: text('New password', 'Новый пароль'),
    savePassword: text('Save password', 'Сохранить пароль'),
    sessionFailed: text('Could not end the session.', 'Не удалось завершить сеанс.'),
    rooms: text('Rooms', 'Комнаты'),
    room: text('Room', 'Комната'),
    backToRooms: text('Back to rooms', 'К комнатам'),
    leaveRoom: text('Leave room', 'Покинуть комнату'),
    closeRoom: text('Close room', 'Закрыть комнату'),
    loading: text('Loading…', 'Загрузка…'),
    gotIt: text('Got it', 'Понятно'),
  };
}

export const shellText = shellTextFor(language);

export function entryTextFor(selected: Language) {
  const text = translator(selected);
  return {
    passwordChanged: text(
      'Password changed. Sign in with your new password.',
      'Пароль изменён. Войдите с новым паролем.',
    ),
    resetPassword: text('Reset password', 'Сброс пароля'),
    firstOwner: text('First owner', 'Первый владелец'),
    createAccount: text('Create account', 'Создать аккаунт'),
    signIn: text('Sign in to GeoAIssr', 'Вход в GeoAIssr'),
    username: text('Username', 'Логин'),
    password: text('Password', 'Пароль'),
    optional: text(' (optional)', ' (необязательно)'),
    optionalName: text('In-game name (optional)', 'Имя в игре (необязательно)'),
    passwordLength: text('Password: 8 to 256 characters.', 'Пароль: от 8 до 256 символов.'),
    toSignIn: text('Back to sign-in', 'Ко входу'),
    haveCode: text('I have a profile code', 'У меня есть код профиля'),
    hostRequired: text(
      'To sign in as the host, use the host profile code or the private link from the server terminal.',
      'Для входа хоста нужен код профиля хоста или личная ссылка из терминала сервера.',
    ),
    invalidCode: text('Invalid profile code.', 'Неверный код профиля.'),
    unavailable: text(
      'Profiles are temporarily unavailable. Try again later.',
      'Профили временно недоступны. Попробуйте позже.',
    ),
    refresh: text(
      'Reload the page to continue signing in.',
      'Обновите страницу, чтобы продолжить вход.',
    ),
    name: text('In-game name:', 'Игровое имя:'),
    codeLogin: text('Sign in with a code', 'Войти по коду'),
    returnToProfile: text(
      'Enter your code to return to your profile.',
      'Введите код, если хотите вернуться в свой профиль.',
    ),
    savedCode: text(
      'Enter your saved profile code. To create a new profile, open an invitation link.',
      'Введите сохранённый код профиля. Для нового профиля откройте ссылку приглашения.',
    ),
    codeLength: text(
      'Enter the 32 hexadecimal characters of your code.',
      'Введите 32 шестнадцатеричных символа кода.',
    ),
    backToProfile: text('Back to profile setup', 'Назад к созданию профиля'),
    newProfile: text('Create a new profile', 'Создать новый профиль'),
    retry: text('Try again', 'Попробовать снова'),
    hostSignIn: text('Host sign-in', 'Вход для хоста'),
    codeHint: text(
      'You only need a code to sign in to an existing profile.',
      'Код нужен только для входа в существующий профиль.',
    ),
    placeholder: text('e.g. Alex', 'Например, Оля'),
  };
}

export const entryText = entryTextFor(language);

export const roomText = {
  seatLost: text(
    'The room has closed or your seat is no longer available.',
    'Комната закрыта или место больше не доступно.',
  ),
  joinFailed: text('Could not join the room.', 'Не удалось войти в комнату.'),
  confirmClose: text('Close the room for all players?', 'Закрыть комнату для всех игроков?'),
  navigation: text('Room navigation', 'Навигация комнаты'),
  leaveWarning: text(
    'In Damage mode, leaving the room before the match ends permanently reduces your health to zero.',
    'В режиме «Последний выживший» выход из комнаты до конца матча обнулит здоровье без возможности восстановления.',
  ),
  keepSeat: text('“Back to rooms” keeps your seat.', '«К комнатам» сохранит ваше место.'),
  missing: text(
    'The room at this link is no longer available.',
    'Комната по этой ссылке больше недоступна.',
  ),
  chooseAnother: text('Choose another room from the list.', 'Выберите другую комнату из списка.'),
  dismiss: text('Dismiss notification', 'Закрыть уведомление'),
  lobby: text('Lobby', 'Лобби'),
  loading: text('Preparing', 'Подготовка'),
  active: text('Round in progress', 'Идёт раунд'),
  results: text('Round results', 'Итоги раунда'),
  final: text('Final results', 'Финал'),
  resetQuota: text('Reset quota for all rooms', 'Сброс квоты для всех комнат'),
  usageWarning: text(
    'This month’s usage may be incomplete. Check usage in Google Cloud Console before confirming.',
    'Расход за месяц может быть неполным. Перед подтверждением сверьте расход в Google Cloud Console.',
  ),
  confirmReset: text('Confirm quota reset', 'Подтвердить сброс квоты'),
  game: text('Game', 'Игра'),
  players: text('Players:', 'Игроки:'),
  name: text('Room name', 'Название комнаты'),
  previousName: text('Last room name', 'Последнее название'),
  basedOnName: text('Based on your name', 'По вашему имени'),
  defaultName: text('Default', 'По умолчанию'),
  previous: text('Last used', 'Последнее'),
  loadingRooms: text('Loading rooms…', 'Загрузка комнат…'),
  yourRoom: text('Your room', 'Ваша комната'),
  youHost: text('You’re the host', 'Вы — хост'),
  host: text('Host', 'Хост'),
  returnToRoom: text('Return to room', 'Вернуться в комнату'),
  newRoom: text('New room', 'Новая комната'),
  whereTo: text('Where to?', 'Куда поедем?'),
  create: text('Create room', 'Создать комнату'),
  noOpen: text('No open rooms yet', 'Пока нет открытых комнат'),
  emptyHint: text(
    'Rooms will appear here when a host creates one.',
    'Когда хост создаст комнату, она появится здесь.',
  ),
  others: text('Other rooms', 'Другие комнаты'),
  open: text('Open rooms', 'Открытые комнаты'),
  available: text('Seats available', 'Есть места'),
  full: text('No seats available', 'Нет свободных мест'),
  noOthers: text('No other rooms yet', 'Других комнат пока нет'),
  noneAvailable: text('No rooms with seats available', 'Нет комнат со свободными местами'),
  showAll: text('Show all', 'Показать все'),
  notResponding: text('Room not responding', 'Комната не отвечает'),
  connecting: text('Connecting to room…', 'Подключаемся к комнате…'),

  close: (name: string) => (isRu ? `Закрыть комнату «${name}»` : `Close room “${name}”`),
  join: (name: string) => (isRu ? `Войти в комнату «${name}»` : `Join room “${name}”`),
  revoked: (name: string) =>
    isRu
      ? `Комната «${name}» закрыта: у ведущего отозваны права хоста.`
      : `“${name}” closed because the host lost hosting privileges.`,
  createHint: (owned: boolean, name: string) =>
    isRu
      ? `Чтобы создать новую комнату, ${owned ? 'закройте' : 'покиньте'} «${name}».`
      : `To create a new room, ${owned ? 'close' : 'leave'} “${name}” first.`,
  reserved: (owned: boolean) =>
    isRu
      ? `Ваше место сохранено. Чтобы войти в другую комнату, ${owned ? 'закройте' : 'покиньте'} текущую.`
      : `Your seat is reserved. To join another room, ${owned ? 'close' : 'leave'} your current room first.`,
};

export function accountErrorsFor(selected: Language) {
  const text = translator(selected);
  return {
    failedRequest: text(
      'Request failed. Check your details and try again.',
      'Не удалось выполнить запрос. Проверьте данные и попробуйте ещё раз.',
    ),
    noConnection: text(
      'Cannot reach the server. Try again.',
      'Нет связи с сервером. Попробуйте ещё раз.',
    ),
  };
}

export const accountText = {
  created: text('Profile created. You’re in the game.', 'Профиль создан. Вы уже в игре.'),
  keepCode: text(
    'Save your profile code to sign in from another device or with a new link.',
    'Сохраните код профиля, если хотите войти с другого устройства или по новой ссылке.',
  ),
  showCode: text('Show code', 'Показать код'),
  ...accountErrorsFor(language),
  changed: text(
    'The account has changed. Reload the page.',
    'Аккаунт изменился. Обновите страницу.',
  ),
  privateLink: text(
    'Share this link only with the invited player.',
    'Передайте ссылку только приглашённому игроку.',
  ),
  revoked: text('Invitation revoked.', 'Приглашение отозвано.'),
  updated: text('Permissions updated.', 'Права обновлены.'),
  invite: text('Invite player', 'Пригласить игрока'),
  edit: text('Edit profile', 'Изменить профиль'),
  editHint: text(
    'You can change your name and color in the lobby or on the final results screen.',
    'Имя и цвет можно изменить в лобби или в итогах партии.',
  ),
  toRoom: text('Back to room', 'К комнате'),
  singleUse: text('One-time link', 'Одноразовая ссылка'),
  changePassword: text('Change password', 'Изменить пароль'),
  currentPassword: text('Current password', 'Текущий пароль'),
  signInAgain: text(
    'After changing your password, you’ll need to sign in again on all devices.',
    'После смены пароля потребуется войти снова на всех устройствах.',
  ),
  revokeInvite: text('Revoke invitation', 'Отозвать приглашение'),
  inviteCode: text('Invitation link or code', 'Ссылка или код приглашения'),
  revoke: text('Revoke', 'Отозвать'),
  manage: text('Manage players', 'Управление игроками'),
  refresh: text('Refresh list', 'Обновить список'),
  owner: text('Owner', 'Владелец'),
  revokeHost: text('Revoke hosting privileges', 'Отозвать права хоста'),
  grantHost: text('Grant hosting privileges', 'Дать права хоста'),
  resetLink: text('Create reset link', 'Выдать ссылку сброса'),
  signOut: text('Sign out of account', 'Выйти из аккаунта'),
  signOutAll: text('Sign out on all devices', 'Выйти на всех устройствах'),
  copied: text('Code copied.', 'Код скопирован.'),
  copyFailed: text(
    'Could not copy the code. Select it and copy it manually.',
    'Не удалось скопировать. Выделите код и скопируйте вручную.',
  ),
  copyCode: text('Copy code', 'Скопировать код'),
  name: text('Name', 'Имя'),
  color: text('Color', 'Цвет'),
  save: text('Save', 'Сохранить'),
  updateFailed: text(
    'Could not update your profile. Check your name and color.',
    'Не удалось изменить профиль. Проверьте имя и цвет.',
  ),
  confirmRevoke: (login: string) =>
    isRu
      ? `Отозвать права хоста у ${login}? Его комната закроется, а приглашения перестанут действовать.`
      : `Revoke hosting privileges for ${login}? Their room will close and their invitations will stop working.`,
  passwordLink: (login: string) =>
    isRu ? `Ссылка для сброса пароля: ${login}.` : `Password reset link for ${login}.`,
};

export const menuText = {
  invite: text('Invite', 'Пригласить'),
  invitation: text('Game invitation', 'Приглашение в игру'),
  copyFailed: text(
    'Could not copy the invitation. Copy the link manually and send it to your guests.',
    'Не удалось скопировать приглашение. Скопируйте ссылку вручную и отправьте её гостям.',
  ),
  guestLink: text('Guest link', 'Ссылка для гостей'),
  hostMenu: text('Host menu', 'Меню хоста'),
  menu: text('Menu', 'Меню'),
  sound: text('Sound and music', 'Звук и музыка'),
  versionMeter: text('Version and frame rate', 'Версия и счётчик кадров'),
  hostActions: text('Host actions', 'Действия хоста'),
  version: text('Game version', 'Версия игры'),
  toggleMeter: text('Show or hide the frame rate counter', 'Показать или скрыть счётчик кадров'),
  figureRate: text(
    'Frames per second: slowest avatar and page',
    'Кадров в секунду: самая медленная фигура и страница',
  ),
  pageRate: text('Frames per second: page', 'Кадров в секунду: страница'),
  figures: text('avatars', 'фигуры'),
  page: text('page', 'страница'),
  fps: text('fps', 'к/с'),
  waiting: text(
    'Waiting for the host to join the game.',
    'Хост ещё не вошёл в игру. Ждём его подключения.',
  ),
  filters: text(
    'Could not apply history filters. Check the values.',
    'Не удалось применить фильтры истории. Проверьте значения.',
  ),
  botFailed: text('Could not update the AI roster.', 'Не удалось изменить список ИИ.'),
  offline: text('No connection', 'Нет соединения'),
  timeout: text(
    'No response from the server. Check the AI roster.',
    'Нет ответа от сервера. Проверьте список ИИ.',
  ),
  mapAuth: text(
    'Google Maps JS key authorization failed (check the key and HTTP referrer restrictions)',
    'Ошибка авторизации ключа Google Maps JS (проверьте ключ и HTTP referrer ограничения)',
  ),
  pin: text('Pin', 'Метка'),
  openPanorama: text('Open panorama in Google Maps', 'открыть панораму в Google Maps'),
};

export function diagnosticTextFor(selected: Language) {
  const text = translator(selected);
  return {
    consent: text(
      'I agree to send diagnostics to the game server',
      'Согласен на отправку диагностики на сервер игры',
    ),
    about: text('About diagnostics', 'О диагностике'),
    summary: text(
      'To improve game stability and performance, the browser sends information about errors, frame rates, your browser, operating system and hardware to the server. This data is linked to your in-game name. Creating a room does not give you access to it.',
      'Для улучшения стабильности и производительности игры на сервер отправляются сведения об ошибках, частоте кадров, браузере, операционной системе и оборудовании. Данные связаны с вашим игровым именем. Создание комнаты не даёт доступа к этим данным.',
    ),
    more: text('Learn more', 'Подробнее'),
    title: text('Diagnostics', 'Диагностика'),
    required: text(
      'You must share diagnostics to play. After you join a room, your browser sends reports to the game server. The server links them to your in-game name and player ID. Creating a room does not give you access to this data. External analytics services do not receive it.',
      'Отправка диагностики обязательна для игры. После входа в комнату браузер отправляет отчёты на сервер игры. Сервер связывает их с вашим игровым именем и ID игрока. Создание комнаты не даёт доступа к этим данным. Внешние сервисы аналитики их не получают.',
    ),
    logged: text('The server logs:', 'Сервер сохраняет в журналах:'),
    errors: text(
      'Game version, game screen, error descriptions and short stack traces, worker failures, fallback to the main thread and loss of WebGL context.',
      'Версию игры, игровой экран, описания ошибок и короткие трассировки вызовов, сбои фоновых потоков, переход на основной поток и потерю контекста WebGL.',
    ),
    frames: text(
      'Frame rate summaries for the page and the slowest avatar on each game screen, the number of visible avatars and the rendering area size. Individual frames are not saved.',
      'Сводки частоты кадров страницы и самого медленного аватара по игровым экранам, число видимых аватаров и размер области отрисовки. Отдельные кадры не сохраняются.',
    ),
    system: text(
      'Browser and version, operating system, screen and window sizes, pixel density, display refresh rate, number of logical processors and reduced motion preference.',
      'Браузер и его версию, операционную систему, размеры экрана и окна, плотность пикселей, частоту обновления экрана, число логических процессоров и настройку уменьшения движения.',
    ),
    rendering: text(
      'WebGL2 and OffscreenCanvas support, avatar rendering mode, reason for switching to CPU rendering, graphics card name if available and number of worker threads.',
      'Поддержку WebGL2 и OffscreenCanvas, режим отрисовки аватаров, причину перехода на процессор, название видеокарты, если оно доступно, и число фоновых потоков.',
    ),
    maps: text(
      'The game reports Google Maps errors separately to alert other players. The server records the source and a limited error code.',
      'Об ошибках Google Карт игра сообщает отдельно, чтобы другие игроки знали о сбое. Сервер записывает источник и ограниченный код ошибки.',
    ),
    retention: text(
      'The server does not delete logs automatically. They remain on the server until its owner deletes them.',
      'Сервер не удаляет журналы автоматически. Они хранятся, пока их не удалит владелец сервера.',
    ),
  };
}

export const diagnosticText = diagnosticTextFor(language);

export const soundText = {
  resetSettings: text('Reset sound settings', 'Сбросить настройки звука'),
  reset: text('Reset', 'Сбросить'),
  retry: text('Retry saving', 'Повторить сохранение'),
  settings: text('Sound settings', 'Настройки звука'),
  music: text('Background music', 'Фоновая музыка'),
  effects: text('Sound effects', 'Звуковые эффекты'),
  channels: text('Audio channels', 'Каналы звука'),
  failed: text(
    'Could not save sound settings to your profile.',
    'Не удалось сохранить звук в профиле.',
  ),
  unmute: text('Unmute', 'Включить'),
  mute: text('Mute', 'Выключить'),
  volume: {
    music: text('Music volume', 'Громкость музыки'),
    effects: text('Sound effects volume', 'Громкость звуковых эффектов'),
  },
  decrease: {
    music: text('Decrease music volume', 'Уменьшить громкость музыки'),
    effects: text('Decrease sound effects volume', 'Уменьшить громкость звуковых эффектов'),
  },
  increase: {
    music: text('Increase music volume', 'Увеличить громкость музыки'),
    effects: text('Increase sound effects volume', 'Увеличить громкость звуковых эффектов'),
  },
  toggle: (kind: AudioKind, muted: boolean) =>
    isRu
      ? `${muted ? 'Включить' : 'Выключить'} ${kind === 'music' ? 'музыку' : 'звуковые эффекты'}`
      : `${muted ? 'Unmute' : 'Mute'} ${kind === 'music' ? 'music' : 'sound effects'}`,
};
