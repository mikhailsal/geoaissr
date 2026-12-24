import { expect, test } from 'bun:test';
import { dejavuShortage } from '../../../shared/dejavu.ts';
import { isMapAvailable } from '../../../shared/map-availability.ts';
import { listRegionOptions } from './region-options.ts';

// Value: protects=dynamic region selection; fails_when=an empty history traps the host in a disabled selector;
// why_new=history is not a static dataset; seam=picker options; no_claim=server validation
test('history-only regions stay selectable even without static places', () => {
  expect(isMapAvailable('dejavu', 'world')).toBe(false);
  const options = listRegionOptions('dejavu', 'world');
  expect(options.find((o) => o.region === 'country:FRA')?.available).toBe(true);
  expect(options.every((o) => o.available)).toBe(true);
  expect(dejavuShortage(2, 3)).toContain('доступно 2, нужно 3');
  expect(dejavuShortage(1, 1)).toBeNull();
  expect(dejavuShortage(0, 1)).toContain('доступно 0, нужно 1');
});
