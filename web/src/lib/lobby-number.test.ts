import { expect, test } from 'bun:test';
import { lobbyCapacity, readGrowthStart } from './lobby-number';

function field(value: string, max: string): HTMLInputElement {
  const n = value === '' ? NaN : Number(value);
  return { value, valueAsNumber: n, min: '2', max } as unknown as HTMLInputElement;
}

// Value: protects=a growth start typed right after a change of rounds reaches the server as typed; fails_when=the field cuts it to a max that predates the new rounds and the host gets an earlier start; why_new=the field once clamped to its own max; seam=none; no_claim=the server clamp (round-growth.test.ts)
test('readGrowthStart sends the typed start past a stale max and shows the stored one', () => {
  const stale = field('4', '3');
  expect(readGrowthStart(stale, 3)).toBe(4);
  expect(stale.value).toBe('3');
  expect(readGrowthStart(field('1', '3'), 3)).toBe(2);
  expect(readGrowthStart(field('99', '3'), 3)).toBe(20);
  const empty = field('', '3');
  expect(readGrowthStart(empty, 3)).toBeNull();
  expect(empty.value).toBe('3');
});

function lineup(playing: number, saved = playing) {
  return Array.from({ length: saved }, (_, index) => ({ enabled: index < playing }));
}

test('a full list of presets can still have playing seats', () => {
  expect(lobbyCapacity(8, lineup(3, 12))).toEqual({
    savedFull: true,
    playing: 3,
    seats: 'Seats: 11 of 12',
    enableBlocked: null,
    overfull: null,
  });
});

test('a full lineup can start and save another bot, but not switch it on', () => {
  for (const humans of [1, 8]) {
    const capacity = lobbyCapacity(humans, lineup(12 - humans));
    expect(capacity.savedFull).toBe(false);
    expect(capacity.seats).toBe('Seats: 12 of 12');
    expect(capacity.enableBlocked).toContain('disable another');
    expect(capacity.overfull).toBeNull();
  }
});

test('human seats take priority and the prompt counts only excess enabled bots', () => {
  const bots = lineup(11, 12);
  expect(lobbyCapacity(2, bots).overfull).toBe(
    'Extra seats needed: 1. Disable some opponents in the AI list.',
  );
  expect(lobbyCapacity(8, bots).enableBlocked).toContain('Extra seats needed: 7.');
  expect(lobbyCapacity(8, lineup(4, 12)).overfull).toBeNull();
});
