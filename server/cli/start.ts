import { limitRunner } from '../rooms/limit-runner.ts';
import { createRoomQuota } from '../rooms/runtime-quota.ts';
import { syncQuotaToShell } from '../net/ws-actions.ts';
import { createStreetViewTiles } from '../images/street-view-tiles.ts';
import type { LevelPanorama } from '../../shared/nmpz-tiles.ts';
import { cleanupRoomChildren } from '../rooms/runtime.ts';
import { createNetTransport, type PipelineBuildOpts } from './start-transport.ts';
import { randomBytes } from 'node:crypto';
import type { BotCostEstimate, BotTokenUsage } from '../../shared/bot-results.ts';
import { createPricingService } from '../bots/pricing.ts';
import { cacheVersionProbes, type CommandProbe } from '../bots/adapters/shared.ts';
import * as catalog from '../bots/api-catalog/index.ts';
import { detectAllHarnesses } from '../bots/adapters/index.ts';
import { FAKE_HARNESS_CATALOG } from '../dev/fake.ts';
import { createBotRunner, type BotRunner, type CustomBotLaunchBuilder } from '../bots/runner.ts';
import { createInitialRoomState } from '../engine/types.ts';
import { type RoomShell } from '../engine/shell.ts';
import { GeoError } from '../errors.ts';
import { createThumbStore } from '../http/thumbs.ts';
import { createBotImageService } from '../images/bot-image-service.ts';
import { createFakeLocationService, createLocationService } from '../location.ts';
import { createServerLogger, type ServerLogger } from '../log.ts';
import { createWsRoomCoordinator } from '../net/ws.ts';
import { resolveAppPaths, type AppPaths } from '../paths.ts';
import { storagePaths } from '../storage/locks.ts';
import { openStorage } from '../storage/online.ts';
import { cleanupOrphanedChildren } from '../proc/registry.ts';
import {
  createConfiguredQuotaManager,
  createStandaloneImageQuota,
  formatQuotaUsageLine,
} from './quota.ts';
import { waitPublicUrlReady } from '../tunnel/public-url.ts';
import { type TunnelManager } from '../tunnel/cloudflared.ts';
import { exitWithGeoError } from './report-error.ts';
import {
  assertPortAvailable,
  parseStartArgs,
  resolveGoogleEnvKeys,
  type StartCliOptions,
} from './preflight.ts';
import {
  buildConfiguredShell,
  buildCrashHandler,
  buildInitialSettings,
  buildQuotaSummaryForState,
  collectHarnessVersionWarnings,
  computeInitialTunnelView,
  openUrlInBrowser,
  registerCrashHandlers,
  registerSignalHandlers,
  runShutdownSequence,
  runViteBuild,
  startTunnelPhase,
} from './start-runtime.ts';
import { logClientBuild, printStartupBanner } from './start-banner.ts';

export interface StartGeoServerDeps {
  /** Test seam: shorter round intro and countdown (default: shared constants). */
  timing?: { roundIntroMs: number; countdownMs: number };
  syntheticPanorama?: LevelPanorama;
  rehearsal?: boolean;
  skipClientBuild?: boolean;
  pagesAssetBase?: string;
  fakeStepDelayMs?: number;
  probe?: CommandProbe;
  whichCloudflared?: () => string | null;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  openBrowserFn?: (url: string) => void;
  buildClientFn?: () => Promise<number>;
  buildCustomLaunchSpec?: CustomBotLaunchBuilder;
  estimateBotCost?: (model: string, usage: BotTokenUsage) => Promise<BotCostEstimate>;
  installProcessHandlers?: boolean;
  onUnexpectedCrash?: (crashFile: string, err: unknown) => void;
}

export interface RunningGeoServer {
  port: number;
  baseUrl: string;
  hostToken: string;
  guestToken: string;
  hostUrl: string;
  inviteUrl: string | null;
  shell: RoomShell;
  stop: () => Promise<void>;
  simulateCrash: (err: unknown) => Promise<{ exitCode: 70; crashFile: string }>;
}

function resolveEstimateBotCost(deps: StartGeoServerDeps, paths: AppPaths) {
  return deps.estimateBotCost ?? createPricingService({ dataDir: paths.dataDir }).estimateCost;
}

function initialQuotaWarning(quotaManager: ReturnType<typeof createConfiguredQuotaManager>) {
  return quotaManager.needsResetConfirm()
    ? 'Расход за месяц неизвестен: файл квоты повреждён. Сверьте расход в Cloud Console'
    : undefined;
}

function createCameraServices(
  { cli, deps, serverKey }: PipelineBuildOpts,
  quotaManager: ReturnType<typeof createConfiguredQuotaManager>,
  thumbStore: ReturnType<typeof createThumbStore>,
) {
  const locationService = cli.fake
    ? createFakeLocationService()
    : createLocationService({ serverKey: serverKey ?? '' });
  const imageService = createBotImageService({
    serverKey: serverKey ?? '',
    fakeMode: cli.fake,
    quotaManager,
    thumbStore,
    fetchImpl: deps.fetchImpl,
  });
  return {
    locationService,
    imageService,
    tileService: cli.fake
      ? undefined
      : createStreetViewTiles({ serverKey, quotaManager, fetchImpl: deps.fetchImpl }),
  };
}

function startupSettings({ cli, deps, paths }: PipelineBuildOpts) {
  const probe = cacheVersionProbes(deps.probe);
  const availableHarnesses = collectHarnessVersionWarnings(
    cli.fake ? FAKE_HARNESS_CATALOG : detectAllHarnesses(probe),
    paths.harnessVerifiedFile,
    cli.fake,
    probe,
  );
  if (!cli.fake) catalog.attachApiCatalog(availableHarnesses);
  const { settings, settingsOutcomeStatus, settingsNotice } = buildInitialSettings({
    settingsFile: paths.settingsFile,
    cli,
    availableHarnesses,
    fakeMode: cli.fake,
  });
  return { settings, settingsOutcomeStatus, settingsNotice, availableHarnesses };
}

function createPipelineQuota(
  { cli, paths }: PipelineBuildOpts,
  settings: ReturnType<typeof startupSettings>['settings'],
  onChange: () => void,
) {
  const base = createConfiguredQuotaManager(paths, settings);
  const quota = cli.rooms ? undefined : createRoomQuota(base, onChange, 'standalone');
  return { quota, quotaManager: quota?.manager ?? base };
}

function createServerPipeline(opts: PipelineBuildOpts) {
  const { cli, deps, paths, guestToken, logger } = opts;
  const { settings, settingsOutcomeStatus, settingsNotice, availableHarnesses } =
    startupSettings(opts);
  const { quota, quotaManager } = createPipelineQuota(opts, settings, () => {
    syncQuotaToShell(shell, quotaManager);
  });
  const thumbStore = createThumbStore();
  const imageQuota = createStandaloneImageQuota(quotaManager);
  const { locationService, imageService, tileService } = createCameraServices(
    opts,
    imageQuota.manager,
    thumbStore,
  );
  const initialState = createInitialRoomState({
    matchId: randomBytes(6).toString('hex'),
    fakeMode: cli.fake,
    settings,
    settingsNotice,
    quotaWarning: initialQuotaWarning(quotaManager),
    quotaSummary: buildQuotaSummaryForState(quotaManager),
    tunnel: computeInitialTunnelView(cli, guestToken, cli.port),
    availableHarnesses,
    timing: deps.timing,
  });
  let wsCoordRef: ReturnType<typeof createWsRoomCoordinator> | null = null;
  let botRunnerRef: BotRunner | null = null;
  const shell = buildConfiguredShell({
    tileService,
    syntheticPanorama: cli.fake ? deps.syntheticPanorama : undefined,
    initialState,
    paths,
    settingsOutcomeStatus,
    quotaManager,
    locationService,
    imageService,
    thumbStore,
    logger,
    getBotRunner: () => botRunnerRef,
    onStateChanged: (state) => {
      quota?.observe(state);
      imageQuota.observe(state);
      wsCoordRef?.broadcastState();
    },
    collectRoundPins: (gen) => wsCoordRef?.collectRoundPins(gen),
  });
  botRunnerRef = createBotRunner({
    runDir: paths.runDir,
    childrenFile: paths.childrenFile,
    fakeMode: cli.fake,
    fakeStepDelayMs: deps.fakeStepDelayMs,
    imageService,
    locationService,
    dispatch: (ev) => shell.dispatch(ev),
    logger,
    buildCustomLaunchSpec: deps.buildCustomLaunchSpec,
    estimateCost: resolveEstimateBotCost(deps, paths),
  });
  if (quota) limitRunner(botRunnerRef, quota);
  const { wsCoordinator, httpServer, profiles, pagesAssets, rooms } = createNetTransport({
    availableHarnesses,
    cli,
    shell,
    thumbStore,
    renderReplayFrame: imageService.renderReplayFrame,
    botRunner: botRunnerRef,
    quotaManager,
    optsInput: opts,
  });
  wsCoordRef = wsCoordinator;
  const net = { httpServer, profiles, pagesAssets, rooms };
  return { availableHarnesses, quotaManager, shell, botRunner: botRunnerRef, ...net };
}

async function runStartupAwaiters(opts: {
  cli: StartCliOptions;
  deps: StartGeoServerDeps;
  pipeline: ReturnType<typeof createServerPipeline>;
  paths: AppPaths;
  whichCf: () => string | null;
  hostToken: string;
  guestToken: string;
  hostUrl: string;
  logger: ServerLogger;
  tStart: number;
  isStopped: () => boolean;
  setTunnelMgr: (m: TunnelManager | null) => void;
}): Promise<void> {
  const boundPort = opts.pipeline.httpServer.port;
  const buildPromise = opts.deps.skipClientBuild
    ? Promise.resolve(0)
    : opts.deps.buildClientFn
      ? opts.deps.buildClientFn()
      : runViteBuild(opts.paths.childrenFile);
  if (opts.cli.rooms) {
    await buildPromise;
    const announce = () => {
      if (opts.isStopped()) return;
      console.log(`Комнаты: ${new URL(opts.hostUrl).origin}`);
      console.log(`Вход владельца (личная ссылка): ${opts.hostUrl}`);
      if (!opts.cli.noOpen) (opts.deps.openBrowserFn ?? openUrlInBrowser)(opts.hostUrl);
    };
    if (!opts.cli.publicUrl) {
      announce();
      return;
    }
    const status = await waitPublicUrlReady({
      publicUrl: opts.cli.publicUrl,
      guestToken: null,
      isStopped: opts.isStopped,
      fetchImpl: opts.deps.fetchImpl,
      onStatus: (tunnel) => opts.pipeline.shell.dispatch({ type: 'tunnel_updated', tunnel }),
      onRecovered: announce,
    });
    if (status.status === 'ready') announce();
    else if (!opts.isStopped()) console.warn(status.errorReason);
    return;
  }
  const tunnelPhase = startTunnelPhase({
    hostUrl: opts.hostUrl,
    cli: opts.cli,
    boundPort,
    guestToken: opts.guestToken,
    childrenFile: opts.paths.childrenFile,
    whichCf: opts.whichCf,
    fetchImpl: opts.deps.fetchImpl,
    isStopped: opts.isStopped,
    logger: opts.logger,
    shell: opts.pipeline.shell,
  });
  opts.setTunnelMgr(tunnelPhase.tunnelMgr);
  const [clientBuild] = await Promise.all([
    buildPromise.then(() => opts.pipeline.pagesAssets?.build() ?? null),
    tunnelPhase.readyPromise,
  ]);
  logClientBuild(opts.logger, clientBuild);
  const quotaSummary = buildQuotaSummaryForState(opts.pipeline.quotaManager);
  printStartupBanner({
    hostUrl: opts.hostUrl,
    tunnel: opts.pipeline.shell.getState().tunnel,
    elapsedMs: Date.now() - opts.tStart,
    quotaLine: formatQuotaUsageLine(quotaSummary),
    harnesses: opts.pipeline.availableHarnesses,
    fakeMode: opts.cli.fake,
    clientBuild,
  });
  if (!opts.cli.noOpen) {
    if (opts.deps.openBrowserFn) opts.deps.openBrowserFn(opts.hostUrl);
    else openUrlInBrowser(opts.hostUrl);
  }
}

function finalizeServerHandle(opts: {
  pipeline: ReturnType<typeof createServerPipeline>;
  hostToken: string;
  guestToken: string;
  hostUrl: string;
  logger: ServerLogger;
  dataLock: ReturnType<typeof openStorage>;
  tunnelRef: { mgr: TunnelManager | null };
  stop: () => Promise<void>;
  deps: StartGeoServerDeps;
}): RunningGeoServer {
  const stop = opts.stop;
  const simulateCrash = buildCrashHandler({
    stop,
    logger: opts.logger,
    hostToken: opts.hostToken,
    guestToken: opts.guestToken,
    onUnexpectedCrash: opts.deps.onUnexpectedCrash,
  });
  registerCrashHandlers({ install: Boolean(opts.deps.installProcessHandlers), simulateCrash });
  return {
    port: opts.pipeline.httpServer.port,
    baseUrl: opts.pipeline.httpServer.baseUrl,
    hostToken: opts.hostToken,
    guestToken: opts.guestToken,
    hostUrl: opts.hostUrl,
    get inviteUrl() {
      return opts.pipeline.shell.getState().tunnel.inviteUrl;
    },
    shell: opts.pipeline.shell,
    stop,
    simulateCrash,
  };
}

async function initializeAndLaunchServer(opts: {
  cli: StartCliOptions;
  deps: StartGeoServerDeps;
  paths: ReturnType<typeof resolveAppPaths>;
  browserKey: string | null;
  serverKey: string | null;
  whichCf: () => string | null;
  tStart: number;
  dataLock: ReturnType<typeof openStorage>;
  tunnelRef: { mgr: TunnelManager | null };
  setPipeline: (p: ReturnType<typeof createServerPipeline>) => void;
  stop: () => Promise<void>;
  isStopped: () => boolean;
}): Promise<RunningGeoServer> {
  await cleanupOrphanedChildren(opts.paths.childrenFile);
  if (opts.cli.rooms) await cleanupRoomChildren(opts.paths);
  const hostToken = randomBytes(16).toString('hex');
  const guestToken = randomBytes(16).toString('hex');
  const logger = createServerLogger(opts.paths.logsDir);
  logger.registerSecrets([opts.browserKey ?? '', opts.serverKey ?? ''], [hostToken, guestToken]);
  logger.log('server_start', {
    fake: opts.cli.fake,
    port: opts.cli.port,
    noTunnel: opts.cli.noTunnel,
    publicUrl: opts.cli.publicUrl,
  });

  const pipeline = createServerPipeline({
    cli: opts.cli,
    deps: opts.deps,
    paths: opts.paths,
    browserKey: opts.browserKey,
    serverKey: opts.serverKey,
    whichCf: opts.whichCf,
    hostToken,
    guestToken,
    logger,
  });
  opts.setPipeline(pipeline);
  const local = `http://localhost:${pipeline.httpServer.port}`;
  const hostUrl = opts.cli.rooms
    ? `${opts.cli.publicUrl ?? local}/${pipeline.profiles.accountRecords().some((a) => a.isOwner) ? '' : `#bootstrap=${hostToken}`}`
    : `${local}/#t=${hostToken}`;
  await runStartupAwaiters({
    cli: opts.cli,
    deps: opts.deps,
    pipeline,
    paths: opts.paths,
    whichCf: opts.whichCf,
    hostToken,
    guestToken,
    hostUrl,
    logger,
    tStart: opts.tStart,
    isStopped: opts.isStopped,
    setTunnelMgr: (m) => {
      opts.tunnelRef.mgr = m;
    },
  });
  return finalizeServerHandle({
    pipeline,
    hostToken,
    guestToken,
    hostUrl,
    logger,
    dataLock: opts.dataLock,
    tunnelRef: opts.tunnelRef,
    stop: opts.stop,
    deps: opts.deps,
  });
}

export async function startGeoServer(
  cli: StartCliOptions,
  deps: StartGeoServerDeps = {},
): Promise<RunningGeoServer> {
  if (cli.rooms && !cli.noTunnel && !cli.publicUrl)
    throw new GeoError({
      code: 'GEO_INVALID_ARGS',
      causeDetail:
        'Для аккаунтов укажите постоянный адрес --public-url или локальный режим --no-tunnel.',
    });
  const tStart = Date.now();
  const apiEnv = catalog.takeApiEnv(process.env);
  const { browserKey, serverKey } = resolveGoogleEnvKeys(cli.fake, process.env);
  const whichCf = deps.whichCloudflared ?? (() => Bun.which('cloudflared'));
  if (!cli.fake && !cli.noTunnel && !cli.publicUrl && !whichCf()) {
    throw new GeoError({
      code: 'GEO_CLOUDFLARED_MISSING',
      causeDetail: 'cloudflared не найден в PATH',
    });
  }

  const paths = storagePaths(resolveAppPaths(process.env), cli.backupRoot);
  const dataLock = openStorage(paths, cli, deps.rehearsal);
  let pipeline: ReturnType<typeof createServerPipeline> | null = null;
  const tunnelRef: { mgr: TunnelManager | null } = { mgr: null };
  let stopped = false;
  const isStopped = () => stopped;
  let stopPromise: Promise<void> | null = null;
  const shutdown = (): Promise<void> => {
    if (!stopped && !cli.fake) catalog.resetApiCatalog();
    stopped = true;
    stopPromise ??= runShutdownSequence({
      pipeline,
      tunnel: tunnelRef.mgr,
      releaseLock: () => {
        dataLock.release();
      },
    });
    return stopPromise;
  };
  registerSignalHandlers({ install: Boolean(deps.installProcessHandlers), stop: shutdown });

  try {
    await assertPortAvailable(cli.port);
    if (!cli.fake && !isStopped())
      await catalog.refreshApiCatalog({ env: apiEnv, fetchImpl: deps.fetchImpl });
    if (isStopped()) throw new Error('Запуск сервера отменён.');
    return await initializeAndLaunchServer({
      cli,
      deps,
      paths,
      browserKey,
      serverKey,
      whichCf,
      tStart,
      dataLock,
      tunnelRef,
      setPipeline: (p) => {
        pipeline = p;
      },
      stop: shutdown,
      isStopped,
    });
  } catch (err) {
    await shutdown();
    throw err;
  }
}

async function main(): Promise<void> {
  let cli: StartCliOptions;
  try {
    cli = parseStartArgs(Bun.argv.slice(2), process.env);
  } catch (err) {
    exitWithGeoError('start', err);
  }
  try {
    await startGeoServer(cli, { installProcessHandlers: true });
  } catch (err) {
    if (err instanceof GeoError) exitWithGeoError('start', err);
    const paths = resolveAppPaths(process.env);
    const crashFile = createServerLogger(paths.logsDir).writeCrash(err);
    console.error(
      `start: непредвиденный сбой (${crashFile})\n  исправить: запустите \`bun run start\` снова`,
    );
    process.exit(70);
  }
}

if (import.meta.main) await main();
