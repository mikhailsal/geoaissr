import type {
  HarnessCatalogEntry,
  QuotaSummaryView,
  TunnelStatusView,
} from '../../shared/protocol.ts';
import type { SettingsFile } from '../../shared/storage-schemas.ts';
import { planMixedCamera } from './camera.ts';
import type { RoomState } from './types.ts';

export function createInitialRoomState(opts: {
  matchId: string;
  fakeMode: boolean;
  settings: SettingsFile;
  settingsNotice?: string;
  quotaWarning?: string;
  quotaSummary: QuotaSummaryView;
  tunnel: TunnelStatusView;
  availableHarnesses: HarnessCatalogEntry[];
  timing?: RoomState['timing'];
}): RoomState {
  return {
    ...(opts.timing ? { timing: opts.timing } : {}),
    wins6h: {
      byProfileId: Object.create(null) as Record<string, number>,
      byBotId: Object.create(null) as Record<string, number>,
    },
    matchId: opts.matchId,
    gen: 1,
    matchStartedAt: null,
    phase: 'LOBBY',
    fakeMode: opts.fakeMode,
    settings: opts.settings,
    cameraSchedule: planMixedCamera(opts.settings),
    settingsNotice: opts.settingsNotice,
    quotaWarning: opts.quotaWarning,
    quotaSummary: opts.quotaSummary,
    tunnel: opts.tunnel,
    availableHarnesses: opts.availableHarnesses,
    players: {},
    playerOrder: [],
    usedCountryIds: [],
    roundNumber: 0,
    loadingOrActive: null,
    results: null,
    playedRounds: [],
    humanVsAiTotal: { humans: 0, ai: 0 },
  };
}
