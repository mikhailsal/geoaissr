import { limitRunner } from './limit-runner.ts';
import { createStreetViewTiles } from '../images/street-view-tiles.ts';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import type { HarnessCatalogEntry } from '../../shared/protocol.ts';
import type { StoredProfile } from '../../shared/storage-schemas.ts';
import { createPricingService } from '../bots/pricing.ts';
import { createBotRunner, type BotRunner } from '../bots/runner.ts';
import type { StartCliOptions } from '../cli/preflight.ts';
import type { StartGeoServerDeps } from '../cli/start.ts';
import {
  buildConfiguredShell,
  buildInitialSettings,
  buildQuotaSummaryForState,
} from '../cli/start-runtime.ts';
import { recoverMatchReplay } from '../cli/wins-history.ts';
import type { RoomShell } from '../engine/shell.ts';
import { createInitialRoomState } from '../engine/types.ts';
import { createThumbStore } from '../http/thumbs.ts';
import { createBotImageService } from '../images/bot-image-service.ts';
import { createFakeLocationService, createLocationService, type FetchLike } from '../location.ts';
import type { ServerLogger } from '../log.ts';
import type { RateLimiter } from '../net/rate-limit.ts';
import { createStatisticsHandler } from '../net/statistics.ts';
import { createWsRoomCoordinator, type WsRoomCoordinator } from '../net/ws.ts';
import { syncQuotaToShell } from '../net/ws-actions.ts';
import { joinUnder, type AppPaths } from '../paths.ts';
import { cleanupOrphanedChildren } from '../proc/registry.ts';
import type { ProfileStore } from '../storage/profiles.ts';
import type { QuotaManager } from '../storage/quota.ts';
import { openRoomBots } from './runtime-bots.ts';
import { roomArchive } from './runtime-archive.ts';
import { createRoomQuota } from './runtime-quota.ts';
import { createRoomTools } from './runtime-tools.ts';

export interface RoomRuntimeOptions {
  id: string;
  ownerId: string;
  name: string;
  cli: StartCliOptions;
  paths: AppPaths;
  profiles: ProfileStore;
  quotaManager: QuotaManager;
  rateLimiter: RateLimiter;
  logger: ServerLogger;
  browserKey: string | null;
  serverKey: string | null;
  availableHarnesses: HarnessCatalogEntry[];
  deps: StartGeoServerDeps;
}

function roomPaths(paths: AppPaths, id: string): AppPaths {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid room ID');
  const runDir = joinUnder(paths.runDir, 'rooms', id);
  return {
    ...paths,
    runDir,
    childrenFile: joinUnder(runDir, 'children.json'),
    settingsFile: joinUnder(runDir, 'settings.json'),
  };
}

// Called once by the installation, under its existing lock, before accepting new rooms.
export async function cleanupRoomChildren(paths: AppPaths) {
  const root = joinUnder(paths.runDir, 'rooms');
  if (!existsSync(root)) return;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[a-zA-Z0-9_-]{1,128}$/.test(entry.name)) continue;
    const dir = roomPaths(paths, entry.name);
    if (existsSync(dir.childrenFile)) await cleanupOrphanedChildren(dir.childrenFile);
    await rm(dir.runDir, { recursive: true, force: true });
  }
}

function createRoomServices(opts: RoomRuntimeOptions, manager: QuotaManager, signal: AbortSignal) {
  const fetchImpl: FetchLike = (url, init) =>
    (opts.deps.fetchImpl ?? fetch)(url, {
      ...init,
      signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
    });
  const thumbStore = createThumbStore();
  const locationService = opts.cli.fake
    ? createFakeLocationService()
    : createLocationService({ serverKey: opts.serverKey ?? '', fetchImpl });
  const imageService = createBotImageService({
    serverKey: opts.serverKey,
    fakeMode: opts.cli.fake,
    quotaManager: manager,
    thumbStore,
    fetchImpl,
  });
  const tileService = opts.cli.fake
    ? undefined
    : createStreetViewTiles({ serverKey: opts.serverKey, fetchImpl, quotaManager: manager });
  return { thumbStore, imageService, locationService, tileService };
}

function roomSettings(opts: RoomRuntimeOptions) {
  // A room host can run CLI opponents, but only the installation owner can use its API key.
  const isOwner = opts.profiles
    .accountRecords()
    .some((a) => a.profileId === opts.ownerId && a.isOwner);
  const availableHarnesses = isOwner
    ? opts.availableHarnesses
    : opts.availableHarnesses.filter((entry) => entry.id !== 'api');
  const initial = buildInitialSettings({
    settingsFile: opts.paths.settingsFile,
    cli: opts.cli,
    availableHarnesses,
    fakeMode: opts.cli.fake,
    openBots: (seed) => openRoomBots(opts.paths, opts.ownerId, isOwner, seed, availableHarnesses),
  });
  return { ...initial, availableHarnesses };
}

function createState(
  opts: RoomRuntimeOptions,
  initial: ReturnType<typeof roomSettings>,
  manager: QuotaManager,
) {
  const { settings, settingsNotice, availableHarnesses, commitBots } = initial;
  const initialState = createInitialRoomState({
    matchId: randomBytes(6).toString('hex'),
    fakeMode: opts.cli.fake,
    settings,
    settingsNotice,
    quotaSummary: buildQuotaSummaryForState(manager),
    tunnel: { mode: 'local', status: 'local', inviteUrl: null, changedSinceStart: false },
    availableHarnesses,
    timing: opts.deps.timing,
  });
  return { initialState, settingsOutcomeStatus: 'missing' as const, commitBots };
}

function statisticsApi(
  opts: RoomRuntimeOptions,
  shell: RoomShell,
  archive: ReturnType<typeof roomArchive>,
  quota: QuotaManager,
  images: ReturnType<typeof createBotImageService>,
) {
  const replay = recoverMatchReplay(opts.paths, shell, opts.logger);
  const identities = new WeakMap<Request, StoredProfile>();
  const statistics = createStatisticsHandler(
    { ...shell, flushMatchWrites: () => archive.flush() },
    opts.profiles,
    opts.rateLimiter,
    replay.answers,
    (frame) => {
      const state = shell.getState();
      if (frame.fakeSceneIndex === undefined && state.phase !== 'LOBBY') return 'lobby-only';
      return images.renderReplayFrame(
        frame,
        buildQuotaSummaryForState(quota, state).staticWorstCase,
      );
    },
    replay.journals,
    (req) => identities.get(req),
  );
  return {
    statistics,
    statisticsFor(
      profile: StoredProfile,
      req: Request,
      url: URL,
      socketIp?: string,
      sessionValid?: () => boolean,
    ) {
      identities.set(req, profile);
      try {
        return statistics(req, url, socketIp, sessionValid);
      } finally {
        identities.delete(req);
      }
    },
  };
}

function makeRunner(
  opts: RoomRuntimeOptions,
  paths: AppPaths,
  shell: RoomShell,
  services: ReturnType<typeof createRoomServices>,
  tools: ReturnType<typeof createRoomTools>,
  quota: ReturnType<typeof createRoomQuota>,
) {
  const runner = createBotRunner({
    api: tools.api,
    runDir: paths.runDir,
    childrenFile: paths.childrenFile,
    fakeMode: opts.cli.fake,
    fakeStepDelayMs: opts.deps.fakeStepDelayMs,
    ...services,
    dispatch: (ev) => shell.dispatch(ev),
    logger: opts.logger,
    buildCustomLaunchSpec: opts.deps.buildCustomLaunchSpec,
    estimateCost:
      opts.deps.estimateBotCost ?? createPricingService({ dataDir: paths.dataDir }).estimateCost,
  });
  return limitRunner(runner, quota);
}

function coordinator(
  opts: RoomRuntimeOptions,
  shell: RoomShell,
  manager: QuotaManager,
  runner: BotRunner,
  accountMembers: ReadonlyMap<string, number>,
) {
  return createWsRoomCoordinator({
    accountMembers,
    logger: opts.logger,
    shell,
    profiles: opts.profiles,
    hostToken: randomBytes(32).toString('hex'),
    guestToken: randomBytes(32).toString('hex'),
    accountRoomOwnerId: opts.ownerId,
    browserMapsKey: opts.browserKey,
    fakeMode: opts.cli.fake,
    quotaManager: manager,
    rateLimiter: opts.rateLimiter,
    botRunner: runner,
  });
}

export function createRoomRuntime(opts: RoomRuntimeOptions) {
  const paths = roomPaths(opts.paths, opts.id);
  const initial = roomSettings(opts);
  const archive = roomArchive(paths.matchesFile);
  let ws: WsRoomCoordinator | null = null,
    runner: BotRunner | null = null;
  const ac = new AbortController();
  const installed: { shell?: RoomShell } = {};
  const quota = createRoomQuota(opts.quotaManager, () => {
    if (installed.shell && !ac.signal.aborted) syncQuotaToShell(installed.shell, quota.manager);
  });
  const services = createRoomServices(opts, quota.manager, ac.signal);
  const shell = buildConfiguredShell({
    ...createState(opts, initial, quota.manager),
    paths,
    ...services,
    quotaManager: quota.manager,
    logger: opts.logger,
    getBotRunner: () => runner,
    appendRecord: (record) => archive.append(record),
    onStateChanged: (state) => {
      quota.observe(state);
      ws?.broadcastState();
    },
    collectRoundPins: (gen) => ws?.collectRoundPins(gen),
  });
  installed.shell = shell;
  archive.attach(shell);
  const tools = createRoomTools(opts.id, opts.cli.port);
  runner = makeRunner(opts, paths, shell, services, tools, quota);
  const members = new Map([[opts.ownerId, Infinity]]);
  ws = coordinator(opts, shell, quota.manager, runner, members);
  let closing: Promise<void> | undefined;
  async function close() {
    ac.abort();
    ws?.closeAll();
    shell.dispose();
    try {
      await Promise.all([runner?.close(), shell.flushMatchWrites()]);
    } finally {
      archive.detach();
      quota.dispose();
      services.tileService?.clear();
      services.imageService.clearRound();
      services.thumbStore.clear();
    }
    await rm(paths.runDir, { recursive: true, force: true });
  }
  return {
    shell,
    wsCoordinator: ws,
    members,
    thumbStore: services.thumbStore,
    botTools: tools.botTools,
    ...statisticsApi(opts, shell, archive, quota.manager, services.imageService),
    dispose: () => (closing ??= close()),
  };
}
