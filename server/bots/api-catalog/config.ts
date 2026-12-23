import { isIPv4, isIPv6 } from 'node:net';

export type ApiEnv = Record<string, string | undefined>;

export interface CatalogConfig {
  baseUrl: string;
  key: string;
  configured: Set<string>;
  free?: Set<string>;
  arena?: Set<string>;
}

/** Capture once at CLI entry, before starting any tools or workers. */
export function takeApiEnv(env: ApiEnv): ApiEnv {
  const settings: ApiEnv = {};
  for (const name of Object.keys(env)) {
    if (!name.startsWith('GEOAISSR_AI_')) continue;
    settings[name] = env[name];
    Reflect.deleteProperty(env, name);
  }
  return settings;
}

function privateHost(host: string): boolean {
  if (host === 'localhost' || host === '[::1]') return true;
  if (isIPv6(host.slice(1, -1))) return /^\[f[cd][a-f0-9]{2}:/.test(host);
  return isIPv4(host) && /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host);
}

function apiBase(value: string): string | undefined {
  if (!/^https?:\/\//i.test(value) || /[\s\\@?#]/.test(value) || !URL.canParse(value)) return;
  const url = new URL(value);
  if (url.username || url.password || !/\/v1\/?$/.test(url.pathname)) return;
  if (url.protocol !== 'https:' && !privateHost(url.hostname)) return;
  return url.href.replace(/\/$/, '');
}

// Only literal model IDs, not routers, provider selection transforms or patterns.
export function exactId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length <= 120 &&
    /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)?(?::free|\+arena)?$/i.test(id) &&
    !/(?:^|[./_+-])auto(?:$|[.:/_+-])/i.test(id) &&
    !/^(?:openrouter\/)?free(?:$|[:+])/i.test(id) &&
    (!id.includes('+') || id.endsWith('+arena'))
  );
}

function modelIds(raw: string | undefined): Set<string> | undefined {
  if (raw === undefined) return;
  const list: unknown = JSON.parse(raw);
  if (!Array.isArray(list) || !list.every(exactId)) throw new Error('model ids');
  return new Set<string>(list);
}

export function readConfig(env: ApiEnv): CatalogConfig | string | undefined {
  const {
    GEOAISSR_AI_BASE_URL: base,
    GEOAISSR_AI_KEY: key,
    GEOAISSR_AI_FREE_MODELS: free,
    GEOAISSR_AI_ARENA_MODELS: arena,
    GEOAISSR_AI_MODELS: configured,
  } = env;
  if ([base, key, free, arena, configured].every((v) => v === undefined)) return;
  const baseUrl = apiBase(base ?? '');
  if (!baseUrl)
    return 'Проверьте GEOAISSR_AI_BASE_URL: нужен HTTPS или локальный HTTP, путь до /v1 без параметров.';
  if (!key || !/^[!-~]+$/.test(key)) return 'Укажите GEOAISSR_AI_KEY без пробелов.';
  try {
    const arenaIds = modelIds(arena);
    if (arenaIds && [...arenaIds].some((id) => !id.endsWith('+arena')))
      return 'Для GEOAISSR_AI_ARENA_MODELS укажите точные ID с окончанием +arena.';
    return {
      baseUrl,
      key,
      free: modelIds(free),
      arena: arenaIds,
      configured: modelIds(configured) ?? new Set(),
    };
  } catch {
    return 'Проверьте GEOAISSR_AI_MODELS, GEOAISSR_AI_ARENA_MODELS и GEOAISSR_AI_FREE_MODELS: нужны JSON-массивы точных ID без шаблонов и автороутеров.';
  }
}
