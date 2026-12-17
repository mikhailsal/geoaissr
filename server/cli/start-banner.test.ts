import { expect, spyOn, test } from 'bun:test';
import type { TunnelStatusView } from '../../shared/protocol.ts';
import type { PagesBuild } from '../net/pages-assets.ts';
import { logClientBuild, printStartupBanner, printTunnelUpdate } from './start-banner.ts';

const localHost = 'http://localhost:3050/#t=test-owner';
const publicGuest = 'https://example.test/game/#t=test-guest';

function banner(
  mode: TunnelStatusView['mode'],
  status: TunnelStatusView['status'],
  clientBuild?: PagesBuild,
): string[] {
  const output = spyOn(console, 'log').mockImplementation(() => {});
  try {
    printStartupBanner({
      hostUrl: localHost,
      tunnel: { mode, status, inviteUrl: publicGuest, changedSinceStart: false },
      elapsedMs: 1_000,
      quotaLine: '',
      harnesses: [],
      fakeMode: false,
      clientBuild,
    });
    return output.mock.calls.map(([line]) => String(line));
  } finally {
    output.mockRestore();
  }
}

test('the private launch console prints distinct remote owner and guest links only once ready', () => {
  for (const mode of ['tunnel', 'public_url'] as const) {
    const lines = banner(mode, 'ready');
    expect(lines).toContain(`Ссылка хоста:       ${localHost}`);
    expect(lines).toContain(`Приглашение гостям: ${publicGuest}`);
    expect(lines).toContain(
      'Удалённый вход хоста (только для владельца): https://example.test/game/?entry=owner#t=test-owner',
    );
    expect(banner(mode, 'checking').some((line) => line.includes('entry=owner'))).toBe(false);
    expect(banner(mode, 'error').some((line) => line.includes('entry=owner'))).toBe(false);
  }
  expect(banner('local', 'local').some((line) => line.includes('entry=owner'))).toBe(false);
});

test('the banner warns the host only when pages do not take the client from GitHub Pages', () => {
  const id = '125f014c' + '0'.repeat(56);
  const about = (state: PagesBuild['state']) =>
    banner('tunnel', 'ready', { id, state }).filter(
      (line) => line.startsWith('Клиент:') || line.includes('bun install'),
    );
  expect(banner('tunnel', 'ready').some((line) => line.startsWith('Клиент:'))).toBe(false);
  expect(about('published')).toEqual([]);

  const missing = about('missing');
  expect(missing).toHaveLength(2);
  expect(missing[0]).toContain('сборки 125f014c нет на GitHub Pages');
  expect(missing[0]).not.toContain(id);
  expect(missing[1]).toContain('`git pull` и `bun install`');

  const unreachable = about('unreachable');
  expect(unreachable).toHaveLength(1);
  expect(unreachable[0]).toContain('GitHub Pages не ответил');
});

test('a failed log write of the build report does not stop the launcher', () => {
  const build: PagesBuild = { id: 'a'.repeat(64), state: 'missing' };
  const written: unknown[] = [];
  logClientBuild({ log: (event, data) => written.push([event, data]) }, build);
  logClientBuild({ log: () => written.push('never') }, null);
  expect(written).toEqual([['client_build', build]]);

  const warned = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const fullDisk = {
      log: (): void => {
        throw new Error('ENOSPC: no space left on device');
      },
    };
    expect(() => {
      logClientBuild(fullDisk, build);
    }).not.toThrow();
    expect(warned.mock.calls).toHaveLength(1);
    expect(String(warned.mock.calls[0]?.[0])).toContain('ENOSPC');
  } finally {
    warned.mockRestore();
  }
});

test('the terminal reports exhausted restarts after the startup warning', () => {
  const warning = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const status: TunnelStatusView = {
      mode: 'tunnel',
      status: 'error',
      inviteUrl: null,
      changedSinceStart: false,
    };
    printTunnelUpdate({ ...status, errorReason: 'Продолжаем проверку в фоне.' }, localHost);
    printTunnelUpdate({ ...status, status: 'checking' }, localHost);
    printTunnelUpdate({ ...status, errorReason: 'Попытки исчерпаны.' }, localHost);
    expect(warning.mock.calls).toEqual([
      ['Туннель: Продолжаем проверку в фоне.'],
      ['Туннель: Попытки исчерпаны.'],
    ]);
  } finally {
    warning.mockRestore();
  }
});
