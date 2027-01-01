import { expect, test } from 'bun:test';
import { dejavuShortage } from '../dejavu.ts';
import { defineMessages, indexTranslations } from './catalog.ts';
import { engine } from './engine.ts';
import { rules } from './rules.ts';
import { russianServiceMessage } from './service.ts';
import { vision } from './vision.ts';
import { wire } from './wire.ts';

test('catalog keys are local; complete English messages distinguish meanings', () => {
  const room = defineMessages({ unavailable: ['Room not found.', 'Комната не найдена.'] });
  const account = defineMessages({ unavailable: ['Account not found.', 'Аккаунт не найден.'] });
  const messages = indexTranslations(room.ru, account.ru);
  const literal: 'Room not found.' = room.en.unavailable;
  expect(messages.get(literal)).toBe('Комната не найдена.');
  expect(messages.get(account.en.unavailable)).toBe('Аккаунт не найден.');
});

test('identical translations may be shared but ambiguous wire text is rejected', () => {
  const room = defineMessages({ missing: ['Not found.', 'Комната не найдена.'] });
  const account = defineMessages({ missing: ['Not found.', 'Аккаунт не найден.'] });
  expect(indexTranslations(room.ru, room.ru).size).toBe(1);
  expect(() => indexTranslations(room.ru, account.ru)).toThrow('Not found.');
  expect(() =>
    defineMessages({
      room: ['Not found.', 'Комната не найдена.'],
      account: ['Not found.', 'Аккаунт не найден.'],
    }),
  ).toThrow('Not found.');
});

test('all four catalogs contribute their complete system messages', () => {
  for (const catalog of [wire, vision, engine, rules]) {
    for (const [english, russian] of catalog.ru) {
      expect(russianServiceMessage(english)).toBe(russian);
    }
  }
});

test('a filtered practice shortage preserves both counts and only matches as a whole', () => {
  const shortage = dejavuShortage(2, 9, { minDays: 30 });
  if (!shortage) throw new Error('Expected a practice shortage');
  expect(russianServiceMessage(shortage)).toBe(
    'После фильтрации доступно 2, нужно 9. Ослабьте фильтры или уменьшите число раундов.',
  );
  for (const text of [`${shortage} More`, `Player: ${shortage}`, `«${shortage}»`]) {
    expect(russianServiceMessage(text)).toBe(text);
  }
});

test('unknown diagnostics and opaque text pass through verbatim', () => {
  for (const text of ['', '__proto__', 'constructor', 'Room', 'Ирина', '  HTTP 502: “橋”\n']) {
    expect(russianServiceMessage(text)).toBe(text);
  }
});

test('vision diagnostics translate once and preserve opaque details even if they match a message', () => {
  const detail = 'The AI service did not respond in time.';
  expect(russianServiceMessage(detail)).toBe('Сервис ИИ не ответил вовремя.');
  expect(russianServiceMessage(`The harness could not read code 4321: ${detail}`)).toBe(
    `Харнесс не считал код 4321: ${detail}`,
  );
  for (const text of [
    ` ${detail}`,
    `${detail}\n`,
    'Vision confirmed (12345)',
    'Vision confirmed (abcd)',
  ]) {
    expect(russianServiceMessage(text)).toBe(text);
  }
});
