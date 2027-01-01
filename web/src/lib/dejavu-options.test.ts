import { expect, test } from 'bun:test';
import { dejavuShortage } from '../../../shared/dejavu.ts';
import { serviceMessage } from '../i18n/service';
import { isMapAvailable } from '../../../shared/map-availability.ts';
import { pendingAvailability, snapshotShortage } from './dejavu-availability';
import { listRegionOptions } from './region-options.ts';

// Value: protects=dynamic region selection; fails_when=an empty history traps the host in a disabled selector;
// why_new=history is not a static dataset; seam=picker options; no_claim=server validation
test('history-only regions stay selectable even without static places', () => {
  expect(isMapAvailable('dejavu', 'world')).toBe(false);
  const options = listRegionOptions('dejavu', 'world');
  expect(options.find((o) => o.region === 'country:FRA')?.available).toBe(true);
  expect(options.every((o) => o.available)).toBe(true);
  expect(dejavuShortage(2, 3)).toContain('2 available, 3 required');
  expect(dejavuShortage(1, 1)).toBeNull();
  expect(dejavuShortage(0, 1)).toContain('0 available, 1 required');
});

// Value: protects=accepted availability during optimistic edits; fails_when=stale counts or blockers survive reset;
// why_new=two counts tied to one server snapshot; seam=host lobby projection; no_claim=socket latency
test('pending filter edits hide both counts and only the old shortage until acknowledgement', () => {
  const accepted = {
    map: 'dejavu' as const,
    totalRounds: 5,
    dejavuUnfilteredCount: 5,
    dejavuCount: 2,
    dejavuFilters: { encounters: 1 },
    startBlockedReasons: ['Other blocker'],
  };
  const shortage = snapshotShortage(accepted);
  if (!shortage) throw new Error('Expected filtered shortage');
  expect(snapshotShortage(accepted, true)).toBe(serviceMessage(shortage, true));
  expect(snapshotShortage(accepted, true)).toBe(
    'После фильтрации доступно 2, нужно 5. Ослабьте фильтры или уменьшите число раундов.',
  );
  accepted.startBlockedReasons.push(shortage);
  const reset = { ...accepted, ...pendingAvailability(accepted), dejavuFilters: {} };
  expect(reset.dejavuCount).toBeUndefined();
  expect(reset.dejavuUnfilteredCount).toBeUndefined();
  expect(reset.startBlockedReasons).toEqual(['Updating shared panorama count…', 'Other blocker']);
  expect(snapshotShortage(reset)).toBeNull();
  expect(snapshotShortage(accepted)).toBe(shortage);
  expect(accepted.startBlockedReasons).toContain(shortage);
  const unfiltered = { ...accepted, dejavuFilters: {}, dejavuCount: 5, startBlockedReasons: [] };
  const applying = {
    ...unfiltered,
    ...pendingAvailability(unfiltered),
    dejavuFilters: { minDays: 30 },
  };
  expect(applying.dejavuCount).toBeUndefined();
  expect(applying.startBlockedReasons).toEqual(['Updating shared panorama count…']);
  expect(pendingAvailability({ ...accepted, ghostMode: true })).toEqual({});
  expect(pendingAvailability({ ...accepted, map: 'standard' })).toEqual({});
});
