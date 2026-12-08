import { expect, test } from 'bun:test';
import { readGrowthStart } from './lobby-number';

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
