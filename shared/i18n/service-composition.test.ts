import { expect, test } from 'bun:test';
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
