import {
  MATCH_RECORD_VERSION,
  type StoredProfile,
  type MatchRecord,
} from '../../shared/storage-schemas.ts';

export function historicalWin(profile: StoredProfile): MatchRecord {
  const now = new Date().toISOString();
  return {
    version: MATCH_RECORD_VERSION,
    matchId: 'before-cutover',
    startedAt: now,
    endedAt: now,
    map: 'standard',
    region: 'world',
    plannedRounds: 1,
    playedRounds: 1,
    moveEnabled: false,
    participants: [
      {
        profileId: profile.profileId,
        id: 'historical-seat',
        name: 'Earlier nickname',
        isAi: false,
        color: 'p-2',
        totalScore: 321,
        rank: 1,
        answeredRounds: 1,
        totalDistanceKm: 12,
      },
    ],
    humanVsAi: { visible: false, humansTotal: 321, aiTotal: 0 },
    rounds: [
      {
        roundNumber: 1,
        targetLat: 55,
        targetLng: 37,
        countryNameRu: 'Россия',
        humanWaitMs: 10,
        bots: [],
      },
    ],
  };
}
