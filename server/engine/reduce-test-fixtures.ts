import { buildQuotaMetric } from '../storage/quota.ts';
import { type HarnessCatalogEntry } from '../../shared/protocol.ts';
import { createDefaultSettings, type SettingsFile } from '../../shared/storage-schemas.ts';
import { createInitialRoomState, type RoomState, type RoundTarget } from './types.ts';
import { reduce } from './reduce.ts';

export function makeSettings(overrides: Partial<SettingsFile> = {}): SettingsFile {
  return {
    ...createDefaultSettings(),
    map: 'standard',
    region: 'world',
    rounds: 2,
    roundDurationSec: 90,
    moveEnabled: true,
    aiWaitWindowSec: 30,
    showMatchStandings: true,
    pushEnabled: false,
    pushSeconds: 15,
    allowBotPush: true,
    bots: [],
    ...overrides,
  };
}

function makeHarnesses(): HarnessCatalogEntry[] {
  return [
    { id: 'claude', available: true, readsOwnerFiles: false, models: ['haiku', 'sonnet'] },
    { id: 'codex', available: true, readsOwnerFiles: false, models: ['gpt-6-luna'] },
    {
      id: 'agy',
      available: false,
      reason: 'не авторизован',
      readsOwnerFiles: true,
      models: ['gemini-3.8-flash-low'],
    },
  ];
}

export function makeRoom(overrides: Partial<RoomState> = {}): RoomState {
  const base = createInitialRoomState({
    matchId: 'm1',
    fakeMode: false,
    settings: makeSettings(),
    quotaSummary: {
      metrics: {
        static: buildQuotaMetric(0, 8000),
        pano: buildQuotaMetric(0, 4000),
        map: buildQuotaMetric(0, 8000),
      },
      staticUsed: 0,
      staticCeiling: 8000,
      staticWorstCase: 10,
      panoUsed: 0,
      panoCeiling: 4000,
      panoWorstCase: 2,
      mapUsed: 0,
      mapCeiling: 8000,
      mapWorstCase: 2,
      needsResetConfirm: false,
      sufficient: true,
    },
    tunnel: { mode: 'local', status: 'local', inviteUrl: null, changedSinceStart: false },
    availableHarnesses: makeHarnesses(),
  });
  return { ...base, ...overrides };
}

export function makeTarget(round = 1): RoundTarget {
  return {
    panoId: `pano-${round}`,
    lat: 55.75,
    lng: 37.61,
    countryId: round === 1 ? 'RUS' : '250',
    countryNameRu: round === 1 ? 'Россия' : 'Франция',
    map: 'standard',
    region: 'world',
    fakeSceneIndex: round - 1,
  };
}

export function startActiveBotRound(settings: SettingsFile, target = makeTarget(1)): RoomState {
  let state = makeRoom({ settings });
  state = reduce(
    state,
    { type: 'player_join', playerId: 'h', secret: 's1', name: 'Хост', color: 'p-1', isHost: true },
    100,
  ).state;
  state = reduce(state, { type: 'add_bot', playerId: 'h' }, 110).state;
  state = reduce(state, { type: 'start_match', playerId: 'h' }, 1000).state;
  state = reduce(
    state,
    {
      type: 'round_prepared',
      matchId: 'm1',
      gen: state.gen,
      roundNumber: 1,
      target,
    },
    1100,
  ).state;
  state = reduce(state, { type: 'pano_loaded', playerId: 'h', roundNumber: 1 }, 1200).state;
  return reduce(state, { type: 'countdown_done', matchId: 'm1', gen: state.gen }, 10_000).state;
}
