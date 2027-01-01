import type { HarnessCatalogEntry, TunnelStatusView } from '../../shared/protocol.ts';
import type { ServerLogger } from '../log.ts';
import type { PagesBuild } from '../net/pages-assets.ts';

/** Only the launcher's private console receives the owner invitation. */
export function printRemoteOwnerInvite(guestUrl: string, localHostUrl: string): void {
  const ownerUrl = new URL(guestUrl);
  ownerUrl.searchParams.set('entry', 'owner');
  ownerUrl.hash = new URL(localHostUrl).hash;
  console.log(`Remote host login (owner only): ${ownerUrl.href}`);
}

/**
 * What the host should know when pages do not take the client from GitHub Pages. Pages keeps one
 * build, the one of the newest commit on `main`, and a local build of that commit matches it byte
 * for byte. So a build Pages does not have was made from something else: local changes, another
 * branch, a checkout behind `origin/main`, packages older than the lockfile, or a commit whose
 * Pages run has not finished.
 */
export function clientBuildLines(build: PagesBuild | null | undefined): string[] {
  if (!build || build.state === 'published') return [];
  if (build.state === 'unreachable') {
    return [
      'Client:             GitHub Pages did not respond; this computer is serving the game files for now',
    ];
  }
  return [
    `Client:             Warning: build ${build.id.slice(0, 8)} is missing from GitHub Pages; this computer is serving the game files`,
    '                    -> This is unexpected on a clean, up-to-date main. Run `git pull` and `bun install`, then run start again.',
  ];
}

/**
 * Writes the build report to the server log. The report is a diagnostic: when the write fails
 * (a full disk, a log folder that became read-only) the server that is already up keeps running.
 */
export function logClientBuild(logger: Pick<ServerLogger, 'log'>, build: PagesBuild | null): void {
  if (!build) return;
  try {
    logger.log('client_build', { ...build });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(`Log:                could not record client build details (${reason})`);
  }
}

export function printStartupBanner(opts: {
  hostUrl: string;
  tunnel: TunnelStatusView;
  elapsedMs: number;
  quotaLine: string;
  harnesses: readonly HarnessCatalogEntry[];
  fakeMode: boolean;
  clientBuild?: PagesBuild | null;
}): void {
  const sec = Math.max(1, Math.round(opts.elapsedMs / 1000));
  const readyLabel =
    opts.tunnel.mode === 'local'
      ? `Server ready in ${sec} s (local mode, --no-tunnel)`
      : opts.tunnel.status === 'ready'
        ? `Link ready in ${sec} s`
        : `Warning: ${opts.tunnel.errorReason ?? 'still checking the link'}`;
  const availableNames = opts.harnesses.filter((h) => h.available).map((h) => h.id);
  console.log('\n=== geoaissr ===');
  if (opts.fakeMode) console.log('Mode: TEST (--fake, no Google keys or tunnel)');
  console.log(`Host link:          ${opts.hostUrl}`);
  if (opts.tunnel.inviteUrl) {
    if (opts.tunnel.mode !== 'local' && opts.tunnel.status === 'ready') {
      printRemoteOwnerInvite(opts.tunnel.inviteUrl, opts.hostUrl);
    }
    console.log(`Guest invitation:   ${opts.tunnel.inviteUrl}`);
  }
  console.log(`Status:             ${readyLabel}`);
  for (const line of clientBuildLines(opts.clientBuild)) console.log(line);
  console.log(`Monthly quota:      ${opts.quotaLine}`);
  console.log(
    `AI harnesses:       ${availableNames.length > 0 ? availableNames.join(', ') : 'none available'}`,
  );
  console.log('================\n');
}

export function printTunnelUpdate(status: TunnelStatusView, hostUrl: string): void {
  if (status.status === 'error') {
    console.warn('Tunnel: ' + (status.errorReason ?? 'connection failed'));
  } else if (status.status === 'ready' && status.inviteUrl) {
    console.log(`\nNew invitation link: ${status.inviteUrl}`);
    printRemoteOwnerInvite(status.inviteUrl, hostUrl);
  }
}
