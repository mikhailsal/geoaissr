import type { HarnessCatalogEntry, TunnelStatusView } from '../../shared/protocol.ts';
import type { PagesBuild } from '../net/pages-assets.ts';

/** Only the launcher's private console receives the owner invitation. */
export function printRemoteOwnerInvite(guestUrl: string, localHostUrl: string): void {
  const ownerUrl = new URL(guestUrl);
  ownerUrl.searchParams.set('entry', 'owner');
  ownerUrl.hash = new URL(localHostUrl).hash;
  console.log(`Удалённый вход хоста (только для владельца): ${ownerUrl.href}`);
}

/**
 * What the host should know when pages do not take the client from GitHub Pages. A build of a
 * commit on `main` matches the one its Pages run published byte for byte, so a build Pages does
 * not have was made from something else: local changes, another branch, packages older than the
 * lockfile, or a commit whose Pages run has not finished.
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
    '                    -> на main без своих правок так быть не должно: выполните `bun install` и запустите start снова',
  ];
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
