import { expect, test } from 'bun:test';
import { harnessProblem } from '../play-style.ts';
import {
  botProblem,
  engine,
  growthNotice,
  hostMapFailure,
  participantLimit,
  quotaExceeded,
} from './engine.ts';
import { russianServiceMessage } from './service.ts';
import { vision } from './vision.ts';
import { wire } from './wire.ts';

test('account and profile failures have distinct, exact wire translations', () => {
  expect(wire.en.invalidCredentials).toBe('Invalid username or password.');
  expect(russianServiceMessage(wire.en.invalidCredentials)).toBe('Неверный логин или пароль.');
  expect(wire.en.invalidProfileCode).toBe('Invalid profile code.');
  expect(russianServiceMessage(wire.en.invalidProfileCode)).toBe('Неверный код профиля.');
  const wrapped = `HTTP 403: ${wire.en.invalidProfileCode}`;
  expect(russianServiceMessage(wrapped)).toBe(wrapped);
});

test('API admission localizes the reason without treating a quoted bot name as a message', () => {
  const name = 'Ира”: Player';
  const problem = botProblem(name, vision.en.checkRequired);
  expect(problem).toBe(
    `AI opponent “${name}”: Before playing, click “Check vision” and wait for the API model to pass the check.`,
  );
  expect(russianServiceMessage(problem)).toBe(
    `ИИ-бот «${name}»: Перед игрой нажмите «Проверить зрение» и дождитесь успешной проверки модели API.`,
  );
  const unknown = botProblem(name, wire.en.invalidCredentials);
  expect(russianServiceMessage(unknown)).toBe(unknown);
});

test('map failure details remain opaque even when they are complete system messages', () => {
  const detail = `${wire.en.invalidCredentials}\n“東京”`;
  expect(russianServiceMessage(hostMapFailure(detail))).toBe(
    `Карта у хоста не загрузилась: ${detail}`,
  );
});

test('startup settings notices keep their English wire text and localize only as complete messages', () => {
  expect(engine.en.corruptSettings).toBe(
    'settings.json is corrupt (.bad). Loaded default settings.',
  );
  expect(russianServiceMessage(engine.en.corruptSettings)).toBe(
    'Файл settings.json повреждён (.bad). Загружены настройки по умолчанию.',
  );
  expect(engine.en.newerSettings).toBe(
    'A newer version of geoaissr created settings.json. Using defaults without overwriting the file.',
  );
  expect(russianServiceMessage(engine.en.newerSettings)).toBe(
    'Файл settings.json создан в более новой версии geoaissr. Используются настройки по умолчанию. Файл не будет перезаписан.',
  );
  expect(engine.en.savedHarnessUnavailable).toBe(
    'Some saved AI slots were disabled because the selected harness is unavailable.',
  );
  expect(russianServiceMessage(engine.en.savedHarnessUnavailable)).toBe(
    'Некоторые сохранённые слоты ИИ отключены, так как выбранный харнесс недоступен.',
  );
  const diagnostic = `Warning: ${engine.en.corruptSettings}`;
  expect(russianServiceMessage(diagnostic)).toBe(diagnostic);
});

test('settings corrections retain all notices, including a two-sentence region notice', () => {
  const notices = [engine.en.minDuration, engine.en.missingRegion, growthNotice(4)].join('. ');
  expect(russianServiceMessage(notices)).toBe(
    'Длительность раунда не может быть меньше 60 с при включённых ИИ. ' +
      'Такого региона нет в этой версии игры. Обновите страницу. ' +
      'Рост очков начнётся с раунда 4: это последний раунд партии',
  );
  const extra = `${notices}. ${wire.en.invalidCredentials}`;
  expect(russianServiceMessage(extra)).toBe(extra);
});

test('participant limits match only the generated singular and plural forms', () => {
  for (const count of [1, 2]) {
    expect(russianServiceMessage(participantLimit(8, count))).toBe(
      `В партии не больше 8 участников. Отключите лишних ИИ: ${count}.`,
    );
  }
  const mismatch = 'A match can have at most 8 participants. Disable 1 AI opponents.';
  expect(russianServiceMessage(mismatch)).toBe(mismatch);
});

test('quota warnings retain reset and metric counts without translating arbitrary lists', () => {
  const costs = [
    engine.en.resetRequired,
    quotaExceeded('panoLoads', 12, 5, 15),
    quotaExceeded('mapLoads', 4, 3, 6),
  ].join('; ');
  expect(russianServiceMessage(costs)).toBe(
    'Требуется подтверждение сброса счётчика квоты; Панорамы: 12 + 5 > 15; Карты: 4 + 3 > 6',
  );
  const extra = `${costs}; ${wire.en.invalidCredentials}`;
  expect(russianServiceMessage(extra)).toBe(extra);
});

test('quota summaries accept the two optional room warnings only in preflight order', () => {
  const reserved = 'Часть квоты занята другой комнатой. Дождитесь окончания партии.';
  const bots =
    'Лимит ИИ занят. Уменьшите число ботов или дождитесь завершения другой партии или проверки зрения.';
  const costs = [
    engine.en.resetRequired,
    quotaExceeded('staticRequests', 9, 3, 10),
    quotaExceeded('panoLoads', 4, 2, 5),
    quotaExceeded('mapLoads', 1, 2, 2),
  ].join('; ');
  const totals =
    'Требуется подтверждение сброса счётчика квоты; Static API: 9 + 3 > 10; Панорамы: 4 + 2 > 5; Карты: 1 + 2 > 2';
  const full = `${costs}; ${wire.en.quotaReserved}; ${wire.en.botLimit}`;
  expect(russianServiceMessage(full)).toBe(`${totals}; ${reserved}; ${bots}`);
  expect(russianServiceMessage(`${costs}; ${wire.en.quotaReserved}`)).toBe(
    `${totals}; ${reserved}`,
  );
  expect(russianServiceMessage(`${costs}; ${wire.en.botLimit}`)).toBe(`${totals}; ${bots}`);
  expect(russianServiceMessage(`${wire.en.quotaReserved}; ${wire.en.botLimit}`)).toBe(
    `${reserved}; ${bots}`,
  );
  for (const other of [
    `${full}; ${wire.en.invalidCredentials}`,
    `${costs}; ${wire.en.botLimit}; ${wire.en.quotaReserved}`,
    `${wire.en.quotaReserved}; ${wire.en.quotaReserved}`,
    `${wire.en.botLimit}; ${costs}`,
  ])
    expect(russianServiceMessage(other)).toBe(other);
});

test('process reasons cover Intuit, Detective and fake runs without translating diagnostics', () => {
  expect(russianServiceMessage('launch failed')).toBe('сбой запуска');
  for (const reason of ['exited without answering', 'exited without an answer'])
    expect(russianServiceMessage(reason)).toBe('вышел без ответа');
  for (const reason of ['finished turn', 'Finished turn'])
    expect(russianServiceMessage(reason)).toBe('завершил ход');
  for (const reason of ['simulation failed', 'Simulation failed'])
    expect(russianServiceMessage(reason)).toBe('сбой симуляции');
  for (const code of [-1, 137])
    expect(russianServiceMessage(`process error (exit code ${code})`)).toBe(
      `ошибка процесса (код ${code})`,
    );
  for (const detail of [
    'launch failed: codex',
    'process error (exit code 01)',
    'process error (exit code 1): stderr',
  ])
    expect(russianServiceMessage(detail)).toBe(detail);
});

test('Detective eyes localize only recognized harness reasons inside the wrapper', () => {
  const slot = {
    playStyle: 'detective',
    harness: 'claude',
    model: 'brain',
    effort: 'high',
    eyes: { harness: 'codex', model: 'eyes' },
  } as const;
  const brain = { id: 'claude', available: true } as const;
  expect(harnessProblem(slot, [brain])).toBe('Detective eyes: Harness codex is unavailable');
  for (const [reason, translated] of [
    ['Harness codex is unavailable', 'Харнесс codex недоступен'],
    ['Not signed in to Codex CLI', 'Нет входа в Codex CLI'],
    ['`codex` not found in PATH', '`codex` не найден в PATH'],
    ['Codex CLI session is not authenticated', 'Сессия Codex CLI не авторизована'],
    [wire.en.invalidCredentials, wire.en.invalidCredentials],
    ['stderr: unknown\n  diagnostic', 'stderr: unknown\n  diagnostic'],
  ] as const) {
    const problem = harnessProblem(slot, [brain, { id: 'codex', available: false, reason }]);
    expect(problem).toBe(`Detective eyes: ${reason}`);
    expect(russianServiceMessage(problem ?? '')).toBe(`Глаза детектива: ${translated}`);
  }
});

test('round preparation messages retain Google status codes and leave provider details alone', () => {
  for (const [message, translated] of [
    [engine.en.googleKeyDenied, 'Google отклонил серверный ключ (REQUEST_DENIED)'],
    [engine.en.googleQuota, 'Превышена квота Google Maps Platform (OVER_QUERY_LIMIT / 429)'],
    [
      engine.en.googleUnreachable,
      'Не удалось связаться с Google Street View после трёх попыток подряд',
    ],
    [engine.en.quotaCeiling, 'Приложение исчерпало месячную квоту'],
  ] as const) {
    expect(russianServiceMessage(message)).toBe(translated);
    const diagnostic = `HTTP failure: ${message}`;
    expect(russianServiceMessage(diagnostic)).toBe(diagnostic);
  }
});
