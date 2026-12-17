import { isIPv6 } from 'node:net';
import { GeoError } from '../errors.ts';

// Normalize bare DNS records to the same form as URL.hostname.
export function isLocalHost(value: string): boolean {
  const host = isIPv6(value) ? new URL('http://[' + value + ']').hostname : value;
  // URL normalizes IPv4-mapped IPv6 literals to hexadecimal words.
  const mappedLocal = /^\[::ffff:(?:7f[0-9a-f]{2}:[0-9a-f]+|0:0)\]$/.test(host);
  return (
    mappedLocal || /^(?:127\.\d+\.\d+\.\d+|(?:.*\.)?localhost\.?|0\.0\.0\.0|\[::1?\])$/i.test(host)
  );
}

export function parsePublicOrigin(val: string): string {
  let parsed: URL;
  try {
    parsed = new URL(val);
  } catch {
    throw new GeoError({
      code: 'GEO_INVALID_ARGS',
      causeDetail: 'Некорректный URL для --public-url',
    });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new GeoError({
      code: 'GEO_INVALID_ARGS',
      causeDetail: `--public-url должен начинаться с http:// или https://`,
    });
  }
  if (
    parsed.pathname !== '/' ||
    parsed.username ||
    parsed.password ||
    parsed.href.includes('?') ||
    parsed.href.includes('#')
  ) {
    throw new GeoError({
      code: 'GEO_INVALID_ARGS',
      causeDetail:
        '--public-url должен указывать на корень сайта без учётных данных, параметров запроса и фрагмента',
    });
  }
  if (isLocalHost(parsed.hostname)) {
    throw new GeoError({
      code: 'GEO_INVALID_ARGS',
      causeDetail:
        'Укажите доступный гостям адрес --public-url или используйте --no-tunnel для локальной игры',
    });
  }
  return parsed.origin;
}
