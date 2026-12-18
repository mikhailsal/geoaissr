import { buildQuotaMetric } from '../storage/quota.ts';
import { type HarnessCatalogEntry } from '../../shared/protocol.ts';
import { createDefaultSettings, type SettingsFile } from '../../shared/storage-schemas.ts';
import { createInitialRoomState, type RoomState, type RoundTarget } from './types.ts';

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
