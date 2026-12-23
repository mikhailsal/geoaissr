import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { MatchRecord } from '../../shared/storage-schemas';

// Two copies of one model play all three games. The viewer and each bot win once.
export function seedCharacterWins(dataDir: string, match: MatchRecord): void {
  const [host, ai] = match.participants;
  const round = match.rounds[0];
  const telemetry = round?.bots[0];
  if (!host || !ai || !round || !telemetry) throw new Error('Missing standings fixture');
  const players = [
    host,
    { ...ai, id: 'atlas-seat', name: 'Атлас' },
    { ...ai, id: 'compass-seat', name: 'Компас', color: 'p-5' as const },
  ];
  const games = players.map((winner, index): MatchRecord => {
    const end = Date.parse(match.endedAt) + index * 120_000;
    const participants = players.map((player) => ({
      ...player,
      rank: player === winner ? 1 : 2,
      totalScore: player === winner ? 3200 : 2100,
    }));
    // Another human joined the first two games but never submitted a guess.
    if (index < 2) {
      participants.push({
        ...host,
        id: 'guest-seat',
        profileId: 'guest-profile',
        name: 'Лена',
        color: 'p-6',
        rank: 4,
        answeredRounds: 0,
        totalScore: 0,
        totalDistanceKm: 0,
      });
    }
    const bots = participants
      .filter((p) => p.isAi)
      .map((p) => ({
        ...telemetry,
        botId: p.id,
        name: p.name,
        model: 'atlas-mini',
        score: p.totalScore,
      }));
    return {
      ...match,
      matchId: `characters-${String(index)}`,
      startedAt: new Date(end - 60_000).toISOString(),
      endedAt: new Date(end).toISOString(),
      plannedRounds: 1,
      playedRounds: 1,
      participants,
      humanVsAi: {
        visible: true,
        humansTotal: winner.isAi ? 2100 : 3200,
        aiTotal: winner.isAi ? 5300 : 4200,
      },
      rounds: [{ ...round, bots }],
    };
  });
  writeFileSync(
    path.join(dataDir, 'matches.jsonl'),
    games.map((game) => JSON.stringify(game)).join('\n') + '\n',
  );
}
