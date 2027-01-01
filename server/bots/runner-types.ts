import type { BotCostEstimate, BotTokenUsage } from '../../shared/bot-results.ts';
import type { MapId } from '../../shared/maps.ts';
import { isAreaRegionId, type AreaRegionId, type RegionId } from '../../shared/region-ids.ts';
import { getCountryOfRegion } from '../../shared/regions.ts';
import type { PlayStyleFallback } from '../../shared/play-style.ts';
import type { ReplyLanguage } from '../../shared/reply-languages.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import type { EngineEvent, RoundTarget } from '../engine/types.ts';
import type { BotImageService } from '../images/bot-image-service.ts';
import type { LocationService } from '../location.ts';
import type { ServerLogger } from '../log.ts';
import type { BotToolApiServer } from './api.ts';
import type { ActiveBotHandle, CustomBotLaunchBuilder } from './process.ts';

// Keep bot text independent of the lobby language until shared region and map labels are English.
const AREA_NAMES: Record<AreaRegionId, string> = {
  world: 'World',
  europe: 'Europe',
  asia: 'Asia',
  north_america: 'North America',
  south_america: 'South America',
  africa: 'Africa',
  oceania: 'Oceania',
};

const MAP_NOTES: Record<MapId, string> = {
  standard: '',
  wild: '; map “Wilderness”: random points sampled by country area, usually far from cities',
  cities: '; map “Cities”: built-up areas in cities with at least 500,000 people',
  megacities: '; map “Megacities”: only cities with at least 5 million people',
  capitals: '; map “Capitals”: national capitals only',
  airports: '; map “World Airports”: within 5 km of an airport with scheduled flights',
  highlands: '; map “Highlands”: cities of at least 100,000 people above 2,000 m elevation',
  north: '; map “North”: only north of 60° N',
  retro: '; map “Retro”: panoramas taken before 2012',
  dejavu: '; map “Déjà vu”: panoramas all human players have seen before',
};

const countryNames = new Intl.DisplayNames('en', { type: 'region' });

function promptRegion(region: RegionId): string {
  if (isAreaRegionId(region)) return AREA_NAMES[region];
  const iso = getCountryOfRegion(region)?.iso;
  return iso && /^[A-Z]{2}$/.test(iso) ? (countryNames.of(iso) ?? region) : region;
}

/** Keep the existing export for the Detective and eval callers until the region API rename. */
export function describePlayAreaRu(target: Pick<RoundTarget, 'map' | 'region'>): string {
  return `${promptRegion(target.region)}${MAP_NOTES[target.map]}`;
}

/** A launch refusal completes the host request but is not evidence about the bot. */
export type VisionCheckOutcome =
  | { passed: boolean; elapsedMs: number; message: string; skipped?: never }
  | { passed: false; elapsedMs: 0; message: string; skipped: 'launch_limit' };

export interface BotRunner {
  startRoundBots: (opts: {
    matchId: string;
    gen: number;
    roundNumber: number;
    target: RoundTarget;
    bots: BotSlotConfig[];
    moveEnabled: boolean;
    replyLanguage?: ReplyLanguage;
    /** Slots set to Detective that play Intuit this round, with the reason; logged, not acted on. */
    styleFallbacks?: Record<string, PlayStyleFallback>;
  }) => void;
  releaseObserve: (matchId: string, gen: number, roundNumber: number, blinkEndsAt?: number) => void;
  /** The engine shortened the round: remaining time and the urgent nudge use `atMs` from now on. */
  setRoundDeadline: (matchId: string, gen: number, roundNumber: number, atMs: number) => void;
  stopBot: (matchId: string, gen: number, botId: string, reason: string) => void;
  stopAll: (reason: string) => Promise<void>;
  runVisionCheck: (bot: BotSlotConfig) => Promise<VisionCheckOutcome>;
  getApiBaseUrl: () => string;
  close: () => Promise<void>;
}

export interface RunnerCtx {
  runDir: string;
  childrenFile: string;
  fakeMode: boolean;
  fakeStepDelayMs?: number;
  imageService: BotImageService;
  locationService: LocationService;
  dispatch: (event: EngineEvent) => void;
  logger?: ServerLogger;
  buildCustomLaunchSpec?: CustomBotLaunchBuilder;
  estimateCost?: (model: string, usage: BotTokenUsage) => Promise<BotCostEstimate>;
  api: BotToolApiServer;
  activeHandles: Map<string, ActiveBotHandle>;
  activeVisionChecks: Map<AbortController, Promise<unknown>>;
}

export interface RoundBotParams {
  matchId: string;
  gen: number;
  roundNumber: number;
  target: RoundTarget;
  slot: BotSlotConfig;
  moveEnabled: boolean;
  replyLanguage?: ReplyLanguage;
}
