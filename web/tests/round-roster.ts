import { expect, type Page, type WebSocketRoute } from '@playwright/test';
import { PARTICIPANT_COLOR_IDS } from '../../shared/colors';
import type {
  BotSlotLobbyView,
  ClientViewState,
  QuotaMetricView,
  RoundResultEntryView,
  ServerMessage,
} from '../../shared/protocol';

const metric: QuotaMetricView = {
  used: 0,
  ceiling: 100,
  percent: 0,
  dailyAvg: null,
  projectedMonth: null,
  status: 'ok',
};
const settings = {
  matchId: 'portugal',
  gen: 1,
  phase: 'ROUND_RESULTS',
  viewerId: 'host',
  viewerIsHost: true,
  viewerIsSpectator: false,
  hostConnected: true,
  fakeMode: true,
  totalRounds: 5,
  roundDurationSec: 60,
  moveEnabled: true,
  map: 'standard',
  region: 'world',
  replyLanguage: 'en',
  aiWaitWindowSec: 0,
  showMatchStandings: true,
  pauseEveryRounds: 1,
  pushEnabled: false,
  pushSeconds: 15,
  allowBotPush: false,
  countryBonusEnabled: true,
  countryMultiplier: 1.25,
  countryScoreCap: 5000,
  roundGrowthPercent: 10,
  roundGrowthStartRound: 2,
  startBlockedReasons: [],
  availableHarnesses: [],
  tunnel: { mode: 'local', status: 'local', inviteUrl: null, changedSinceStart: false },
  quota: {
    metrics: { static: metric, pano: metric, map: metric },
    staticUsed: 0,
    staticCeiling: 100,
    staticWorstCase: 0,
    panoUsed: 0,
    panoCeiling: 100,
    panoWorstCase: 0,
    mapUsed: 0,
    mapCeiling: 100,
    mapWorstCase: 0,
    needsResetConfirm: false,
    sufficient: true,
  },
} satisfies Partial<ClientViewState>;

const host: ClientViewState['players'][number] = {
  id: 'host',
  name: 'Оля',
  color: 'p-1',
  wins6h: 0,
  isHost: true,
  isSpectator: false,
  connected: true,
  panoLoaded: true,
  hasPin: true,
  confirmed: true,
  totalScore: 5000,
  answeredRounds: 1,
  totalDistanceKm: 0,
};

function bot({ id, name, color }: RoundResultEntryView): BotSlotLobbyView {
  return {
    id,
    name,
    color,
    enabled: true,
    harness: 'codex',
    model: 'fake',
    effort: 'low',
    moveLimit: 1,
    imageSize: 400,
    budgetSec: 60,
    difficultyPreset: 'amateur',
    personalityPreset: 'neutral',
    personalityText: '',
    wins6h: 0,
  };
}

type Scenario = 'ghost-preview' | 'rounds' | 'damage' | 'mixed' | 'edge' | 'chip' | 'short';
export const longName = 'СамыйДлинныйПортугальскийНик';
const names = [
  'Оля',
  'Клод',
  'Мира',
  'Ника',
  'Лев',
  'Ира',
  'Рой',
  'Вера',
  'Ян',
  'Вова',
  'Макс',
  'Тим',
];

function roster(count: 4 | 12, scenario: Scenario): RoundResultEntryView[] {
  const scores =
    scenario === 'mixed'
      ? [5500, 4400, 3344, 1]
      : [5000, 4000, 3000, 1000, 937, 800, 700, 600, 500, 400, 300, 200];
  if (scenario === 'chip') scores[1] = 4999;
  return scores.slice(0, count).map((score, i) => {
    const missing = scenario === 'edge' && i === 3;
    const roundScore = missing ? 0 : score;
    const name = scenario === 'edge' && i === 1 ? longName : names[i];
    const color = PARTICIPANT_COLOR_IDS[i];
    if (!name || !color) throw new Error(`Missing fixture seat ${i}`);
    return {
      name,
      color,
      id: i ? `bot-${i}` : host.id,
      wins6h: 0,
      thumbs: [],
      isAi: i > 0,
      rank: i + 1,
      lat: missing ? null : 38.72 + i * (scenario === 'edge' ? 3 : 1),
      lng: missing ? null : -9.14 + i * (scenario === 'edge' ? 3 : 1),
      distanceKm: missing ? null : 123 * i,
      correctCountry: i < 2 || (scenario === 'mixed' && i === 3),
      countryBonusPoints: i === 1 ? 800 : undefined,
      growthPoints: scenario === 'mixed' ? [500, 400, 304][i] : undefined,
      roundScore,
      totalScore: roundScore + (scenario === 'mixed' ? 100 : 0),
      explanation: i ? 'Узнал Лиссабон.' : undefined,
    };
  });
}

function roundView(count: 4 | 12, scenario: Scenario): ClientViewState {
  const entries = roster(count, scenario);
  const humansRound = scenario === 'mixed' ? 5500 : 5000;
  const bots = entries.slice(1);
  const aiRound = Math.round(bots.reduce((sum, e) => sum + e.roundScore, 0) / bots.length);
  const short = scenario === 'short';
  const hp = short || scenario === 'damage' || scenario === 'edge' || scenario === 'chip';
  const damage: NonNullable<ClientViewState['damage']> = entries.map(({ id, rank, roundScore }) => {
    const knockedOut = scenario === 'edge' && rank === 3;
    const loss = humansRound - roundScore;
    return {
      id,
      health: knockedOut ? 0 : 10000 - loss,
      damage: loss,
      eliminatedRound: knockedOut ? 2 : undefined,
    };
  });
  const players = [{ ...host, totalScore: humansRound }];
  if (scenario === 'edge') {
    players.push({
      ...host,
      id: 'gone',
      name: 'Антон',
      color: 'p-5',
      isHost: false,
      connected: false,
    });
    damage.push({ id: 'gone', health: 0, damage: 0, forfeitedRound: 1, eliminatedRound: 1 });
  }
  return {
    ...settings,
    players,
    bots: bots.map(bot),
    roundNumber: scenario === 'mixed' || scenario === 'edge' ? 2 : 1,
    roundGrowthEnabled: scenario === 'mixed',
    startingHealth: 10000,
    winCondition: hp ? 'damage' : 'rounds',
    damage: hp ? damage : undefined,
    results: {
      targetLat: 38.72,
      targetLng: -9.14,
      countryNameRu: short ? 'Демократическая Республика Конго' : 'Португалия',
      myPinFeedback: short ? { pointsChange: -100, bestEarlierGain: 100 } : undefined,
      entries,
      matchStandings: entries.map(({ id, name, rank, totalScore }) => ({
        id,
        name,
        rank,
        totalScore,
      })),
      humanVsAi: {
        visible: true,
        humansRound,
        aiRound,
        humansTotal: humansRound + 100,
        aiTotal: aiRound + 100,
      },
    },
  };
}

function ghostPreview(view: ClientViewState): ClientViewState {
  if (!view.results) throw new Error('Missing preview results');
  return {
    ...view,
    map: 'dejavu',
    ghostMode: true,
    ghosts: [{ id: 'ghost', name: 'Оля', color: 'p-5', isGhost: true }],
    pauseEveryRounds: 2,
    winCondition: 'damage',
    damage: undefined,
    results: { ...view.results, autoAdvance: true, matchStandings: undefined },
  };
}

/** Replay protocol snapshots through the real client without launching eleven bots. */
export async function openRoundRoster(
  page: Page,
  url: string,
  count: 4 | 12,
  scenario: Scenario = 'damage',
) {
  const view =
    scenario === 'ghost-preview'
      ? ghostPreview(roundView(count, 'damage'))
      : roundView(count, scenario);
  let socket: WebSocketRoute | undefined;
  function send(message: ServerMessage) {
    if (!socket) throw new Error('No round socket');
    socket.send(JSON.stringify(message));
  }
  function publish(version: number) {
    send({ type: 'state', serverNow: Date.now(), version, view });
  }
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (route) => {
      route.onMessage(() => {
        if (socket) return;
        socket = route;
        send({
          type: 'hello_ok',
          serverNow: Date.now(),
          role: 'host',
          browserMapsKey: null,
          fakeMode: true,
          restoredPlayerId: host.id,
          lobbySummary: null,
        });
        publish(1);
      });
    },
  );
  await page.goto(url);
  await expect(page.getByRole('table')).toBeVisible();
  return async () => {
    if (!view.results) throw new Error('No round results');
    view.results.readyIds = [host.id];
    publish(2);
    await expect(page.getByText('✓ готов', { exact: true })).toBeVisible();
  };
}
