import { expect, test } from 'bun:test';
import { buildReplayStandings, orderReplayEntries } from './replay-standings';

test('standings accumulate score and change leader after an unanswered round', () => {
  const rounds = [
    {
      roundNumber: 1,
      entries: [
        { id: 'human', roundScore: 4000, distanceKm: 10 },
        { id: 'bot', roundScore: 2000, distanceKm: 30 },
      ],
    },
    {
      roundNumber: 2,
      entries: [
        { id: 'human', roundScore: 0, distanceKm: null },
        { id: 'bot', roundScore: 2500, distanceKm: 25 },
      ],
    },
    {
      roundNumber: 3,
      entries: [
        { id: 'human', roundScore: 300, distanceKm: 30 },
        { id: 'bot', roundScore: 100, distanceKm: 40 },
      ],
    },
  ];
  const standings = buildReplayStandings(rounds, ['human', 'bot']);
  expect(standings.get(1)?.get('human')).toEqual({ totalScore: 4000, rank: 1, rankChange: null });
  expect(standings.get(1)?.get('bot')).toEqual({ totalScore: 2000, rank: 2, rankChange: null });
  expect(standings.get(2)?.get('human')).toEqual({ totalScore: 4000, rank: 2, rankChange: -1 });
  expect(standings.get(2)?.get('bot')).toEqual({ totalScore: 4500, rank: 1, rankChange: 1 });
  expect(standings.get(3)?.get('human')).toEqual({ totalScore: 4300, rank: 2, rankChange: 0 });
  expect(
    orderReplayEntries(rounds[2]?.entries ?? [], standings.get(3)).map(({ id }) => id),
  ).toEqual(['bot', 'human']);
});

test('a legacy score gap leaves the human total and overall places unknown', () => {
  const rounds = [
    {
      roundNumber: 1,
      hasArchivedAnswers: false,
      entries: [{ id: 'bot', roundScore: 2000, distanceKm: 30 }],
    },
    {
      roundNumber: 2,
      entries: [
        { id: 'human', roundScore: 4000, distanceKm: 10 },
        { id: 'bot', roundScore: 0, distanceKm: null },
      ],
    },
    { roundNumber: 4, entries: [{ id: 'bot', roundScore: 3000, distanceKm: 20 }] },
  ];
  const standings = buildReplayStandings(rounds, ['human', 'bot']);
  expect(standings.get(1)?.get('bot')).toEqual({ totalScore: 2000, rank: null, rankChange: null });
  expect(standings.get(2)?.get('human')).toBeUndefined();
  expect(standings.get(2)?.get('bot')).toEqual({ totalScore: 2000, rank: null, rankChange: null });
  expect(standings.has(4)).toBe(false);
});

test('partial answers only hide the missing participant score but leave all places unknown', () => {
  const rounds = [
    {
      roundNumber: 1,
      hasArchivedAnswers: true,
      missingScoreIds: ['missing'],
      entries: [{ id: 'host', roundScore: 4000, distanceKm: 10 }],
    },
    {
      roundNumber: 2,
      hasArchivedAnswers: true,
      entries: [
        { id: 'host', roundScore: 4000, distanceKm: 10 },
        { id: 'missing', roundScore: 1000, distanceKm: 50 },
        { id: 'late', roundScore: 3000, distanceKm: 15 },
      ],
    },
  ];
  const standings = buildReplayStandings(rounds, ['host', 'missing', 'late']);
  expect(standings.get(2)?.get('missing')).toBeUndefined();
  expect(standings.get(2)?.get('host')).toEqual({ totalScore: 8000, rank: null, rankChange: null });
  expect(standings.get(2)?.get('late')).toEqual({ totalScore: 3000, rank: null, rankChange: null });
});
