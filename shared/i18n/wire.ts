import { defineMessages } from './catalog.ts';

export const wire = defineMessages({
  // Accounts and requests
  signIn: ['Sign in to your account first.', 'Сначала войдите в аккаунт.'],
  denied: ['You don’t have permission to do that.', 'Недостаточно прав.'],
  tooManyAttempts: [
    'Too many attempts. Try again later.',
    'Слишком много попыток. Попробуйте позже.',
  ],
  hostPermission: [
    'Specify whether this account can create rooms.',
    'Укажите право на создание комнат.',
  ],
  sessionChanged: [
    'Your session changed. Check which account you’re signed in to.',
    'Сеанс изменился. Проверьте, в какой аккаунт вы вошли.',
  ],
  consentSaveFailed: [
    'Could not save your consent. Try again.',
    'Не удалось сохранить согласие. Попробуйте ещё раз.',
  ],
  accountCreated: [
    'Your account was created, but sign-in failed. Go to the sign-in page and enter the username and password you chose.',
    'Аккаунт создан, но войти не удалось. Перейдите ко входу и введите выбранные логин и пароль.',
  ],
  diagnosticsRequired: [
    'You must agree to send diagnostics to sign in.',
    'Для входа требуется согласие на отправку диагностики.',
  ],
  botLibraryOpenFailed: [
    'Could not load your AI list. Ask the server owner to check the saved list, then try creating the room again.',
    'Не удалось загрузить ваш список ИИ. Попросите владельца сервера проверить сохранённый список и попробуйте создать комнату снова.',
  ],
  botLibrarySaveFailed: [
    'Could not save your AI list. Try again. If the problem persists, reopen the room or contact the server owner.',
    'Не удалось сохранить ваш список ИИ. Попробуйте ещё раз. Если ошибка повторится, создайте комнату заново или обратитесь к владельцу сервера.',
  ],
  saveFailed: [
    'Could not save changes. Contact the server owner.',
    'Не удалось сохранить изменения. Сообщите владельцу сервера.',
  ],
  invalidCredentials: ['Invalid username or password.', 'Неверный логин или пароль.'],
  enrollmentFailed: [
    'Registration failed. Check your username, password and code.',
    'Регистрация не удалась. Проверьте логин, пароль и код.',
  ],
  passwordChangeFailed: [
    'Could not change your password. Check your details.',
    'Не удалось изменить пароль. Проверьте данные.',
  ],
  requestFailed: ['Could not complete the request.', 'Не удалось выполнить запрос.'],
  getRequired: ['Expected a GET request.', 'Ожидается GET.'],
  addressNotFound: ['Address not found.', 'Адрес не найден.'],
  postRequired: ['Expected a POST request.', 'Ожидается POST.'],
  originDenied: ['Requests from this address are not allowed.', 'Запрос с этого адреса запрещён.'],
  claimExpired: [
    'This registration attempt expired. Check your current account.',
    'Попытка регистрации устарела. Проверьте текущий аккаунт.',
  ],
  requestTooLarge: ['Request too large.', 'Запрос слишком большой.'],
  jsonRequired: ['Expected a JSON request.', 'Ожидается запрос в формате JSON.'],
  invalidJson: ['Invalid JSON.', 'Некорректный JSON.'],
  requiredFields: ['Fill in the required fields.', 'Заполните обязательные поля.'],

  // Room membership and administration
  roomChanged: [
    'The room changed. Reopen your profile.',
    'Комната изменилась. Откройте профиль заново.',
  ],
  profileLocked: [
    'You can change your name and color after the match ends.',
    'Имя и цвет можно изменить после окончания партии.',
  ],
  invalidProfile: ['Check your profile name and color.', 'Проверьте имя и цвет профиля.'],
  signInRequired: ['Sign-in required.', 'Требуется вход.'],
  joinFirst: ['Join the room first.', 'Сначала войдите в комнату.'],
  forbidden: ['Request forbidden.', 'Запрос запрещён.'],
  accountChanged: [
    'Your account changed. Reload the page.',
    'Аккаунт изменился. Обновите страницу.',
  ],
  quotaOwnerOnly: [
    'Only the server owner can confirm a quota reset.',
    'Только владелец сервера может подтвердить сброс квоты.',
  ],
  quotaResetNotNeeded: ['No quota reset is needed.', 'Сброс квоты не требуется.'],
  quotaResetFailed: [
    'Could not save the quota reset confirmation.',
    'Не удалось сохранить подтверждение сброса квоты.',
  ],
  profileSaving: ['Your profile is being saved.', 'Профиль сохраняется.'],
  closeHostOnly: ['Only the host can close the room.', 'Только ведущий может закрыть комнату.'],
  cannotHost: ['You don’t have permission to create rooms.', 'Нет права создавать комнаты.'],
  invalidRoomName: [
    'Enter a room name of up to 60 characters.',
    'Введите название комнаты до 60 символов.',
  ],
  leaveFirst: ['Leave your current room first.', 'Сначала выйдите из текущей комнаты.'],
  roomLimit: ['All rooms are in use. Try again later.', 'Все комнаты заняты. Попробуйте позже.'],
  leftRoom: [
    'You left the room. You can rejoin after the match ends.',
    'Вы вышли из комнаты. Вернуться можно после окончания партии.',
  ],
  roomFull: ['The room is full.', 'Комната заполнена.'],
  hostMustClose: ['As the host, you must close your room.', 'Ведущий должен закрыть свою комнату.'],
  roomClosed: ['The room is closed or does not exist.', 'Комната закрыта или не существует.'],

  // Connections, profiles and invitations
  upgradeFailed: ['WebSocket upgrade failed', 'Не удалось установить соединение WebSocket'],
  notFound: ['Not found', 'Не найдено'],
  tooManyFailures: ['Too many failed attempts', 'Слишком много неудачных попыток'],
  connectionLimit: ['Room connection limit reached', 'Достигнут лимит подключений к комнате'],
  pendingLimit: ['Too many pending connections', 'Слишком много ожидающих подключений'],
  playerJoining: [
    'A player is joining the room. Wait for them to join, then disable any extra bots.',
    'В комнату входит игрок. Дождитесь входа и отключите лишних ИИ.',
  ],
  tooManyChanges: [
    'Too many changes. Try again in a couple of seconds.',
    'Слишком много изменений. Повторите через пару секунд.',
  ],
  roomFullRetry: [
    'The room is full. Try joining again later.',
    'Комната заполнена. Попробуйте войти позже.',
  ],
  hostRequired: [
    'To sign in as the host, use the host profile code or the private link from the server terminal.',
    'Для входа хоста нужен код профиля хоста или личная ссылка из терминала сервера.',
  ],
  invalidProfileCode: ['Invalid profile code.', 'Неверный код профиля.'],
  invalidInvite: ['Invalid invitation link.', 'Недействительная ссылка приглашения.'],
  joinDiagnostics: [
    'Agree to send diagnostics to join.',
    'Для входа подтвердите отправку диагностики.',
  ],
  profileRegistered: [
    'This profile is already registered. Sign in with your profile code on the home page.',
    'Этот профиль уже зарегистрирован. Войдите по коду профиля на главной странице.',
  ],
  invalidName: [
    'Your name must be 1 to 20 characters long.',
    'Имя должно быть от 1 до 20 символов.',
  ],
  reloadToJoin: ['Reload the page to join the game.', 'Обновите страницу, чтобы войти в игру.'],
  newTab: ['Your profile was opened in a new tab.', 'Открыта новая вкладка с вашим профилем.'],
  profilesUnavailable: [
    'Profiles are temporarily unavailable. Try again later.',
    'Профили временно недоступны. Попробуйте позже.',
  ],
  authTimeout: ['Authentication timed out.', 'Превышено время ожидания авторизации.'],

  // Quota and vision checks
  processLimit: [
    'AI process limit reached. Try the check again later.',
    'Лимит процессов ИИ занят. Повторите проверку позже.',
  ],
  quotaReserved: [
    'Another room has reserved part of the quota. Wait for that match to end.',
    'Часть квоты занята другой комнатой. Дождитесь окончания партии.',
  ],
  botLimit: [
    'AI limit reached. Reduce the number of bots or wait for another match or vision check to finish.',
    'Лимит ИИ занят. Уменьшите число ботов или дождитесь завершения другой партии или проверки зрения.',
  ],
  unknownUsage: [
    'Monthly usage unknown: the quota file is damaged. Check usage in Cloud Console.',
    'Расход за месяц неизвестен: файл квоты повреждён. Сверьте расход в Cloud Console',
  ],
  visionStartFailed: [
    'Could not start the API model’s vision check.',
    'Не удалось запустить проверку зрения модели API.',
  ],
  modelListChanged: [
    'The API model list changed. Check the model and cost before running the check again.',
    'Список моделей API изменился. Проверьте модель и стоимость перед повторной проверкой.',
  ],
  visionRecheckIncomplete: [
    'The API model’s vision recheck did not finish.',
    'Повторная проверка зрения модели API не завершена.',
  ],
  slotChanged: [
    'Slot settings changed during the check.',
    'Параметры слота изменились во время проверки',
  ],
  panoramaLimit: [
    'The load limit for this panorama has been reached.',
    'Исчерпан лимит загрузок этой панорамы.',
  ],
  panoramaQuota: [
    'Could not reserve Google API quota for the panorama.',
    'Не удалось зарезервировать квоту Google API для панорамы.',
  ],
});

// Account, room and connection messages have no dynamic templates.
export function translateWire(_message: string): string | undefined {
  return undefined;
}
