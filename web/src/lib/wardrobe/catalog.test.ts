import { expect, test } from 'bun:test';
import { avatarChoices } from '../../../../shared/avatar-catalog';
import basePresets from '../../../../shared/avatar-presets.json';
import { PARTICIPANT_COLOR_IDS } from '../../../../shared/colors';
import { participantColorLabel } from '../../i18n/wardrobe';
import { palettes } from '../../i18n/wardrobe-options';
import { groups, items, presets, slotNames } from './catalog';

// Value: protects=English labels and stable thumbnail positions; fails_when=a new option
// leaks a legacy label or a translated preset changes its payload; seam=wardrobe catalog;
// no_claim=rendered geometry or language switch behavior.
test('default wardrobe labels are English without changing the catalog or preset order', () => {
  const names = [...Object.values(slotNames), ...PARTICIPANT_COLOR_IDS.map(participantColorLabel)];
  for (const group of groups) {
    names.push(group.name);
    for (const slot of group.slots) {
      const choices = items(slot);
      expect(choices.map((choice) => choice.id)).toEqual(avatarChoices[slot]);
      names.push(...choices.map((choice) => choice.label));
    }
  }
  for (const palette of Object.values(palettes))
    names.push(...palette.map((swatch) => swatch.label));
  names.push(...presets.map((preset) => preset.label));
  for (const label of names) {
    expect(label).toMatch(/[a-z]/i);
    expect(label).not.toMatch(/\p{Script=Cyrillic}/u);
  }
  expect(presets.map(({ id, changes }) => ({ id, changes }))).toEqual(
    basePresets.map(({ id, changes }) => ({ id, changes })),
  );
  expect(presets.find((preset) => preset.id === 'pilot')?.label).toBe('Lunar Pilot');
  expect(items('outfit')[0]?.label).toBe('Orbit bomber');
  expect(participantColorLabel('p-1')).toBe('orange');
});
