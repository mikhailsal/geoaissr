import type { HarnessCatalogEntry, TunnelStatusView } from '../../shared/protocol.ts';
import type { ServerLogger } from '../log.ts';
import type { PagesBuild } from '../net/pages-assets.ts';

/** Only the launcher's private console receives the owner invitation. */
export function printRemoteOwnerInvite(guestUrl: string, localHostUrl: string): void {
  const ownerUrl = new URL(guestUrl);
  ownerUrl.searchParams.set('entry', 'owner');
  ownerUrl.hash = new URL(localHostUrl).hash;
  console.log(`Удалённый вход хоста (только для владельца): ${ownerUrl.href}`);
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
      'Клиент:             GitHub Pages не ответил; пока это так, файлы игры раздаёт этот компьютер',
    ];
  }
  return [
    `Клиент:             Внимание: сборки ${build.id.slice(0, 8)} нет на GitHub Pages, файлы игры раздаёт этот компьютер`,
    '                    -> на свежем main без своих правок так быть не должно: выполните `git pull` и `bun install`, затем запустите start снова',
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
    console.warn(`Журнал:             не удалось записать сведения о сборке клиента (${reason})`);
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
      ? `Сервер готов за ${sec} с (локальный режим --no-tunnel)`
      : opts.tunnel.status === 'ready'
        ? `Ссылка готова за ${sec} с`
        : `Внимание: ${opts.tunnel.errorReason ?? 'ссылка ещё проверяется'}`;
  const availableNames = opts.harnesses.filter((h) => h.available).map((h) => h.id);
  console.log('\n=== geoaissr ===');
  if (opts.fakeMode) console.log('Режим: ТЕСТОВЫЙ (--fake, без ключей Google и туннеля)');
  console.log(`Ссылка хоста:       ${opts.hostUrl}`);
  if (opts.tunnel.inviteUrl) {
    if (opts.tunnel.mode !== 'local' && opts.tunnel.status === 'ready') {
      printRemoteOwnerInvite(opts.tunnel.inviteUrl, opts.hostUrl);
    }
    console.log(`Приглашение гостям: ${opts.tunnel.inviteUrl}`);
  }
  console.log(`Статус:             ${readyLabel}`);
  for (const line of clientBuildLines(opts.clientBuild)) console.log(line);
  console.log(`Квота за месяц:     ${opts.quotaLine}`);
  console.log(
    `Харнессы ИИ:        ${availableNames.length > 0 ? availableNames.join(', ') : 'нет доступных'}`,
  );
  console.log('================\n');
}

export function printTunnelUpdate(status: TunnelStatusView, hostUrl: string): void {
  if (status.status === 'error') {
    console.warn('Туннель: ' + (status.errorReason ?? 'ошибка подключения'));
  } else if (status.status === 'ready' && status.inviteUrl) {
    console.log(`\nНовый адрес приглашения: ${status.inviteUrl}`);
    printRemoteOwnerInvite(status.inviteUrl, hostUrl);
  }
}
