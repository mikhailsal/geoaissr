import { expect, test } from 'bun:test';
import { EN } from './en';
import { isRu, language, languagePreference, locale, text } from './locale';
import { UI } from './messages';
import { RUSSIAN } from './russian';

function catalogShape(value: unknown, path = ''): string[] {
  if (typeof value !== 'object' || value === null) return [`${path}:${typeof value}`];
  const entries: [string, unknown][] = Object.entries(value);
  return entries.flatMap(([key, child]) => catalogShape(child, `${path}.${key}`));
}

test('both catalogs have identical keys and message kinds', () => {
  expect(catalogShape(RUSSIAN).sort()).toEqual(catalogShape(EN).sort());
  expect(EN.round.growthTag(1.1025)).toBe('points +10.3%');
  expect(RUSSIAN.round.growthTag(1.1025)).toBe('очки +10,3%');
  expect(EN.lobby.notReadyBody(['Лена'], ['Mo', 'Ali'])).toBe(
    'Лена is still viewing the results. Mo and Ali have not clicked Ready yet. Start a new match anyway?',
  );
  expect(RUSSIAN.results.notReadyBody(['Лена'])).toBe(
    'Лена ещё не нажал(а) «Готов». Точно запускаем?',
  );
});

test('UI starts in English without browser storage', () => {
  expect(language).toBe('en');
  expect(isRu).toBe(false);
  expect(locale).toBe('en-US');
  expect(text('Rooms', 'Комнаты')).toBe('Rooms');
  expect(UI).toBe(EN);
});

test('the language preference uses only the browser UI key and ignores invalid values', () => {
  const values = new Map<string, string>();
  const preference = languagePreference(() => ({
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  }));
  expect(preference.read()).toBe('en');
  values.set('geoaissr.uiLanguage', 'ru-RU');
  expect(preference.read()).toBe('en');
  expect(preference.save('ru')).toBe(true);
  expect(values.get('geoaissr.uiLanguage')).toBe('ru');
  expect(preference.read()).toBe('ru');
  expect(preference.save('en')).toBe(true);
  expect(values.get('geoaissr.uiLanguage')).toBe('en');
  expect(preference.read()).toBe('en');
});

test('blocked storage falls back to English and a failed write is reported', () => {
  const blocked = () => {
    throw new Error('Storage unavailable');
  };
  const inaccessible = languagePreference(blocked);
  expect(inaccessible.read()).toBe('en');
  expect(inaccessible.save('ru')).toBe(false);
  const denied = languagePreference(() => ({ getItem: blocked, setItem: blocked }));
  expect(denied.read()).toBe('en');
  expect(denied.save('ru')).toBe(false);
  const full = languagePreference(() => ({ getItem: () => 'ru', setItem: blocked }));
  expect(full.save('en')).toBe(false);
  expect(full.read()).toBe('ru');
});
