import { isDynamicGoal } from '../../shared/match-goals.ts';
import { quotaOptions } from '../rooms/runtime-quota.ts';
import type { createStreetViewTiles } from '../images/street-view-tiles.ts';
import type { LevelPanorama } from '../../shared/nmpz-tiles.ts';
import path from 'node:path';
import { sanitizeTerminalName } from '../../shared/display-name.ts';
import { harnessProblem } from '../../shared/play-style.ts';
import type { HarnessCatalogEntry, TunnelStatusView } from '../../shared/protocol.ts';
import {
  lastRoundGrowthStart,
  type BotSlotConfig,
  type SettingsFile,
} from '../../shared/storage-schemas.ts';
import { migrateSavedBotSlot, type CommandProbe } from '../bots/adapters/shared.ts';
import type { BotRunner } from '../bots/runner.ts';
import { resolveInstalledCliVersions } from '../bots/process.ts';
import { createRoomShell, type RoomShell, type ShellDeps } from '../engine/shell.ts';
import type { RoomState } from '../engine/types.ts';
import { GeoError } from '../errors.ts';
import type { ThumbStore } from '../http/thumbs.ts';
import type { createBotImageService } from '../images/bot-image-service.ts';
import type { LocationService } from '../location.ts';
import type { ServerLogger } from '../log.ts';
import type { AppPaths } from '../paths.ts';
import type { ManagedProcess } from '../proc/spawn.ts';
import { spawnManaged } from '../proc/spawn.ts';
import { loadHarnessVerified } from '../storage/harness-verified.ts';
import { appendMatchRecord } from '../storage/matches.ts';
import { loadWinsHistory } from './wins-history.ts';
import { createSettingsWriter, writeResetSettings } from './settings-writer.ts';
import type { LoadOutcome } from '../storage/migrate.ts';
import { buildQuotaSummaryForRoom, type QuotaManager } from '../storage/quota.ts';
import { loadSettings } from '../storage/settings.ts';
export { persistSettingsSafe } from './settings-writer.ts';
import { createCloudflaredManager, type TunnelManager } from '../tunnel/cloudflared.ts';
import { type StartCliOptions } from './preflight.ts';
import { createPrepareRound } from './prepare-round.ts';
import { formatCliError } from './report-error.ts';
import { waitPublicUrlReady } from '../tunnel/public-url.ts';
import { printTunnelUpdate } from './start-banner.ts';

export function buildInitialSettings(opts: {
  settingsFile: string;
  fallbackSettingsFile?: string;
  cli: StartCliOptions;
  availableHarnesses: readonly HarnessCatalogEntry[];
  fakeMode: boolean;
}): {
  settings: SettingsFile;
  settingsOutcomeStatus: LoadOutcome<SettingsFile>['status'];
  settingsNotice?: string;
} {
  const target = loadSettings(opts.settingsFile);
  const outcome =
    target.status === 'missing' && opts.fallbackSettingsFile
      ? loadSettings(opts.fallbackSettingsFile)
      : target;
  let settings = structuredClone(outcome.value);
  let settingsNotice: string | undefined;

  if (outcome.status === 'unreadable') {
    settingsNotice = 'Файл settings.json повреждён (.bad). Загружены настройки по умолчанию.';
  } else if (outcome.status === 'newer_version') {
    settingsNotice =
      'Файл settings.json от более новой версии geoaissr. Используются настройки по умолчанию без перезаписи.';
  }

  // A hand-edited file may leave the growth start past the last round.
  if (!isDynamicGoal(settings)) {
    settings.roundGrowthStartRound = Math.min(
      settings.roundGrowthStartRound,
      lastRoundGrowthStart(settings.rounds),
    );
  }

  const prevBots = settings.bots;
  const sanitizedBots: BotSlotConfig[] = prevBots.map((stored) => {
    const slot = migrateSavedBotSlot(stored);
    const problem = harnessProblem(slot, opts.availableHarnesses);
    if (!opts.fakeMode && problem) {
      return { ...slot, enabled: false, disabledReason: problem };
    }
    return slot;
  });
  const disabledAny = sanitizedBots.some((b, idx) => !b.enabled && Boolean(prevBots[idx]?.enabled));
  if (disabledAny && !settingsNotice) {
    settingsNotice = 'Часть сохранённых слотов ИИ отключена: выбранный харнесс недоступен.';
  }
  if (sanitizedBots.some((b) => b.enabled) && settings.roundDurationSec < 60) {
    settings.roundDurationSec = 60;
  }
  settings = { ...settings, bots: sanitizedBots };
  return { settings, settingsOutcomeStatus: target.status, settingsNotice };
}

export function formatRoundEndForTerminal(info: {
  roundNumber: number;
  totalRounds?: number;
  target: { countryNameRu: string };
  answeredNames: string[];
  abortedBots: Array<{ name: string; reason: string }>;
}): string {
  const answeredNames = info.answeredNames.map(sanitizeTerminalName);
  const answered = answeredNames.length > 0 ? answeredNames.join(', ') : 'никто';
  const aborted = info.abortedBots.map(
    ({ name, reason }) => `${sanitizeTerminalName(name)} (${reason})`,
  );
  const abortStr = aborted.length > 0 ? ` | оборваны: ${aborted.join(', ')}` : '';
  const total = info.totalRounds === undefined ? '' : `/${info.totalRounds}`;
  return `Раунд ${info.roundNumber}${total} (${info.target.countryNameRu}): ответили ${answered}${abortStr}`;
}

export function collectHarnessVersionWarnings(
  harnesses: readonly HarnessCatalogEntry[],
  verifiedFile: string,
  fakeMode: boolean,
  probe?: CommandProbe,
  timeoutMs?: number,
): HarnessCatalogEntry[] {
  if (fakeMode) return [...harnesses];
  const verified = loadHarnessVerified(verifiedFile).harnesses;
  const installed = resolveInstalledCliVersions(harnesses, probe, timeoutMs);
  return harnesses.map((h) => {
    const curVer = installed[h.id];
    const prevVer = verified[h.id]?.cliVersion;
    if (curVer && prevVer && curVer !== prevVer) {
      const warn = `${h.id}: версия CLI (${curVer}) отличается от проверенной (${prevVer}); запустите \`bun run test:harness\``;
      console.warn(warn);
      return { ...h, versionWarning: warn };
    }
    return h;
  });
}

export async function runViteBuild(childrenFile: string): Promise<number> {
  const t0 = Date.now();
  console.log('Собираю клиент...');
  const bunExe = process.execPath || 'bun';
  const proc: ManagedProcess = spawnManaged({
    cmd: [bunExe, 'x', 'vite', 'build'],
    cwd: path.resolve(import.meta.dir, '../..'),
    kind: 'vite-build',
    childrenFile,
  });
  const res = await proc.exited;
  if (res.code !== 0) {
    throw new GeoError({
      code: 'GEO_CRASH',
      what: `Сборка клиента (vite build) завершилась с кодом ${res.code ?? -1}`,
      causeDetail:
        proc.getStderr().slice(-400) || proc.getStdout().slice(-400) || 'vite build failed',
      fix: 'Исправьте ошибки сборки выше или выполните `bun run build` для диагностики',
    });
  }
  const elapsedMs = Date.now() - t0;
  console.log(`Клиент собран за ${(elapsedMs / 1000).toFixed(1)} с.`);
  return elapsedMs;
}

export function openUrlInBrowser(url: string): boolean {
  const hasGui =
    process.platform === 'darwin' || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  if (!hasGui) {
    console.log('Графическая сессия не найдена: откройте ссылку хоста вручную.');
    return false;
  }
  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
  if (!Bun.which(opener)) {
    console.log(`Команда ${opener} не найдена: откройте ссылку хоста вручную.`);
    return false;
  }
  Bun.spawn([opener, url], { stdout: 'ignore', stderr: 'ignore', stdin: 'ignore' });
  return true;
}

export function buildQuotaSummaryForState(quotaManager: QuotaManager, state?: RoomState) {
  return buildQuotaSummaryForRoom(quotaManager, state ? quotaOptions(state) : { tileViewer: true });
}

export function computeInitialTunnelView(
  opts: StartCliOptions,
  guestToken: string,
  port: number,
): TunnelStatusView {
  if (opts.noTunnel) {
    return {
      mode: 'local',
      status: 'local',
      inviteUrl: `http://localhost:${port}/#t=${guestToken}`,
      changedSinceStart: false,
    };
  }
  return {
    mode: opts.publicUrl ? 'public_url' : 'tunnel',
    status: 'checking',
    inviteUrl: null,
    changedSinceStart: false,
  };
}

interface ConfiguredShellOptions {
  syntheticPanorama?: LevelPanorama;
  tileService?: ReturnType<typeof createStreetViewTiles>;
  initialState: RoomState;
  paths: AppPaths;
  settingsOutcomeStatus: LoadOutcome<SettingsFile>['status'];
  quotaManager: QuotaManager;
  locationService: LocationService;
  imageService: ReturnType<typeof createBotImageService>;
  thumbStore: ThumbStore;
  logger: ServerLogger;
  getBotRunner: () => BotRunner | null;
  onStateChanged: (state: RoomState) => void;
  appendRecord?: ShellDeps['appendMatchRecord'];
  collectRoundPins: NonNullable<ShellDeps['collectRoundPins']>;
}

export function buildConfiguredShell(opts: ConfiguredShellOptions): RoomShell {
  let shellRef: RoomShell | null = null;
  const history = loadWinsHistory(opts.paths.matchesFile, opts.logger);
  const initialState = { ...opts.initialState, winsWarning: history.warning };
  const shell = createRoomShell(initialState, {
    matchRecords: history.records,
    onStateChange: opts.onStateChanged,
    collectRoundPins: opts.collectRoundPins,
    onAsyncError: (context, err) => {
      opts.logger.log('shell_async_error', {
        context,
        message: err instanceof Error ? err.message : String(err),
      });
    },
    saveSettings: createSettingsWriter(opts.paths.settingsFile, opts.settingsOutcomeStatus),
    saveSettingsForReset: (nextSettings) =>
      writeResetSettings(opts.paths.settingsFile, nextSettings, opts.settingsOutcomeStatus),
    confirmQuotaReset: () =>
      Promise.resolve().then(() => {
        opts.quotaManager.confirmReset();
        return buildQuotaSummaryForState(opts.quotaManager, shellRef?.getState());
      }),
    recalculateQuotaSummary: (s) => buildQuotaSummaryForState(opts.quotaManager, s),
    prepareRound: createPrepareRound({
      syntheticPanorama: opts.syntheticPanorama,
      tileService: opts.tileService,
      locationService: opts.locationService,
      prepareStartViews: (target, stillWanted) =>
        opts.imageService.prepareStartViews(target, stillWanted),
      prepareNmpzFrame: opts.imageService.prepareNmpzFrame,
      getState: () => shellRef?.getState(),
    }),
    startBotProcesses: (arg) => {
      opts.getBotRunner()?.startRoundBots(arg);
    },
    releaseBotObserve: (matchId, gen, roundNumber, blinkEndsAt) => {
      opts.getBotRunner()?.releaseObserve(matchId, gen, roundNumber, blinkEndsAt);
    },
    setBotRoundDeadline: (matchId, gen, roundNumber, atMs) => {
      opts.getBotRunner()?.setRoundDeadline(matchId, gen, roundNumber, atMs);
    },
    stopBotProcess: (matchId, gen, botId, reason) => {
      opts.getBotRunner()?.stopBot(matchId, gen, botId, reason);
    },
    stopAllBots: (reason) => {
      void opts.getBotRunner()?.stopAll(reason);
    },
    clearRoundImages: () => {
      opts.tileService?.clear();
      opts.imageService.clearRound();
    },
    clearThumbs: () => {
      opts.thumbStore.clear();
    },
    appendMatchRecord:
      opts.appendRecord ?? ((record) => appendMatchRecord(opts.paths.matchesFile, record)),
    logRoundEnd: (info) => {
      const dynamic = shellRef && isDynamicGoal(shellRef.getState().settings);
      const end = dynamic ? { ...info, totalRounds: undefined } : info;
      opts.logger.log('round_end', end);
      console.log(formatRoundEndForTerminal(end));
    },
  });
  shellRef = shell;
  return shell;
}

function logTunnel(
  logger: ServerLogger,
  event: 'tunnel_event' | 'tunnel_diagnostic',
  data: Record<string, unknown>,
): void {
  try {
    logger.log(event, data);
  } catch {
    console.warn('Не удалось записать диагностику туннеля.');
  }
}

export function startTunnelPhase(opts: {
  hostUrl: string;
  cli: StartCliOptions;
  boundPort: number;
  guestToken: string;
  childrenFile: string;
  whichCf: () => string | null;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  isStopped: () => boolean;
  logger: ServerLogger;
  shell: RoomShell;
}): { tunnelMgr: TunnelManager | null; readyPromise: Promise<TunnelStatusView> } {
  if (opts.cli.noTunnel) {
    const tv = computeInitialTunnelView(opts.cli, opts.guestToken, opts.boundPort);
    opts.shell.dispatch({ type: 'tunnel_updated', tunnel: tv });
    return { tunnelMgr: null, readyPromise: Promise.resolve(tv) };
  }
  if (opts.cli.publicUrl) {
    return {
      tunnelMgr: null,
      readyPromise: waitPublicUrlReady({
        publicUrl: opts.cli.publicUrl,
        onDiagnostic: (data) => {
          logTunnel(opts.logger, 'tunnel_diagnostic', data);
        },
        onRecovered: (tv) => {
          printTunnelUpdate(tv, opts.hostUrl);
        },
        guestToken: opts.guestToken,
        isStopped: opts.isStopped,
        fetchImpl: opts.fetchImpl,
        onStatus: (tv) => {
          logTunnel(opts.logger, 'tunnel_event', { ...tv });
          opts.shell.dispatch({ type: 'tunnel_updated', tunnel: tv });
        },
      }),
    };
  }
  let tunnelMgr: TunnelManager | null = null;
  const readyPromise = new Promise<TunnelStatusView>((resolve) => {
    let resolved = false;
    let stopPoll: ReturnType<typeof setInterval> | null = null;
    const finish = (tv: TunnelStatusView): void => {
      if (resolved) return;
      resolved = true;
      if (stopPoll !== null) clearInterval(stopPoll);
      resolve(tv);
    };
    stopPoll = setInterval(() => {
      if (opts.isStopped()) {
        finish({ mode: 'tunnel', status: 'error', inviteUrl: null, changedSinceStart: false });
      }
    }, 100);
    tunnelMgr = createCloudflaredManager({
      localPort: opts.boundPort,
      guestToken: opts.guestToken,
      childrenFile: opts.childrenFile,
      whichCloudflared: opts.whichCf,
      onDiagnostic: (data) => {
        logTunnel(opts.logger, 'tunnel_diagnostic', data);
      },
      fetchImpl: opts.fetchImpl,
      onStatus: (tv) => {
        logTunnel(opts.logger, 'tunnel_event', { ...tv });
        opts.shell.dispatch({ type: 'tunnel_updated', tunnel: tv });
        if (resolved) printTunnelUpdate(tv, opts.hostUrl);
        if (tv.status === 'ready' || tv.status === 'error') {
          finish(tv);
        }
      },
    });
    tunnelMgr.start();
  });
  return { tunnelMgr, readyPromise };
}

/**
 * Installed right after the data-dir lock is taken, so Ctrl-C during the build or tunnel warmup
 * still stops detached children (cloudflared, vite) and releases the lock.
 */
export function registerSignalHandlers(opts: {
  install: boolean;
  stop: () => Promise<void>;
}): void {
  if (!opts.install) return;
  const onSig = (): void => {
    void opts.stop().finally(() => {
      process.exit(0);
    });
  };
  process.once('SIGINT', onSig);
  process.once('SIGTERM', onSig);
}

export function registerCrashHandlers(opts: {
  install: boolean;
  simulateCrash: (err: unknown) => Promise<{ exitCode: 70; crashFile: string }>;
}): void {
  if (!opts.install) return;
  let crashing = false;
  const onCrash = (err: unknown): void => {
    if (crashing) return;
    crashing = true;
    void opts.simulateCrash(err).finally(() => {
      process.exit(70);
    });
  };
  process.once('uncaughtException', onCrash);
  process.once('unhandledRejection', onCrash);
}

async function ignoreFailure(fn: () => unknown): Promise<void> {
  try {
    await fn();
  } catch {
    // Shutdown is best-effort per step; later steps (and the lock release) must still run.
  }
}

/**
 * Stop accepting commands before draining writes and stopping bots and the tunnel.
 * Release the data-dir lock last, even when a step throws. Other managed children (vite)
 * are SIGKILLed by the process exit hook in proc/spawn.ts.
 */
export async function runShutdownSequence(opts: {
  pipeline: {
    httpServer: { stop: () => void };
    shell: RoomShell;
    botRunner: BotRunner;
    profiles?: { flush: () => Promise<void> };
    rooms?: { stop: () => Promise<void> };
  } | null;
  tunnel: TunnelManager | null;
  releaseLock: () => void;
}): Promise<void> {
  try {
    await ignoreFailure(() => opts.pipeline?.httpServer.stop());
    await ignoreFailure(() => opts.pipeline?.rooms?.stop());
    await ignoreFailure(() => opts.pipeline?.profiles?.flush());
    await ignoreFailure(() => opts.pipeline?.shell.dispose());
    await ignoreFailure(() => opts.pipeline?.botRunner.close());
    await ignoreFailure(() => opts.tunnel?.stop());
    await ignoreFailure(() => opts.pipeline?.shell.flushMatchWrites());
  } finally {
    opts.releaseLock();
  }
}

export function buildCrashHandler(opts: {
  stop: () => Promise<void>;
  logger: ServerLogger;
  hostToken: string;
  guestToken: string;
  onUnexpectedCrash?: (crashFile: string, err: unknown) => void;
}) {
  return async (err: unknown): Promise<{ exitCode: 70; crashFile: string }> => {
    let crashFile = '';
    try {
      crashFile = opts.logger.writeCrash(err);
    } catch {
      crashFile = '(write_failed)';
    }
    try {
      await Promise.race([opts.stop(), Bun.sleep(2000)]);
    } catch {
      // Best-effort cleanup during crash handling.
    }
    console.error(
      opts.logger.redact(
        `${formatCliError({
          command: 'start',
          code: 'GEO_CRASH',
          cause: err instanceof Error ? err.message : String(err),
          context: `crashFile=${crashFile}`,
          knownTokens: [opts.hostToken, opts.guestToken],
        })}\nФайл сбоя: ${crashFile}`,
      ),
    );
    opts.onUnexpectedCrash?.(crashFile, err);
    return { exitCode: 70, crashFile };
  };
}
