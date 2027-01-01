import { formatNumber, pluralizeRu } from './format';
import { isRu, text } from './locale';

export const journalCopy = {
  brain: text('BRAIN', 'МОЗГ'),
  eyes: text('EYES', 'ГЛАЗА'),
  report: text('Eyes report', 'Отчёт глаз'),
  blind: text(
    'The brain saw only the answers from the eyes, not the frames',
    'Мозг не видел кадров — только ответы глаз',
  ),
  country: text('confident about the country', 'уверен в стране'),
  region: text('confident about the region', 'уверен в регионе'),
  guess: text('guess', 'догадка'),
  invisible: text('not visible', 'не видно'),
  unreadable: text('unreadable', 'неразборчиво'),
  noRoad: text('could not drive there', 'проехать не удалось'),
  confidence: text('Confidence', 'Уверенность'),
  read: text('Read', 'Прочитать'),
  drive: (m: number, heading: number) =>
    isRu ? `Проехать ${m} м на ${heading}° и описать` : `Drive ${m} m at ${heading}° and describe`,
  sure: text('sure', 'уверенно'),
  unsure: text('unsure', 'неуверенно'),
  frame: text('frame', 'кадр'),
  noAnswer: text('no answer', 'ответа нет'),
  timeout: text('the eyes did not answer', 'глаза не ответили'),
  offline: text('the eyes disconnected', 'глаза отключились'),
  ended: text('round ended before the answer', 'раунд закончился раньше ответа'),
  excluded: text('Ruled out', 'Отпало'),
  weaker: text('Less likely', 'Менее вероятно'),
  stronger: text('More likely', 'Более вероятно'),
  first: text('First look', 'Первый взгляд'),
  noSummary: text('No summary recorded', 'Итог не записан'),
  noFinding: text('no finding recorded', 'вывод не записан'),
  noTime: text('round ended before the finding', 'раунд закончился раньше вывода'),
  disclosure: (count: number) =>
    isRu
      ? `Ход за ходом (${pluralizeRu(count, 'шаг', 'шага', 'шагов')})`
      : `Step by step (${formatNumber(count)} ${count === 1 ? 'step' : 'steps'})`,
  request: text('Request', 'Запрос'),
  control: text('control check', 'контрольная проверка'),
  heading: text('heading', 'азимут'),
  zoom: text('Zoom', 'Зум'),
  look: text('Look', 'Осмотр'),
  step: text('Step', 'Шаг'),
  move: text('Move', 'Перемещение'),
  metres: text('m', 'м'),
  fromStart: text('m from start', 'м от старта'),
  frameTitle: text('Frame', 'Кадр'),
  stepFrame: text('Frame for step', 'Кадр шага'),
  missingPin: text('new pin not recorded', 'новая точка не записана'),
  samePin: text('pin did not move', 'точка не сдвинулась'),
  slightMove: text('pin moved less than 0.1 km', 'точка сдвинулась меньше чем на 0,1 км'),
  moved: (km: string) => (isRu ? `точка сдвинулась на ${km} км` : `pin moved ${km} km`),
  firstPin: text('first pin', 'первая точка'),
};

export const unknownValue = text('N/A', 'н/д');

export const botCopy = {
  usage: text('Bot usage', 'Расход бота'),
  tokens: text('Token usage and estimated cost', 'Расход токенов и оценка стоимости'),
  reference: text('API price for reference', 'API-цена для справки'),
  model: text('Model', 'Модель'),
  approx: text(' (approximate match)', ' (приблизительное совпадение)'),
  explanation: text('Explanation', 'Объяснение'),
  recovered: text(
    'Journal restored from match records. Images were not saved.',
    'Журнал восстановлен из записей этой партии. Снимки не сохранились.',
  ),
  lostPin: text('Pin not saved', 'Отметка не сохранилась'),
  status: text('Status', 'Статус'),
  diagnostics: text('Diagnostics', 'Диагностика'),
  story: text('Bot story', 'Рассказ бота'),
  noExplanation: text('Explanation not saved.', 'Объяснение не сохранилось.'),
  draft: text('Draft', 'Черновик'),
  clue: text('Decisive clue', 'Решающий признак'),
  streetView: text(
    'Opening an image uses one Street View request.',
    'Открытие снимка расходует один запрос Street View.',
  ),
  copyCreated: text('Copy created. AI is off.', 'Копия создана. ИИ выключен.'),
  added: text('AI added.', 'ИИ добавлен.'),
  addedOff: text('AI added and turned off.', 'ИИ добавлен и выключен.'),
  removed: text('AI removed.', 'ИИ удалён.'),
  list: text('AI list', 'Список ИИ'),
  add: text('Add AI', 'Добавить ИИ'),
  noSeatsUsed: text(
    'Disabled AI opponents do not take up seats.',
    'Выключенные ИИ не занимают мест в партии.',
  ),
  offline: text('Disconnected', 'Нет соединения'),
  playing: text('Playing', 'Участвует'),
  full: text('No seats left. Turn off another AI.', 'Нет места в партии. Выключите другого ИИ.'),
  cancel: text('Cancel', 'Отмена'),
  remove: text('Delete', 'Удалить'),
  visionUnknown: text('Vision: not checked', 'Зрение: не проверено'),
  visionTime: text('Vision: checked in', 'Зрение: проверено за'),
  visionError: text('Vision: failed', 'Зрение: ошибка'),
  settings: text('Settings', 'Настройки'),
  copy: text('Copy', 'Копировать'),
  empty: text('No AI opponents yet.', 'В списке пока нет ИИ.'),
  apiOnly: text(
    'API models only support Intuit. Detective requires a CLI for both brain and eyes.',
    'Для API доступен только «Интуит». «Детективу» нужен CLI для мозга и глаз.',
  ),
  size: text('Image size', 'Размер снимка'),
  budget: text('Round budget (s)', 'Бюджет раунда (с)'),
  personality: text('Personality', 'Характер'),
  tone: text('Custom tone (up to 200 characters)', 'Свой тон (до 200 символов)'),
  example: text('Example: loves road signs', 'Например: любит дорожные знаки'),
  name: text('Bot name', 'Имя бота'),
  on: text('On', 'Включён'),
  off: text('Off', 'Выключен'),
  pinColor: text('Pin color', 'Цвет фишки'),
  botColor: text('Bot color', 'Цвет бота'),
  colorHint: text(
    'If this color is taken, we’ll use another for this match and keep your preference.',
    'Если цвет занят, для партии подберём другой. Выбранный цвет сохранится.',
  ),
  saveColor: text(
    'Select the checked color to save it.',
    'Чтобы сохранить его, нажмите на цвет с галочкой.',
  ),
  harness: text('Harness (CLI or API)', 'Харнесс (CLI или API)'),
  cli: text('CLI harness', 'CLI-харнесс'),
  apiDown: text('API — unavailable', 'API — недоступен'),
  otherModel: text('Other model…', 'Другая модель…'),
  models: text('List', 'Список'),
  difficultyGroup: text('Bot difficulty', 'Уровень сложности бота'),
  difficulty: text('Difficulty', 'Сложность'),
  effort: text('Effort', 'Усилия (effort)'),
  limit: text('Turn limit', 'Лимит ходов'),
  ok: text('OK in', 'ОК за'),
  checked: text('Checked', 'Проверено'),
  reset: text('Reset wins', 'Сбросить победы'),
  observe: text('Start · Look around (observe)', 'Старт · Осмотр по сторонам (observe)'),
  seen: text('Images the bot saw', 'Снимки, которые видел бот'),
  expired: text('Images from this round have been deleted', 'Снимки этого раунда уже удалены'),
  turn: text('Turn', 'Ход'),
  look: text('Look', 'Осмотр (look)'),
  move: text('Move', 'Перемещение (move)'),
  heading: text('heading', 'азимут'),
  pitch: text('pitch', 'наклон'),
  zoom: text('zoom', 'зум'),
  step: text('step', 'шаг'),
  drive: text('distance', 'проезд'),
  openRouter: text('OpenRouter · free', 'OpenRouter · бесплатно'),
  configured: text('Added by the host', 'Добавлены владельцем'),
  free: text('free', 'бесплатно'),
  unknownPrice: text('price unknown', 'цена неизвестна'),
  apiModel: text('API model', 'Модель API'),
  unavailable: text('unavailable', 'недоступна'),
  noApi: text(
    'No API models available. Choose a CLI or turn off the bot.',
    'Нет доступных моделей API. Выберите CLI или выключите бота.',
  ),
  apiHint: text(
    'Before play, the model must read a code from an image and call tools via the API.',
    'До старта модель должна прочитать код на картинке и вызвать инструменты через API.',
  ),
  paid: text('Checks and gameplay may incur charges.', 'Проверка и игра могут быть платными.'),
  last: text('Last attempt', 'Последняя попытка'),
  checking: text('Checking vision and tool calls…', 'Проверяем зрение и вызов инструментов…'),
  passed: text('Check passed', 'Проверка пройдена'),
  failed: text('Check failed.', 'Проверка не пройдена.'),
  retryCheck: text(
    'Run the check again or choose another model before starting.',
    'До старта повторите проверку или выберите другую модель.',
  ),
  invalid: text(
    'The previous check is no longer valid.',
    'Предыдущая проверка больше не действует.',
  ),
  reasoning: text('AI reasoning', 'Рассуждения ИИ'),
  thoughts: text('Thoughts of', 'Мысли'),
  round: text('Round', 'Раунд'),
  retry: text('Retry', 'Повторить'),
  why: text('Why', 'Зачем'),
  finding: text('Finding', 'Вывод'),
  roundBots: text('Bots in this round', 'Боты раунда'),
  exchange: text('Brain requests and answers from the eyes', 'Запросы мозга и ответы глаз'),
  open: text('Open image', 'Открыть снимок'),
  missing: text('Frame unavailable', 'Кадр недоступен'),
  emptyReport: text('empty report', 'отчёт пуст'),
  frame: text('frame', 'кадр'),
  image: text('Bot image', 'Снимок бота'),
  close: text('Close image', 'Закрыть снимок'),
  large: text('Enlarged bot image', 'Увеличенный снимок бота'),
  loading: text('Loading frame…', 'Загружаем кадр…'),
  unknownValue,
  elapsed: text('in', 'за'),
  metres: journalCopy.metres,
  counts: (playing: number, saved: number, max: number) =>
    isRu
      ? `Играют: ${playing} · Сохранено: ${saved} из ${max}`
      : `Playing: ${playing} · Saved: ${saved} of ${max}`,
  maxSaved: (max: number) =>
    isRu
      ? `Сохранено максимум ИИ: ${max}. Чтобы добавить или скопировать ИИ, удалите одного из списка.`
      : `You’ve saved the maximum of ${max} AI opponents. Delete one to add or copy another.`,
  duplicate: (n: number) => (isRu ? `ИИ №${n}` : `AI #${n}`),
  confirm: (name: string) => (isRu ? `Удалить ИИ „${name}“?` : `Delete AI “${name}”?`),
  taken: (saved: string, current: string) =>
    isRu
      ? `Сохранённый цвет (${saved}) занят. В этой партии у бота ${current} цвет.`
      : `The saved color (${saved}) is taken. The bot is using ${current} for this match.`,
  slow: (time: string, budget: number) =>
    isRu
      ? `Проверка заняла ${time} — больше половины бюджета (${budget} с). Увеличьте бюджет или выберите более быструю модель.`
      : `The check took ${time}, more than half the budget (${budget} s). Increase the budget or choose a faster model.`,
  rate: (input: string, output: string) =>
    isRu
      ? `вход ${input} · выход ${output} за 1 млн токенов`
      : `input ${input} · output ${output} per million tokens`,
};

// Only known status values. Never interpret provider diagnostics, journal prose or user text.
const reasons = new Map<string, string>();
function status(en: string, ru: string): void {
  const label = text(en, ru);
  reasons.set(en, label);
  reasons.set(ru, label);
}
status(
  'API models only support the Intuit play style.',
  'Модели API поддерживают только стиль «Интуит».',
);
status(
  'API model unavailable. Choose another model.',
  'Модель API недоступна. Выберите другую модель.',
);
status(
  'Before playing, click “Test vision” and wait for the API model to pass.',
  'Перед игрой нажмите «Проверить зрение» и дождитесь успешной проверки модели API.',
);
status('Finished turn', 'завершил ход');
status('Exited without an answer', 'вышел без ответа');
status('In progress', 'в процессе');
status('Simulation failed', 'сбой симуляции');
status('Launch failed', 'сбой запуска');
status('Round timed out', 'истекло время раунда');
status('AI wait time expired', 'истекло окно ожидания ИИ');
status('Time budget expired', 'истек бюджет времени');
status('AI time budget expired', 'истек бюджет времени бота');
status('Everyone has answered', 'все ответили');
status('No harnesses available', 'нет доступных харнессов');
for (const id of ['codex', 'claude', 'agy', 'api'])
  status(`Harness ${id} is unavailable`, `Харнесс ${id} недоступен`);
for (const cli of ['Claude Code', 'Codex']) {
  status(`Not signed in to ${cli} CLI`, `Нет входа в ${cli} CLI`);
  status(`${cli} session is not authenticated`, `Сессия ${cli} не авторизована`);
}
status(
  'Could not verify Claude Code authentication',
  'Не удалось проверить авторизацию Claude Code',
);
status('API connection not configured.', 'Подключение к API не настроено.');
status('API connection disabled.', 'Подключение к API отключено.');
status(
  'No allowed API models support images and tools.',
  'Нет разрешённых моделей API с поддержкой изображений и инструментов.',
);
status('The API rejected the key or denied access.', 'API отклонил ключ или запретил доступ.');
status(
  'Could not load the API catalog. Check the URL, key and OpenRouter access.',
  'Не удалось загрузить каталог API. Проверьте адрес, ключ и доступ к OpenRouter.',
);
status(
  'The API catalog is out of date. Try again later.',
  'Каталог API устарел. Повторите проверку позже.',
);
status('API models are unavailable in test games.', 'В тестовой игре модели API недоступны.');
status('Vision check canceled', 'Проверка зрения отменена');
status('Vision check timed out.', 'Время проверки зрения истекло.');
status(
  'The model read the wrong code from the image.',
  'Модель назвала неверный код с изображения.',
);
status(
  'The model did not answer in the required format via observe and final_guess.',
  'Модель не передала ответ в нужном формате через observe и final_guess.',
);
for (const cli of ['codex', 'claude', 'agy']) {
  status(`\`${cli}\` not found in PATH`, `\`${cli}\` не найден в PATH`);
}
status(
  'Check GEOAISSR_AI_BASE_URL: use HTTPS or local HTTP, with a path ending in /v1 and no query parameters.',
  'Проверьте GEOAISSR_AI_BASE_URL: нужен HTTPS или локальный HTTP, путь до /v1 без параметров.',
);
status('Set GEOAISSR_AI_KEY without spaces.', 'Укажите GEOAISSR_AI_KEY без пробелов.');
status(
  'Use exact IDs ending in +arena for GEOAISSR_AI_ARENA_MODELS.',
  'Для GEOAISSR_AI_ARENA_MODELS укажите точные ID с окончанием +arena.',
);
status(
  'Check GEOAISSR_AI_MODELS, GEOAISSR_AI_ARENA_MODELS and GEOAISSR_AI_FREE_MODELS: use JSON arrays of exact IDs without patterns or automatic routers.',
  'Проверьте GEOAISSR_AI_MODELS, GEOAISSR_AI_ARENA_MODELS и GEOAISSR_AI_FREE_MODELS: нужны JSON-массивы точных ID без шаблонов и автороутеров.',
);
status('Vision check timed out', 'таймаут проверки зрения');
status('No code returned', 'код не возвращён');
status('Vision check failed', 'Ошибка проверки зрения');
status(
  'Could not start the API client for the vision check.',
  'Не удалось запустить клиент API для проверки зрения.',
);
status(
  'The AI service is unavailable, rejected the request or returned an invalid response.',
  'Сервис ИИ недоступен, отклонил запрос или вернул некорректный ответ.',
);
status('The AI service timed out.', 'Сервис ИИ не ответил вовремя.');
status(
  'The AI service rate limit was reached (429).',
  'Сервис ИИ ограничил частоту запросов (429).',
);
status(
  'The API client received no confirmation from the game.',
  'Клиент API не получил подтверждение от игры.',
);
status(
  'The game did not send a valid JPEG image.',
  'Игра не передала корректное изображение JPEG.',
);
status('Model context limit exceeded.', 'Превышен размер контекста модели.');
status(
  'The model did not make the required observe and final_guess tool calls.',
  'Модель не выполнила требуемые вызовы инструментов observe и final_guess.',
);
status(
  'The model ran out of time or steps without a final answer.',
  'Модель исчерпала лимит времени или шагов без итогового ответа.',
);
status(
  'The API client failed to start or crashed.',
  'Клиент API не запустился или аварийно завершил работу.',
);

// Older Intuit runs and Detective runs use different wrappers for the same exit code.
function processError(reason: string): string | undefined {
  const en = 'process error (exit code ';
  const ru = 'ошибка процесса (код ';
  const prefix = reason.startsWith(ru) ? ru : en;
  if (!reason.startsWith(prefix) || !reason.endsWith(')')) return undefined;
  const raw = reason.slice(prefix.length, -1);
  const code = Number(raw);
  if (!Number.isSafeInteger(code) || String(code) !== raw) return undefined;
  return `${text(en, ru)}${raw})`;
}

export function botReason(reason: string): string {
  switch (reason) {
    case 'finished turn':
      return reasons.get('Finished turn') ?? reason;
    case 'exited without an answer':
      return reasons.get('Exited without an answer') ?? reason;
    case 'simulation failed':
      return reasons.get('Simulation failed') ?? reason;
    default:
      return reasons.get(reason) ?? processError(reason) ?? reason;
  }
}

export function unavailableHarness(reason?: string): string {
  const detail = reason ? botReason(reason) : text('CLI missing', 'нет CLI');
  return ` — ${text('unavailable', 'недоступен')} (${detail})`;
}
