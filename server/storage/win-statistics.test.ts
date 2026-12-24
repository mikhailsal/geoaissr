import { expect, test } from 'bun:test';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { getStatisticsOverview } from './statistics.ts';
import { player, record, viewer } from './statistics-fixtures.ts';

function botGame(hour: string, slots: [string, string, number][]): MatchRecord {
  const human = { ...player('a', viewer.profileId), rank: 2 };
  const bots = slots.map(([id, , rank]) => ({
    ...player(id, '', 'Same bot'),
    profileId: undefined,
    isAi: true,
    rank,
  }));
  const game = record(hour, [human, ...bots]);
  const round = game.rounds[0];
  if (!round) throw new Error('Missing round');
  round.bots = slots.map<MatchRecord['rounds'][number]['bots'][number]>(([botId, model]) => ({
    botId,
    model,
    name: 'Same bot',
    harness: 'codex',
    hadGuessBeforeStop: true,
    timeToFirstGuessMs: 0,
    timeToLastGuessMs: 0,
    turnsUsed: 1,
    score: 4000,
    distanceKm: 12,
    terminationReason: 'done',
  }));
  return game;
}

test('model copies share one game, not one place, and model changes follow the archive', () => {
  const games = [
    botGame('01', [
      ['bot', 'alpha', 2],
      ['second', 'alpha', 1],
    ]),
    botGame('02', [
      ['second', 'alpha', 1],
      ['third', 'alpha', 1],
    ]),
    botGame('03', [['bot', 'provider/beta', 1]]),
  ];
  expect(
    getStatisticsOverview(games, viewer, 'self', 0, { includeWinTable: true })?.winTable,
  ).toEqual([
    { name: 'provider/beta', isAi: true, wins: 1, games: 1 },
    { name: 'alpha', isAi: true, wins: 1, games: 2 },
    { name: 'Оля', isAi: false, isSelf: true, wins: 0, games: 3 },
  ]);
});

test('missing or unsafe models do not expose bot settings or invent a model from billing', () => {
  const legacy = botGame('01', [['bot', '', 1]]);
  const detective = botGame('02', [['bot', '', 1]]);
  const unsafe = botGame('03', [['bot', 'sk-not-a-model', 1]]);
  const old = legacy.rounds[0];
  const answer = detective.rounds[0]?.answers?.find((a) => a.id === 'bot');
  if (!old || !answer) throw new Error('Missing archived answer');
  old.bots = [];
  for (const entry of old.answers ?? []) {
    if (entry.id === 'bot') entry.bot = { matchedModelId: 'estimate', isApproximateMatch: true };
  }
  answer.bot = { roleModels: { brain: 'primary', eyes: 'secondary' } };
  const stats = getStatisticsOverview([legacy, detective, unsafe], viewer, 'self', 0, {
    includeWinTable: true,
  });
  expect(stats?.winTable).toEqual([
    { name: 'Неизвестная модель', isAi: true, wins: 2, games: 2 },
    { name: 'primary', isAi: true, wins: 1, games: 1 },
    { name: 'Оля', isAi: false, isSelf: true, wins: 0, games: 3 },
  ]);
});

test('an API route stays private across CLI reuse and an API brain fallback with empty telemetry', () => {
  const route = 'provider/private';
  const api = botGame('01', [['bot', '', 1]]);
  const saved = api.rounds[0];
  const telemetry = saved?.bots[0];
  const answer = saved?.answers?.find((a) => a.id === 'bot');
  if (!telemetry || !answer) throw new Error('Missing brain fixture');
  telemetry.harness = 'api';
  answer.bot = { roleModels: { brain: route, eyes: 'provider/eyes' } };
  const cli = botGame('02', [
    ['new-copy', route, 1],
    ['bot', 'public-cli', 2],
  ]);
  const stats = getStatisticsOverview([api, cli], viewer, 'self', 0, { includeWinTable: true });
  expect(stats?.winTable?.filter((row) => row.isAi)).toEqual([
    { name: 'Same bot', isAi: true, wins: 2, games: 2 },
    { name: 'public-cli', isAi: true, wins: 0, games: 1 },
  ]);
});
