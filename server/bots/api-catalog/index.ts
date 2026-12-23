import { isDeepStrictEqual } from 'node:util';
import type { HarnessCatalogEntry } from '../../../shared/protocol.ts';
import { loadCatalog, unavailable, type CatalogDeps, type CatalogSnapshot } from './load.ts';

export { takeApiEnv } from './config.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function poll(tick: () => Promise<void>) {
  const timer = setInterval(() => {
    void tick();
  }, 5_000);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}

// Rooms retain this object. Check the deadline even on the first read after sleep,
// before the interval has had a chance to run. Never expose the private snapshot.
function publicView(read: () => HarnessCatalogEntry): HarnessCatalogEntry {
  return {
    id: 'api',
    readsOwnerFiles: false,
    get available() {
      return read().available;
    },
    get models() {
      return read().models;
    },
    get apiModels() {
      return read().apiModels;
    },
    get reason() {
      return read().reason;
    },
    get fixCommand() {
      return read().fixCommand;
    },
  };
}

function watch(
  schedule: typeof poll,
  tick: () => Promise<void>,
  read: () => HarnessCatalogEntry | undefined,
  onChange?: () => void,
) {
  const disabled = unavailable('Подключение к API отключено.');
  let active = true;
  const view = publicView(() => (active ? (read() ?? disabled) : disabled));
  const cancel = schedule(() => (active ? tick() : Promise.resolve()));
  return {
    view,
    changed() {
      // A getter can discover expiry while serializing state. Finish that send first.
      if (onChange)
        queueMicrotask(() => {
          if (active) onChange();
        });
    },
    stop() {
      active = false;
      cancel();
    },
  };
}

function retryDelay(snapshot: CatalogSnapshot | undefined, failures: number) {
  // The loader currently distinguishes transport/malformed responses from rejected
  // credentials, invalid settings and an empty allowlist only by its safe reason.
  if (!snapshot?.entry.reason?.startsWith('Не удалось загрузить каталог API.')) return 0;
  return (failures === 0 ? 1 : failures === 1 ? 5 : 15) * MINUTE;
}

/** One process-wide allowlist for the server and its rooms, never persisted or supplied by clients. */
export function createApiCatalog(now = Date.now, schedule = poll) {
  let current: CatalogSnapshot | undefined;
  let published: HarnessCatalogEntry | undefined;
  let expires = 0;
  let due = Infinity;
  let failures = 0;
  let generation = 0;
  let settings: CatalogDeps = {};
  let watcher: ReturnType<typeof watch> | undefined;

  function reset() {
    generation++;
    watcher?.stop();
    watcher = undefined;
    published = undefined;
    current = undefined;
    settings = {};
    failures = 0;
    due = Infinity;
  }

  function publish(snapshot?: CatalogSnapshot) {
    current = snapshot;
    if (!isDeepStrictEqual(published, snapshot?.entry)) watcher?.changed();
    published = snapshot && structuredClone(snapshot.entry);
  }

  function expire() {
    if (!current || now() < expires) return;
    const stale = unavailable('Каталог API устарел. Повторите проверку позже.');
    publish({ entry: stale });
    expires = Infinity;
  }

  function entry(): HarnessCatalogEntry | undefined {
    expire();
    return current && structuredClone(current.entry);
  }

  function resolve(model: string) {
    expire();
    if (!current?.connection || !current.entry.models.includes(model)) return;
    return { ...current.connection, model };
  }

  async function refresh(deps: CatalogDeps = {}): Promise<void> {
    const request = ++generation;
    due = Infinity;
    const snapshot = await loadCatalog(deps);
    if (generation !== request) return;
    publish(snapshot);
    settings = deps;
    const delay = retryDelay(snapshot, failures);
    failures = delay ? Math.min(2, failures + 1) : 0;
    const completed = now();
    expires = completed + DAY;
    due = completed + (delay || DAY - MINUTE);
  }

  async function tick() {
    expire();
    if (now() >= due) await refresh(settings);
  }

  function attach(harnesses: HarnessCatalogEntry[], onChange?: () => void) {
    if (!current) return;
    watcher?.stop();
    const read = () => {
      expire();
      return published;
    };
    watcher = watch(schedule, tick, read, onChange);
    harnesses.push(watcher.view);
  }

  return { refresh, entry, resolve, reset, attach };
}

const catalog = createApiCatalog();
export const refreshApiCatalog = catalog.refresh;
export const resetApiCatalog = catalog.reset;
export const apiCatalogEntry = catalog.entry;
export const resolveApiRoute = catalog.resolve;
export const attachApiCatalog = catalog.attach;
