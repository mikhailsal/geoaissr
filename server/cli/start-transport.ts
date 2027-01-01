import path from 'node:path';
import { PAGES_ASSET_BASE } from '../../shared/build-assets.ts';
import type { HarnessCatalogEntry } from '../../shared/protocol.ts';
import type { StartGeoServerDeps } from './start.ts';
import type { StartCliOptions } from './preflight.ts';
import type { AppPaths } from '../paths.ts';
import type { ServerLogger } from '../log.ts';
import type { BotRunner } from '../bots/runner.ts';
import type { createBotImageService } from '../images/bot-image-service.ts';
import type { createQuotaManager } from '../storage/quota.ts';
import type { createThumbStore } from '../http/thumbs.ts';
import { GeoError } from '../errors.ts';
import { createRoomRuntime } from '../rooms/runtime.ts';
import { createProfileArchive } from '../rooms/profile-archive.ts';
import { installationSessions } from '../accounts/session-file.ts';
import { createRoomTransport } from '../rooms/transport.ts';
import { createStatisticsHandler } from '../net/statistics.ts';
import { startAppHttpServer } from '../net/http.ts';
import { createPagesAssets } from '../net/pages-assets.ts';
import { createAuthRateLimiter } from '../net/rate-limit.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { createWsRoomCoordinator } from '../net/ws.ts';
import { syncQuotaToShell } from '../net/ws-actions.ts';
import { recoverMatchReplay } from './wins-history.ts';
import { type buildConfiguredShell, buildQuotaSummaryForState } from './start-runtime.ts';
export interface PipelineBuildOpts {
  cli: StartCliOptions;
  deps: StartGeoServerDeps;
  paths: AppPaths;
  browserKey: string | null;
  serverKey: string | null;
  whichCf: () => string | null;
  hostToken: string;
  guestToken: string;
  logger: ServerLogger;
}

interface TransportOptions {
  cli: StartCliOptions;
  availableHarnesses: HarnessCatalogEntry[];
  shell: ReturnType<typeof buildConfiguredShell>;
  thumbStore: ReturnType<typeof createThumbStore>;
  renderReplayFrame: ReturnType<typeof createBotImageService>['renderReplayFrame'];
  botRunner: BotRunner;
  quotaManager: ReturnType<typeof createQuotaManager>;
  optsInput: PipelineBuildOpts;
}

function openProfiles(opts: TransportOptions) {
  const profiles = new ProfileStore(
    opts.optsInput.paths.profilesFile,
    (tokens) => {
      opts.optsInput.logger.registerSecrets([], tokens);
    },
    (message) => {
      opts.optsInput.logger.log('profiles_unavailable', { message });
    },
  );
  if (!opts.cli.rooms && profiles.hasAccounts())
    throw new GeoError({
      code: 'GEO_INVALID_ARGS',
      causeDetail: 'The database already contains accounts. Start the game with --rooms.',
    });
  return profiles;
}

function roomService(
  opts: TransportOptions,
  profiles: ProfileStore,
  rateLimiter: ReturnType<typeof createAuthRateLimiter>,
  getPort: () => number,
  replay: ReturnType<typeof recoverMatchReplay>,
) {
  return opts.cli.rooms
    ? createRoomTransport({
        quotaManager: opts.quotaManager,
        sessionFile: installationSessions(opts.optsInput.paths),
        profiles,
        archive: createProfileArchive(
          opts.optsInput.paths.matchesFile,
          profiles,
          rateLimiter,
          replay,
          opts.shell.getState,
        ),
        bootstrap: opts.optsInput.hostToken,
        publicOrigin: opts.cli.publicUrl,
        rateLimiter,
        factory: (id, ownerId, name) =>
          createRoomRuntime({
            ...opts.optsInput,
            id,
            ownerId,
            name,
            cli: { ...opts.cli, port: getPort() },
            profiles,
            quotaManager: opts.quotaManager,
            rateLimiter,
            availableHarnesses: opts.availableHarnesses,
          }),
      })
    : undefined;
}

export function createNetTransport(opts: TransportOptions) {
  const { paths, logger } = opts.optsInput;
  const replay = recoverMatchReplay(paths, opts.shell, logger);
  const rateLimiter = createAuthRateLimiter(
    opts.cli.noTunnel ? 'local' : opts.cli.publicUrl ? 'public_url' : 'tunnel',
  );
  const profiles = openProfiles(opts);
  const wsCoordinator = createWsRoomCoordinator({
    logger,
    shell: opts.shell,
    profiles,
    hostToken: opts.optsInput.hostToken,
    guestToken: opts.optsInput.guestToken,
    browserMapsKey: opts.optsInput.browserKey,
    fakeMode: opts.cli.fake,
    quotaManager: opts.quotaManager,
    rateLimiter,
    botRunner: opts.botRunner,
  });
  const staticDir = path.resolve(import.meta.dir, '../../web/dist');
  const pagesBase =
    opts.optsInput.deps.pagesAssetBase ??
    (!opts.cli.fake && !opts.cli.noTunnel && process.env.GEOAISSR_LOCAL_ASSETS !== '1'
      ? PAGES_ASSET_BASE
      : undefined);
  const pagesAssets = pagesBase ? createPagesAssets(staticDir, pagesBase) : undefined;
  let port = opts.cli.port;
  const rooms = roomService(opts, profiles, rateLimiter, () => port, replay);
  const httpServer = startAppHttpServer({
    rooms,
    port: opts.cli.port,
    staticDir,
    pagesAssets: rooms ? undefined : pagesAssets,
    shell: opts.shell,
    thumbStore: opts.thumbStore,
    wsCoordinator,
    rateLimiter,
    statistics: createStatisticsHandler(
      opts.shell,
      profiles,
      rateLimiter,
      replay.answers,
      (frame) => {
        const state = opts.shell.getState();
        if (frame.fakeSceneIndex === undefined && state.phase !== 'LOBBY') return 'lobby-only';
        const keepForMatch = buildQuotaSummaryForState(opts.quotaManager, state).staticWorstCase;
        return opts.renderReplayFrame(frame, keepForMatch).finally(() => {
          if (frame.fakeSceneIndex === undefined) syncQuotaToShell(opts.shell, opts.quotaManager);
        });
      },
      replay.journals,
    ),
  });
  port = httpServer.port;
  return {
    wsCoordinator,
    httpServer,
    profiles,
    pagesAssets: rooms ? undefined : pagesAssets,
    rooms,
  };
}
