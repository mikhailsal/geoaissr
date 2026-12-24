import { MATCH_RECORD_VERSION, type MatchRecord } from '../../shared/storage-schemas.ts';

export type Participant = MatchRecord['participants'][number];
export const viewer = { profileId: 'viewer-profile', nick: 'Оля', color: 'p-1' } as const;

export function player(id: string, profileId: string, name = 'Саша'): Participant {
  return {
    id,
    profileId,
    name,
    color: 'p-1',
    isAi: false,
    totalScore: 4000,
    rank: 1,
    answeredRounds: 1,
    totalDistanceKm: 12,
  };
}

export function record(hour: string, participants: Participant[]): MatchRecord {
  return {
    version: MATCH_RECORD_VERSION,
    matchId: 'shared-process-id',
    startedAt: `2026-11-29T${hour}:00:00.000Z`,
    endedAt: `2026-11-29T${hour}:01:00.000Z`,
    map: 'cities',
    region: 'world',
    plannedRounds: 1,
    playedRounds: 1,
    moveEnabled: false,
    participants,
    humanVsAi: { visible: false, humansTotal: 4000, aiTotal: 0 },
    rounds: [
      {
        roundNumber: 1,
        targetLat: 48.86,
        targetLng: 2.35,
        countryNameRu: 'Франция',
        humanWaitMs: null,
        bots: [],
        answers: participants.map(({ id }) => ({
          id,
          lat: 48.81,
          lng: 2.24,
          distanceKm: 12,
          roundScore: 4000,
          correctCountry: true,
        })),
      },
    ],
  };
}

export function personalGames() {
  const participants = () => [player('me', viewer.profileId), player('other', 'peer')];
  const finished = record('10', participants());
  const stopped = record('11', participants());
  stopped.plannedRounds = 3;
  finished.plannedRounds = 2;
  finished.playedRounds = 2;
  finished.moveEnabled = true;
  for (const p of finished.participants) {
    p.totalScore = 2000;
    p.answeredRounds = 2;
    p.totalDistanceKm = 200;
  }
  const first = finished.rounds[0];
  if (!first?.answers) throw new Error('Missing sample answers');
  first.countryNameRu = 'Италия';
  for (const answer of first.answers) {
    answer.roundScore = 1000;
    answer.distanceKm = 100;
    answer.privateGuessTrail = [
      { lat: 1, lng: 2 },
      { lat: 2, lng: 2 },
    ];
    answer.privatePinFeedback = { pointsChange: 100, bestEarlierGain: 0 };
  }
  finished.rounds.push({ ...first, roundNumber: 2 });
  return [finished, stopped];
}
