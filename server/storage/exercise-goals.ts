import {
  createDefaultSettings,
  type MatchRecord,
  type SettingsFile,
  type StoredProfile,
} from '../../shared/storage-schemas.ts';

const goals = { scoreTarget: 150_000, startingHealth: 5000 };
const growth = { roundGrowthEnabled: true, roundGrowthPercent: 12, roundGrowthStartRound: 3 };

export const exerciseSettings: SettingsFile = {
  ...createDefaultSettings(),
  ...goals,
  ...growth,
  winCondition: 'damage',
  countryBonusEnabled: true,
  countryMultiplier: 1.4,
  countryScoreCap: 6200,
  otherGoalGrowth: { roundGrowthEnabled: false, roundGrowthPercent: 7, roundGrowthStartRound: 4 },
};

// The same perfect pin and missed answer end a damage duel but not a race to 150,000.
export function goalFixture(
  base: MatchRecord,
  first: StoredProfile,
  second: StoredProfile,
  winCondition: 'score' | 'damage',
): MatchRecord {
  const completed = winCondition === 'damage';
  const playedRounds = completed ? 1 : 21;
  const totalScore = playedRounds * 6200;
  const rounds = Array.from({ length: playedRounds }, (_, i) => ({
    roundNumber: i + 1,
    targetLat: 55,
    targetLng: 37,
    countryNameRu: 'Россия',
    humanWaitMs: 30_000,
    bots: [],
    answers: [
      {
        id: 'a',
        lat: 55,
        lng: 37,
        distanceKm: 0,
        roundScore: 6200,
        countryBonusPoints: 1200,
        correctCountry: true,
      },
      {
        id: 'b',
        lat: null,
        lng: null,
        distanceKm: null,
        roundScore: 0,
        countryBonusPoints: 0,
        correctCountry: false,
      },
    ],
  }));
  return {
    ...base,
    ...goals,
    winCondition,
    completed,
    endedAt: completed ? base.endedAt : '2024-01-01T00:21:00.000Z',
    playedRounds,
    plannedRounds: playedRounds,
    moveEnabled: true,
    cameraModes: ['moving', 'stationary'],
    cameraShuffle: false,
    cameraSchedule: rounds.map((_, i) => (i % 2 === 0 ? 'moving' : 'stationary')),
    participants: [seat(first, 'a', 1, totalScore, playedRounds), seat(second, 'b', 2, 0, 0)],
    humanVsAi: { visible: false, humansTotal: totalScore, aiTotal: 0 },
    rounds,
    ...(completed && {
      roundGrowth: growth,
      damage: [
        { id: 'a', health: 5000, damage: 0, score: totalScore, rank: 1 },
        { id: 'b', health: 0, damage: 5000, score: 0, rank: 2, eliminatedRound: 1 },
      ],
    }),
  };
}

function seat(
  profile: StoredProfile,
  id: string,
  rank: number,
  totalScore: number,
  answeredRounds: number,
) {
  return {
    id,
    profileId: profile.profileId,
    name: profile.nick,
    color: profile.color,
    isAi: false,
    rank,
    totalScore,
    answeredRounds,
    totalDistanceKm: 0,
  };
}
