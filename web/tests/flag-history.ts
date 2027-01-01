import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  MATCH_RECORD_VERSION,
  profilesFileSchema,
  type MatchRecord,
} from '../../shared/storage-schemas';
import type { StartedFakeApp } from './helpers';

// A country-specific match provides a region flag in both history and mode summaries.
// Three paired answers qualify for country comparisons; a moved pin also yields a replay link.
export async function seedFlagHistory(app: StartedFakeApp) {
  const raw: unknown = JSON.parse(readFileSync(path.join(app.dataDir, 'profiles.json'), 'utf8'));
  const host = profilesFileSchema.parse(raw).profiles[0];
  if (!host) throw new Error('Missing fake host profile');
  const now = Date.now();
  const mine = {
    id: 'host',
    lat: 35.68,
    lng: 139.7,
    roundScore: 4600,
    distanceKm: 5,
    correctCountry: true,
    privateGuessTrail: [
      { lat: 35, lng: 135 },
      { lat: 35.68, lng: 139.7 },
    ],
    privatePinFeedback: { pointsChange: 300, bestEarlierGain: 0 },
  };
  const rival = { id: 'guest', lat: 34, lng: 136, roundScore: 2000, distanceKm: 380 };
  // The fourth round exercises the Intl-only territory lookup, outside the polygon dataset.
  const rounds = [1, 2, 3, 4];
  const match: MatchRecord = {
    version: MATCH_RECORD_VERSION,
    matchId: 'flag-history',
    startedAt: new Date(now - 120_000).toISOString(),
    endedAt: new Date(now - 60_000).toISOString(),
    map: 'standard',
    region: 'country:JPN',
    plannedRounds: rounds.length,
    playedRounds: rounds.length,
    moveEnabled: true,
    participants: [
      {
        id: mine.id,
        profileId: host.profileId,
        name: host.nick,
        color: host.color,
        isAi: false,
        rank: 1,
        totalScore: mine.roundScore * rounds.length,
        answeredRounds: rounds.length,
        totalDistanceKm: mine.distanceKm * rounds.length,
      },
      {
        id: rival.id,
        name: 'Дима',
        color: 'p-4',
        isAi: false,
        rank: 2,
        totalScore: rival.roundScore * rounds.length,
        answeredRounds: rounds.length,
        totalDistanceKm: rival.distanceKm * rounds.length,
      },
    ],
    humanVsAi: {
      visible: false,
      humansTotal: (mine.roundScore + rival.roundScore) * rounds.length,
      aiTotal: 0,
    },
    rounds: rounds.map((roundNumber) => ({
      roundNumber,
      countryId: roundNumber === 4 ? 'iso:GU' : 'JPN',
      countryName: roundNumber === 4 ? 'Guam' : 'Japan',
      targetLat: 35.676,
      targetLng: 139.65,
      humanWaitMs: null,
      bots: [],
      answers: [mine, rival],
    })),
  };
  appendFileSync(path.join(app.dataDir, 'matches.jsonl'), JSON.stringify(match) + '\n');
  await app.restart();
}
