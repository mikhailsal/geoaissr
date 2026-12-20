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
    playedRounds: 2,
    rounds: [round, { ...round, roundNumber: 2, answers: [] }],
    humanVsAi: { visible: true, humansTotal: 6500, aiTotal: 1200 },
    roundGrowth: growth,
  };
  expect(archiveScale(match)).toBe(6000 + 5250);
  expect(archiveScale({ ...match, rounds: [round] })).toBe(6000 + 5250);
  expect(archiveScale({ ...match, rounds: [] })).toBe(6500);
});

test('the saved rule sets the same ceiling as live play even if nobody reached it', () => {
  const countryBonus = { countryBonusEnabled: true, countryMultiplier: 1.2, countryScoreCap: 5700 };
  const match = {
    playedRounds: 2,
    rounds: [],
    humanVsAi: { visible: true, humansTotal: 2400, aiTotal: 900 },
    countryBonus,
  };
  expect(archiveScale(match)).toBe(11400);
  expect(archiveScale({ ...match, roundGrowth: growth })).toBe(5700 + 5985);
  expect(archiveScale({ ...match, countryBonus: { ...countryBonus, countryScoreCap: 7000 } })).toBe(
    12000,
  );
  expect(
    archiveScale({ ...match, countryBonus: { ...countryBonus, countryBonusEnabled: false } }),
  ).toBe(10000);
  expect(archiveScale({ ...match, countryBonus: { ...countryBonus, countryScoreCap: 0 } })).toBe(
    10000,
  );
});
