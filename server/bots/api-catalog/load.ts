import type { HarnessCatalogEntry } from '../../../shared/protocol.ts';
import { readConfig, type ApiEnv } from './config.ts';
import { eligibleModels, modelIndex } from './models.ts';

const OPENROUTER = 'https://openrouter.ai/api/v1';
const MAX_BYTES = 16 * 1024 * 1024;

export interface CatalogDeps {
  env?: ApiEnv;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
}

export interface CatalogSnapshot {
  entry: HarnessCatalogEntry;
  connection?: { baseUrl: string; key: string };
}

class KeyRejected extends Error {}

async function request(
  url: string,
  deps: CatalogDeps,
  signal: AbortSignal,
  key?: string,
): Promise<unknown> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const response = await fetchImpl(url, {
    method: 'GET',
    signal,
    redirect: 'error',
    credentials: 'omit',
    headers: key ? { Authorization: `Bearer ${key}` } : {},
  });
  if (key && (response.status === 401 || response.status === 403)) throw new KeyRejected();
  if (!response.ok || response.redirected || !response.body) throw new Error('catalog');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error('catalog');
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  return JSON.parse(text + decoder.decode()) as unknown;
}

export function unavailable(reason: string): HarnessCatalogEntry {
  return {
    id: 'api',
    available: false,
    readsOwnerFiles: false,
    models: [],
    apiModels: [],
    reason,
    fixCommand: 'bun run doctor',
  };
}

export async function loadCatalog(
  deps: CatalogDeps,
  doctor = false,
): Promise<CatalogSnapshot | undefined> {
  const config = readConfig(deps.env ?? process.env);
  if (!config) return;
  if (typeof config === 'string') return { entry: unavailable(config) };
  const { baseUrl, key } = config;
  const signal = AbortSignal.timeout(8_000);
  try {
    const direct = baseUrl === OPENROUTER;
    // OpenRouter /models is public. Its key endpoint verifies authentication without inference.
    if (doctor && direct) {
      const auth = await request(`${OPENROUTER}/key`, deps, signal, key);
      if (
        !auth ||
        typeof auth !== 'object' ||
        !('data' in auth) ||
        !auth.data ||
        typeof auth.data !== 'object'
      )
        throw new KeyRejected();
    }
    const routes = modelIndex(await request(`${baseUrl}/models`, deps, signal, key));
    if (direct) {
      for (const id of routes.keys()) if (id.endsWith('+arena')) routes.delete(id);
    }
    const upstream =
      direct || !routes.size
        ? routes
        : modelIndex(await request(`${OPENROUTER}/models`, deps, signal));
    const apiModels = eligibleModels(config, routes, upstream);
    if (!apiModels.length)
      return {
        entry: unavailable('Нет разрешённых моделей API с поддержкой изображений и инструментов.'),
      };
    return {
      connection: { baseUrl, key },
      entry: {
        id: 'api',
        readsOwnerFiles: false,
        available: true,
        models: apiModels.map((m) => m.id),
        apiModels,
      },
    };
  } catch (err) {
    // Fetch errors, provider messages and malformed responses can echo credentials or the URL.
    return {
      entry: unavailable(
        err instanceof KeyRejected
          ? 'API отклонил ключ или запретил доступ.'
          : 'Не удалось загрузить каталог API. Проверьте адрес, ключ и доступ к OpenRouter.',
      ),
    };
  }
}
