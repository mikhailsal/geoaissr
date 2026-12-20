import { expect, test } from 'bun:test';
import { archiveScale, matchMaximum } from './team-score-scale';

const growth = { roundGrowthEnabled: true, roundGrowthStartRound: 2, roundGrowthPercent: 5 };

test('the team scale sums only played rounds with the actual growth, cap and rounding', () => {
  const settings = {
    ...growth,
    countryBonusEnabled: true,
    countryScoreCap: 6000,
    countryMultiplier: 1.3,
  };
  expect(matchMaximum(1, settings)).toBe(6000);
  expect(matchMaximum(2, settings)).toBe(6000 + 6300);
  expect(matchMaximum(3, { ...settings, countryBonusEnabled: false })).toBe(5000 + 5250 + 5512);
});

test('archive scale preserves growth and allows recorded scores above a perfect distance score', () => {
  const round = {
    roundNumber: 1,
    countryNameRu: 'Канада',
    targetLat: 50,
    targetLng: -90,
    hasArchivedAnswers: true,
    answers: [{ id: 'a', lat: 50, lng: -90, distanceKm: 0, roundScore: 6000 }],
  };
  const match = {
    rounds: [round, { ...round, roundNumber: 2, answers: [] }],
    humanVsAi: { visible: true, humansTotal: 6500, aiTotal: 1200 },
    roundGrowth: growth,
  };
  expect(archiveScale(match)).toBe(6000 + 5250);
  expect(archiveScale({ ...match, rounds: [] })).toBe(6500);
});
