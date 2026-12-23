import type { HarnessCatalogEntry } from '../../../shared/protocol.ts';
import { loadCatalog, unavailable, type CatalogDeps, type CatalogSnapshot } from './load.ts';

export { takeApiEnv } from './config.ts';

const DAY = 24 * 60 * 60 * 1000;

/** One process-wide allowlist for the server and its rooms, never persisted or supplied by clients. */
export function createApiCatalog(now = Date.now) {
  let current: CatalogSnapshot | undefined;
  let expires = 0;
  let generation = 0;
  let settings: CatalogDeps = {};
  let published: HarnessCatalogEntry | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  function reset() {
    generation++;
    clearInterval(timer);
    timer = undefined;
    published = undefined;
    current = undefined;
    settings = {};
  }

  function entry(): HarnessCatalogEntry | undefined {
    if (!current) return;
    if (now() >= expires) return unavailable('Каталог API устарел. Повторите проверку позже.');
    return structuredClone(current.entry);
  }

  function resolve(model: string) {
    if (!current?.connection || now() >= expires || !current.entry.models.includes(model)) return;
    return { ...current.connection, model };
  }

  async function refresh(deps: CatalogDeps = {}): Promise<void> {
    const request = ++generation;
    const snapshot = await loadCatalog(deps);
    if (generation !== request) return;
    current = snapshot;
    settings = deps;
    expires = now() + DAY;
    if (published) {
      const next = entry() ?? unavailable('Подключение к API отключено.');
      Object.assign(published, { reason: undefined, fixCommand: undefined }, next);
    }
  }

  function attach(harnesses: HarnessCatalogEntry[]) {
    const initial = entry();
    if (!initial) return;
    clearInterval(timer);
    published = initial;
    harnesses.push(initial);
    // Refresh just before expiry. All rooms share this public entry, not the private snapshot.
    timer = setInterval(() => {
      void refresh(settings);
    }, DAY - 60_000);
    timer.unref();
  }

  return { refresh, entry, resolve, reset, attach };
}

const catalog = createApiCatalog();
export const refreshApiCatalog = catalog.refresh;
export const resetApiCatalog = catalog.reset;
export const apiCatalogEntry = catalog.entry;
export const resolveApiRoute = catalog.resolve;
export const attachApiCatalog = catalog.attach;
