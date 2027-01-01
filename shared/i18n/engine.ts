import { defineMessages } from './catalog.ts';
import { vision } from './vision.ts';
import { wire } from './wire.ts';

export const engine = defineMessages({
  finished: ['finished turn', 'завершил ход'],
  fakeFinished: ['Finished turn', 'завершил ход'],
  launchFailed: ['launch failed', 'сбой запуска'],
  unanswered: ['exited without answering', 'вышел без ответа'],
  detectiveUnanswered: ['exited without an answer', 'вышел без ответа'],
  simulationFailed: ['Simulation failed', 'сбой симуляции'],
  detectiveSimulationFailed: ['simulation failed', 'сбой симуляции'],
  running: ['In progress', 'в процессе'],
  googleKeyDenied: [
    'Google rejected the server key (REQUEST_DENIED)',
    'Google отклонил серверный ключ (REQUEST_DENIED)',
  ],
  googleQuota: [
    'Google Maps Platform quota exceeded (OVER_QUERY_LIMIT / 429)',
    'Превышена квота Google Maps Platform (OVER_QUERY_LIMIT / 429)',
  ],
  googleUnreachable: [
    'Google Street View is unreachable: three consecutive requests failed to reach the service',
    'Не удалось связаться с Google Street View после трёх попыток подряд',
  ],
  quotaCeiling: [
    'the app has reached its monthly quota limit',
    'Приложение исчерпало месячную квоту',
  ],
  panoramaUnavailable: ['panorama unavailable', 'панорама недоступна'],
  roundExpired: ['Round timed out', 'истекло время раунда'],
  waitExpired: ['AI wait time expired', 'истекло окно ожидания ИИ'],
  botExpired: ['AI time budget expired', 'истек бюджет времени бота'],
  budgetExpired: ['Time budget expired', 'истек бюджет времени'],
  everyoneFinished: ['everyone finished', 'все завершили'],
  matchEnded: ['match ended', 'партия завершена'],
  hostEnded: ['host ended the match', 'партия завершена хостом'],
  exhausted: [
    'No shared Déjà Vu panoramas remain. The match ended without a winner.',
    'Общие панорамы «Дежавю» закончились. Партия завершена без победителя.',
  ],
  scoreLimit: [
    'The next round could push the score beyond the limit for exact calculations. The match will end without a winner.',
    'В следующем раунде счёт может превысить предел точности. Матч завершится без победителя.',
  ],
  noHarness: ['No harnesses available', 'нет доступных харнессов'],
  corruptSettings: [
    'settings.json is corrupt (.bad). Loaded default settings.',
    'Файл settings.json повреждён (.bad). Загружены настройки по умолчанию.',
  ],
  newerSettings: [
    'A newer version of geoaissr created settings.json. Using defaults without overwriting the file.',
    'Файл settings.json создан в более новой версии geoaissr. Используются настройки по умолчанию. Файл не будет перезаписан.',
  ],
  savedHarnessUnavailable: [
    'Some saved AI slots were disabled because the selected harness is unavailable.',
    'Некоторые сохранённые слоты ИИ отключены, так как выбранный харнесс недоступен.',
  ],
  raisedDuration: [
    'Round duration increased to 60 seconds, the minimum when playing with AI',
    'Длительность раунда поднята до 60 с: минимальное время при игре с ИИ',
  ],
  minDuration: [
    'Rounds cannot be shorter than 60 seconds when AI opponents are enabled',
    'Длительность раунда не может быть меньше 60 с при включённых ИИ',
  ],
  missingRegion: [
    'This region is not available in this version of the game. Reload the page',
    'Такого региона нет в этой версии игры. Обновите страницу',
  ],
  elimination: [
    'Elimination requires at least two participants. You can add an AI opponent.',
    'Для игры на выбывание нужны хотя бы два участника. Можно добавить ИИ.',
  ],
  saving: [
    'Saving match results. Wait for Déjà Vu to update.',
    'Сохраняем результаты партии. Дождитесь обновления «Дежавю».',
  ],
  addGhost: [
    'Add a ghost to play Ghost Déjà Vu.',
    'Добавьте призрака для игры в «Призрачное дежавю».',
  ],
  notEnoughShared: [
    'Not enough shared panoramas for the selected rounds and camera modes.',
    'Недостаточно общих панорам для выбранных раундов и режимов камеры.',
  ],
  confirmQuota: [
    'Confirm the quota reset before starting the match.',
    'До старта требуется подтверждение сброса квоты',
  ],
  matchQuota: [
    'Not enough Google API quota for the match.',
    'Недостаточно квот Google API на партию',
  ],
  roundQuota: [
    'Not enough Google API quota for the next round.',
    'Недостаточно квоты Google API на следующий раунд.',
  ],
  quotaWriteFailed: [
    'Could not save the quota confirmation to disk.',
    'Не удалось сохранить подтверждение квоты на диск.',
  ],
  resetRequired: [
    'Confirm the quota counter reset',
    'Требуется подтверждение сброса счётчика квоты',
  ],
  usageWriteFailed: ['Could not save usage data.', 'Не удалось сохранить расход.'],
  resetWinsFailed: [
    'Could not save the AI win count reset.',
    'Не удалось сохранить сброс побед ИИ.',
  ],
  historyFailed: [
    'Could not load win history. Statistics may be incomplete.',
    'Не удалось загрузить историю побед. Статистика может быть неполной.',
  ],
  unknownModel: ['Unknown model', 'Неизвестная модель'],
  player: ['Player', 'Игрок'],
  bot: ['Bot', 'Бот'],
  intuitOnly: [
    'API models only support the Intuit play style.',
    'Модели API поддерживают только стиль «Интуит».',
  ],
});

export function participantLimit(limit: number, excess: number): string {
  const opponents = excess === 1 ? 'AI opponent' : 'AI opponents';
  return `A match can have at most ${limit} participants. Disable ${excess} ${opponents}.`;
}

export function incompleteHistory(newer: number, invalid: number): string {
  return `Win history is incomplete. Records skipped: ${newer} from newer versions, ${invalid} damaged.`;
}

export function growthNotice(last: number): string {
  return `Score growth will start in round ${last}, the last round of the match`;
}

export function harnessUnavailable(harness: string): string {
  return `Harness ${harness} is unavailable`;
}

const eyesPrefix = 'Detective eyes: ';

export function detectiveEyesProblem(reason: string): string {
  return eyesPrefix + reason;
}

// Only harness diagnostics can occur inside the eyes wrapper, not arbitrary service messages.
const harnessReasons = defineMessages({
  codexUnavailable: ['Harness codex is unavailable', 'Харнесс codex недоступен'],
  codexMissing: ['`codex` not found in PATH', '`codex` не найден в PATH'],
  codexVersion: ['Failed to run `codex --version`', 'Не удалось выполнить `codex --version`'],
  agyUnavailable: ['Harness agy is unavailable', 'Харнесс agy недоступен'],
  agyMissing: ['`agy` not found in PATH', '`agy` не найден в PATH'],
  agyVersion: ['Failed to run `agy --version`', 'Не удалось выполнить `agy --version`'],
  claudeUnavailable: ['Harness claude is unavailable', 'Харнесс claude недоступен'],
  claudeMissing: ['`claude` not found in PATH', '`claude` не найден в PATH'],
  claudeVersion: ['Failed to run `claude --version`', 'Не удалось выполнить `claude --version`'],
  apiUnavailable: ['Harness api is unavailable', 'Харнесс api недоступен'],
  claudeLogin: ['Not signed in to Claude Code CLI', 'Нет входа в Claude Code CLI'],
  codexLogin: ['Not signed in to Codex CLI', 'Нет входа в Codex CLI'],
  claudeSession: ['Claude Code session is not authenticated', 'Сессия Claude Code не авторизована'],
  codexSession: ['Codex CLI session is not authenticated', 'Сессия Codex CLI не авторизована'],
  claudeAuth: [
    'Could not verify Claude Code authentication',
    'Не удалось проверить авторизацию Claude Code',
  ],
});

export function botProblem(name: string, reason?: string): string {
  return reason
    ? `AI opponent “${name}”: ${reason}`
    : `AI opponent “${name}” is unavailable in this environment`;
}

export function hostMapFailure(detail: string): string {
  return `The host’s map failed to load: ${detail}`;
}

const quotaLabels = { staticRequests: 'Static API', panoLoads: 'Panoramas', mapLoads: 'Maps' };

export function quotaExceeded(
  metric: keyof typeof quotaLabels,
  used: number,
  requested: number,
  limit: number,
): string {
  return `${quotaLabels[metric]}: ${used} + ${requested} > ${limit}`;
}

// Quota checks emit a reset notice, exceeded metrics, then room reservations, in that order.
function translateQuota(message: string): string | undefined {
  const labels = [
    [quotaLabels.staticRequests, 'Static API'],
    [quotaLabels.panoLoads, 'Панорамы'],
    [quotaLabels.mapLoads, 'Карты'],
  ] as const;
  const suffixes = [wire.en.quotaReserved, wire.en.botLimit];
  // Include one extra part to detect any trailing text, even on a full summary.
  const parts = message.split('; ', 1 + labels.length + suffixes.length + 1);
  const translated: string[] = [];
  if (parts[0] === engine.en.resetRequired) {
    translated.push(engine.ru.get(engine.en.resetRequired) ?? engine.en.resetRequired);
    parts.shift();
  }
  if (!parts.length) return undefined;
  for (const [english, russian] of labels) {
    const metric = /^(Static API|Panoramas|Maps): (\d+ \+ \d+ > \d+)$/.exec(parts[0] ?? '');
    if (metric?.[1] !== english || !metric[2]) continue;
    translated.push(`${russian}: ${metric[2]}`);
    parts.shift();
  }
  for (const suffix of suffixes) {
    if (parts[0] !== suffix) continue;
    translated.push(wire.ru.get(suffix) ?? suffix);
    parts.shift();
  }
  return parts.length ? undefined : translated.join('; ');
}

// The region notice includes an internal sentence break; never split free-form text.
function translateSettings(message: string): string | undefined {
  const notices: string[] = [];
  let rest = message;
  for (const notice of [engine.en.minDuration, engine.en.missingRegion]) {
    if (rest === notice && notices.length)
      return [...notices, engine.ru.get(notice) ?? notice].join('. ');
    if (rest.startsWith(`${notice}. `)) {
      notices.push(engine.ru.get(notice) ?? notice);
      rest = rest.slice(notice.length + 2);
    }
  }
  const growth = /^Score growth will start in round ([1-9]\d*), the last round of the match$/.exec(
    rest,
  );
  if (!growth?.[1]) return undefined;
  notices.push(`Рост очков начнётся с раунда ${growth[1]}: это последний раунд партии`);
  return notices.join('. ');
}

// A name may itself contain quotation marks. Match the full, known suffix from the right.
function translateBot(message: string): string | undefined {
  const unavailable = /^AI opponent “(.{1,24})” is unavailable in this environment$/su.exec(
    message,
  );
  if (unavailable?.[1]) return `ИИ-бот «${unavailable[1]}» недоступен в текущей среде`;
  const problem = /^AI opponent “(.{1,24})”: ([^\r\n]+)$/su.exec(message);
  if (!problem?.[1] || !problem[2]) return undefined;
  const reason = problem[2];
  if (reason === vision.en.unavailable || reason === vision.en.checkRequired) {
    return `ИИ-бот «${problem[1]}»: ${vision.ru.get(reason) ?? reason}`;
  }
  if (reason === engine.en.intuitOnly) {
    return `ИИ-бот «${problem[1]}»: ${engine.ru.get(reason) ?? reason}`;
  }
  return undefined;
}

export function translateEngine(message: string): string | undefined {
  const limit =
    /^A match can have at most ([1-9]\d*) participants\. Disable ([1-9]\d*) AI opponents?\.$/.exec(
      message,
    );
  if (limit?.[1] && limit[2] && message === participantLimit(Number(limit[1]), Number(limit[2]))) {
    return `В партии не больше ${limit[1]} участников. Отключите лишних ИИ: ${limit[2]}.`;
  }
  const history =
    /^Win history is incomplete\. Records skipped: (\d+) from newer versions, (\d+) damaged\.$/.exec(
      message,
    );
  if (history?.[1] && history[2])
    return `История побед неполная: новых записей — ${history[1]}, повреждённых — ${history[2]}.`;
  const exit = /^process error \(exit code (-?\d+)\)$/.exec(message);
  if (exit?.[1] && Number.isSafeInteger(Number(exit[1])) && String(Number(exit[1])) === exit[1])
    return `ошибка процесса (код ${exit[1]})`;
  if (message.startsWith(eyesPrefix)) {
    const reason = message.slice(eyesPrefix.length);
    return `Глаза детектива: ${harnessReasons.ru.get(reason) ?? reason}`;
  }
  const harness = harnessReasons.ru.get(message);
  if (harness) return harness;
  const map = /^The host’s map failed to load: (.+)$/s.exec(message);
  if (map?.[1]) return `Карта у хоста не загрузилась: ${map[1]}`;
  return translateBot(message) ?? translateSettings(message) ?? translateQuota(message);
}
