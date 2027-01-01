import { expect, test } from 'bun:test';
import { REGION_COUNTRIES } from '../../shared/regions.ts';
import { createPlaceGuard } from './detective/guard.ts';
import { describePlayArea } from './runner-types.ts';

test('prompts use the dataset name even when the country has no two-letter ISO code', () => {
  expect(describePlayArea({ map: 'standard', region: 'country:CYN' })).toBe(
    'Turkish Republic of Northern Cyprus',
  );
  expect(describePlayArea({ map: 'standard', region: 'country:USA' })).toBe(
    'United States of America',
  );
});

test('the Detective guard recognises every canonical country label alongside display aliases', () => {
  const guard = createPlaceGuard();
  for (const { name } of REGION_COUNTRIES) {
    expect(guard.findPlaceWord(name)).not.toBeNull();
  }
  expect(guard.findPlaceWord('East Timor')).toBe('timor');
  expect(guard.findPlaceWord('Timor-Leste')).toBe('leste');
});
