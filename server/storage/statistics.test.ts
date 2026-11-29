import { expect, test } from 'bun:test';
import { MATCH_RECORD_VERSION, type MatchRecord } from '../../shared/storage-schemas.ts';
import { getStatisticsMatch, getStatisticsOverview } from './statistics.ts';

type Participant = MatchRecord['participants'][number];
const viewer = { profileId: 'viewer-profile', nick: 'Оля', color: 'p-1' } as const;

function player(id: string, profileId: string, name = 'Саша'): Participant {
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

function record(hour: string, participants: Participant[]): MatchRecord {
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

test('peer statistics combine stable profiles across seats and include only shared matches', () => {
  const old = record('10', [player('own-old', viewer.profileId), player('peer-old', 'peer')]);
  const latest = record('11', [
    player('own-new', viewer.profileId),
    player('peer-new', 'peer', 'Паша'),
    player('other-seat', 'other'),
  ]);
  const privateMatch = record('12', [
    player('peer-private', 'peer'),
    player('stranger-seat', 'stranger'),
  ]);
  const records = [old, latest, privateMatch];
  const peers = getStatisticsOverview(records, viewer, 'self', 0)?.players ?? [];
  expect(peers.map(({ name, games }) => [name, games])).toEqual([
    ['Оля', 2],
    ['Паша', 2],
    ['Саша', 1],
  ]);
  const peer = peers.find(({ name }) => name === 'Паша');
  if (!peer) throw new Error('Shared peer was omitted');
  const result = getStatisticsOverview(records, viewer, peer.id, 0);
  expect(result?.metrics).toEqual({
    rounds: 2,
    averageScore: 4000,
    averageDistanceKm: 12,
    countryHits: 2,
    countryAttempts: 2,
  });
  expect(result?.countries).toMatchObject([{ country: 'Франция', rounds: 2 }]);
  expect(result?.modes).toMatchObject([{ map: 'cities', moveEnabled: false, games: 2 }]);
  expect(new Set(result?.matches.map(({ id }) => id)).size).toBe(2);
  const match = result?.matches[0];
  if (!match) throw new Error('Shared match was omitted');
  expect(getStatisticsMatch(records, 'stranger', match.id)).toBeNull();
  expect(getStatisticsMatch(records, viewer.profileId, match.id)?.rounds[0]?.answers).toHaveLength(
    3,
  );
});

test('legacy history contributes match metrics without inventing per-round human answers', () => {
  const legacy = record('10', [player('own-seat', viewer.profileId)]);
  legacy.rounds.forEach((round) => {
    delete round.answers;
  });
  const result = getStatisticsOverview([legacy], viewer, 'self', 0);
  expect(result?.metrics).toEqual({
    rounds: 1,
    averageScore: 4000,
    averageDistanceKm: 12,
    countryHits: 0,
    countryAttempts: 0,
  });
  expect(result?.countries).toEqual([]);
  const match = result?.matches[0];
  if (!match) throw new Error('Legacy match was omitted');
  expect(getStatisticsMatch([legacy], viewer.profileId, match.id)?.rounds[0]).toMatchObject({
    targetLat: 48.86,
    targetLng: 2.35,
    hasArchivedAnswers: false,
    answers: [],
  });
});
