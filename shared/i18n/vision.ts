import { defineMessages } from './catalog.ts';

export const vision = defineMessages({
  launch: [
    'Could not start the API client for the vision check.',
    'Не удалось запустить клиент API для проверки зрения.',
  ],
  provider: [
    'The AI service is unavailable, rejected the request or returned an invalid response.',
    'Сервис ИИ недоступен, отклонил запрос или вернул некорректный ответ.',
  ],
  timeout: ['The AI service did not respond in time.', 'Сервис ИИ не ответил вовремя.'],
  limited: [
    'The AI service rate-limited the request (429).',
    'Сервис ИИ ограничил частоту запросов (429).',
  ],
  relay: [
    'The API client did not receive confirmation from the game.',
    'Клиент API не получил подтверждение от игры.',
  ],
  frame: [
    'The game did not send a valid JPEG image.',
    'Игра не передала корректное изображение JPEG.',
  ],
  context: ['The request exceeded the model’s context limit.', 'Превышен размер контекста модели.'],
  calls: [
    'The model did not make the required observe and final_guess tool calls.',
    'Модель не выполнила требуемые вызовы инструментов observe и final_guess.',
  ],
  end: [
    'The model reached the time or step limit without a final answer.',
    'Модель исчерпала лимит времени или шагов без итогового ответа.',
  ],
  crash: [
    'The API client failed to start or crashed.',
    'Клиент API не запустился или аварийно завершил работу.',
  ],
  cancelled: ['Vision check canceled', 'Проверка зрения отменена'],
  expired: ['The vision check timed out.', 'Время проверки зрения истекло.'],
  passed: [
    'The model read the code and called the tools.',
    'Модель прочитала код и вызвала инструменты.',
  ],
  wrongCode: [
    'The model reported the wrong code from the image.',
    'Модель назвала неверный код с изображения.',
  ],
  invalidAnswer: [
    'The model did not submit the answer in the required format using observe and final_guess.',
    'Модель не передала ответ в нужном формате через observe и final_guess.',
  ],
  fakeApi: ['API models are unavailable in fake mode.', 'В тестовой игре модели API недоступны.'],
  baseUrl: [
    'Check GEOAISSR_AI_BASE_URL: use HTTPS or local HTTP with a path ending in /v1 and no query parameters.',
    'Проверьте GEOAISSR_AI_BASE_URL: нужен HTTPS или локальный HTTP, путь до /v1 без параметров.',
  ],
  key: ['Set GEOAISSR_AI_KEY without spaces.', 'Укажите GEOAISSR_AI_KEY без пробелов.'],
  arenaIds: [
    'Set GEOAISSR_AI_ARENA_MODELS to exact IDs ending in +arena.',
    'Для GEOAISSR_AI_ARENA_MODELS укажите точные ID с окончанием +arena.',
  ],
  modelIds: [
    'Check GEOAISSR_AI_MODELS, GEOAISSR_AI_ARENA_MODELS and GEOAISSR_AI_FREE_MODELS: use JSON arrays of exact IDs, without patterns or auto-routers.',
    'Проверьте GEOAISSR_AI_MODELS, GEOAISSR_AI_ARENA_MODELS и GEOAISSR_AI_FREE_MODELS: нужны JSON-массивы точных ID без шаблонов и автороутеров.',
  ],
  empty: [
    'No allowed API models support both images and tools.',
    'Нет разрешённых моделей API с поддержкой изображений и инструментов.',
  ],
  denied: ['The API rejected the key or denied access.', 'API отклонил ключ или запретил доступ.'],
  loadFailed: [
    'Could not load the API catalog. Check the URL, key and access to OpenRouter.',
    'Не удалось загрузить каталог API. Проверьте адрес, ключ и доступ к OpenRouter.',
  ],
  disabled: ['The API connection is disabled.', 'Подключение к API отключено.'],
  stale: [
    'The API catalog is out of date. Try again later.',
    'Каталог API устарел. Повторите проверку позже.',
  ],
  unavailable: [
    'The API model is unavailable. Choose another model.',
    'Модель API недоступна. Выберите другую модель.',
  ],
  checkRequired: [
    'Before playing, click “Check vision” and wait for the API model to pass the check.',
    'Перед игрой нажмите «Проверить зрение» и дождитесь успешной проверки модели API.',
  ],
  nameControls: [
    'Names must not contain control characters',
    'Имя не должно содержать управляющие символы',
  ],
});

/** Only the CLI and fake checks expose their four-digit code. Keep redacted stderr verbatim. */
export function translateVision(message: string): string | undefined {
  const confirmed = /^Vision confirmed \(([1-9]\d{3})\)$/.exec(message);
  if (confirmed?.[1]) return `Зрение подтверждено (${confirmed[1]})`;
  const fake = /^Code ([1-9]\d{3}) recognized \(fake\)$/.exec(message);
  if (fake?.[1]) return `Код ${fake[1]} распознан (fake)`;
  const failure = /^The harness could not read code ([1-9]\d{3})(: [^\r\n]+)?$/.exec(message);
  if (failure?.[1]) return `Харнесс не считал код ${failure[1]}${failure[2] ?? ''}`;
  return undefined;
}
