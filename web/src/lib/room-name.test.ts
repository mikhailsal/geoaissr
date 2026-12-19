import { afterEach, expect, test } from 'bun:test';
import { carryRoomDraft, previousRoomName, rememberRoomName, takeRoomDraft } from './room-name';

const original = globalThis.window;
afterEach(() => {
  globalThis.window = original;
});

function storage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
}

// A retained panorama redirects on exit. Its unsent draft is for the next page only.
test('room suggestions stay with their profile and a redirect consumes only the draft', () => {
  globalThis.window = { localStorage: storage(), sessionStorage: storage() } as unknown as Window &
    typeof globalThis;
  rememberRoomName('one', 'Атлас');
  carryRoomDraft('one', 'Перевал');
  expect(previousRoomName('two')).toBe('');
  expect(takeRoomDraft('two')).toBeUndefined();
  expect(takeRoomDraft('one')).toBe('Перевал');
  expect(takeRoomDraft('one')).toBeUndefined();
  expect(previousRoomName('one')).toBe('Атлас');
});

test('a host can still create and leave rooms with blocked browser storage', () => {
  globalThis.window = {
    get localStorage(): Storage {
      throw new Error('blocked');
    },
    get sessionStorage(): Storage {
      throw new Error('blocked');
    },
  } as unknown as Window & typeof globalThis;
  rememberRoomName('one', 'Атлас');
  carryRoomDraft('one', 'Перевал');
  expect(previousRoomName('one')).toBe('');
  expect(takeRoomDraft('one')).toBeUndefined();
});
