import { engine, quotaExceeded } from '../../shared/i18n/engine.ts';
import { syncWrite } from './write-contract.ts';
import { createTilePool, type TileLease } from './tile-quota.ts';
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import type { QuotaMetricView, QuotaSummaryView } from '../../shared/protocol.ts';
import { quotaFileSchema, type QuotaFile } from '../../shared/storage-schemas.ts';
import { GeoError } from '../errors.ts';
import { migrateObject, type LoadOutcome, type MigrationFn } from './migrate.ts';
import { atomicWriteFile } from './settings.ts';

// Google Maps Platform free tier monthly caps (post-March 2025 pricing, UTC reset on 1st of month):
// Static Street View: 10,000/mo -> 80% app ceiling = 8,000
// Dynamic Street View (pano loads): 5,000/mo -> 80% app ceiling = 4,000
// Dynamic Maps (Google Maps JS Map objects): 10,000/mo -> 80% app ceiling = 8,000
export const QUOTA_FREE_MONTHLY = {
  staticRequests: 10_000,
  panoLoads: 5_000,
  mapLoads: 10_000,
  streetViewTiles: 100_000,
} as const;

export const QUOTA_CEILINGS = {
  staticRequests: 8_000,
  panoLoads: 4_000,
  mapLoads: 8_000,
  streetViewTiles: 80_000,
} as const;

export interface QuotaCeilings extends WorstCaseCost {
  streetViewTiles: number;
}
const USAGE_FIELD = {
  static: 'staticRequests',
  pano: 'panoLoads',
  map: 'mapLoads',
  tiles: 'streetViewTiles',
} as const;
type QuotaApi = keyof typeof USAGE_FIELD;

export const QUOTA_MIGRATIONS: Record<number, MigrationFn> = {};

export function getUtcMonth(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 7);
}

export function createEmptyQuota(nowMs = Date.now()): QuotaFile {
  return {
    version: 1,
    month: getUtcMonth(nowMs),
    staticRequests: 0,
    panoLoads: 0,
    mapLoads: 0,
  };
}

export const STATIC_FRAME_ATTEMPTS = 2;

export interface WorstCaseCost {
  staticRequests: number;
  panoLoads: number;
  mapLoads: number;
}

export function calculateWorstCaseMatchCost(opts: {
  rounds: number;
  humanCount: number;
  botMoveLimits: readonly number[];
  nmpz?: boolean;
  nmpzRounds?: number;
  tileViewer?: boolean;
}): WorstCaseCost {
  const stills = opts.nmpzRounds ?? (opts.nmpz ? opts.rounds : 0);
  const panoramas = opts.rounds - stills;
  const staticPerBotSum = opts.botMoveLimits.reduce((sum, limit) => sum + (limit + 3) * 4, 0);
  const perPanorama = opts.botMoveLimits.length ? 12 + staticPerBotSum : 0;
  const loads = Math.max(1, opts.humanCount) * 2;
  return {
    staticRequests: stills * STATIC_FRAME_ATTEMPTS + panoramas * perPanorama,
    panoLoads: (opts.tileViewer ? panoramas : opts.rounds) * loads,
    mapLoads: opts.rounds * loads,
  };
}

export interface QuotaCheckResult {
  allowed: boolean;
  worstCase: WorstCaseCost;
  reasons: string[];
}

export interface QuotaManager {
  getState: () => QuotaFile;
  getCeilings: () => QuotaCeilings;
  getNowMs: () => number;
  needsResetConfirm: () => boolean;
  hasWriteError: () => string | null;
  confirmReset: () => void;
  canStartMatch: (opts: {
    rounds: number;
    humanCount: number;
    ghostCount?: number;
    botMoveLimits: readonly number[];
    nmpz?: boolean;
    nmpzRounds?: number;
    tileViewer?: boolean;
  }) => QuotaCheckResult;
  holdTiles?: (count: number) => TileLease | undefined;
  /** Charge the current round's allowance (or a separate replay). */
  tryReserveStatic: (count: number, replay?: { keepForMatch: number }) => boolean;
  /** Bot panorama requests may outlive their round and must never use a shared frame hold. */
  tryReservePanorama?: (count: number) => boolean;
  /** An account room may use this round's remaining allowance, then unreserved quota. */
  tryReserveStaticRetry?: (count: number) => boolean;
  recordPanoLoad: (count?: number) => void;
  recordMapLoad: (count?: number) => void;
}

function loadInitialQuota(
  quotaFile: string,
  sentinelFile: string,
  nowMs: number,
): {
  state: QuotaFile;
  resetConfirmNeeded: boolean;
  shouldPersistSentinel: boolean;
} {
  const hasSentinel = existsSync(sentinelFile);
  if (!existsSync(quotaFile)) {
    return {
      state: createEmptyQuota(nowMs),
      resetConfirmNeeded: hasSentinel,
      shouldPersistSentinel: false,
    };
  }
  let rawText = '';
  let readErr: string | null = null;
  try {
    rawText = readFileSync(quotaFile, 'utf8');
  } catch (err) {
    readErr = err instanceof Error ? err.message : String(err);
  }
  const outcome: LoadOutcome<QuotaFile> = readErr
    ? { status: 'unreadable', value: createEmptyQuota(nowMs), errorDetail: readErr }
    : migrateObject({
        rawText,
        filePath: quotaFile,
        schema: quotaFileSchema,
        defaultValue: () => createEmptyQuota(nowMs),
        migrations: QUOTA_MIGRATIONS,
      });

  if (outcome.status === 'newer_version') {
    throw new GeoError({
      code: 'GEO_QUOTA_NEWER',
      causeDetail: `quota.json version ${outcome.fileVersion ?? 'unknown'} is newer than supported 1`,
    });
  }
  if (outcome.status === 'unreadable') {
    return {
      state: createEmptyQuota(nowMs),
      resetConfirmNeeded: true,
      shouldPersistSentinel: true,
    };
  }
  return {
    state: outcome.value,
    resetConfirmNeeded: hasSentinel,
    shouldPersistSentinel: false,
  };
}

function checkWorstCaseReasons(
  state: QuotaFile,
  resetConfirmNeeded: boolean,
  ceilings: QuotaCeilings,
  opts: Parameters<QuotaManager['canStartMatch']>[0],
): QuotaCheckResult {
  const worstCase = calculateWorstCaseMatchCost(opts);
  const reasons: string[] = [];
  if (resetConfirmNeeded) {
    reasons.push(engine.en.resetRequired);
  }
  if (
    worstCase.staticRequests > 0 &&
    state.staticRequests + worstCase.staticRequests > ceilings.staticRequests
  ) {
    reasons.push(
      quotaExceeded(
        'staticRequests',
        state.staticRequests,
        worstCase.staticRequests,
        ceilings.staticRequests,
      ),
    );
  }
  if (worstCase.panoLoads > 0 && state.panoLoads + worstCase.panoLoads > ceilings.panoLoads) {
    reasons.push(
      quotaExceeded('panoLoads', state.panoLoads, worstCase.panoLoads, ceilings.panoLoads),
    );
  }
  if (state.mapLoads + worstCase.mapLoads > ceilings.mapLoads) {
    reasons.push(quotaExceeded('mapLoads', state.mapLoads, worstCase.mapLoads, ceilings.mapLoads));
  }
  return { allowed: reasons.length === 0, worstCase, reasons };
}

export function buildQuotaMetric(
  used: number,
  ceiling: number,
  nowMs = Date.now(),
): QuotaMetricView {
  const date = new Date(nowMs);
  const day = date.getUTCDate();
  const days = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const percent = Math.round((used / ceiling) * 100);
  const dailyAvg = used === 0 ? null : Math.round((used / day) * 10) / 10;
  const projectedMonth = used === 0 ? null : Math.round((used / day) * days);
  const status =
    used >= ceiling || (projectedMonth !== null && projectedMonth > ceiling)
      ? 'danger'
      : percent >= 85 || (projectedMonth !== null && projectedMonth >= Math.round(ceiling * 0.85))
        ? 'warn'
        : 'ok';
  return { used, ceiling, percent, dailyAvg, projectedMonth, status };
}

/** Build a summary view from a QuotaManager and current room match configuration. */
export function buildQuotaSummaryForRoom(
  quotaManager: QuotaManager,
  opts?: {
    rounds?: number;
    humanCount?: number;
    ghostCount?: number;
    botMoveLimits?: readonly number[];
    nmpz?: boolean;
    nmpzRounds?: number;
    tileViewer?: boolean;
  },
): QuotaSummaryView {
  const q = quotaManager.getState();
  const ceilings = quotaManager.getCeilings();
  const nowMs = quotaManager.getNowMs();
  const check = quotaManager.canStartMatch({
    rounds: opts?.rounds ?? 5,
    humanCount: Math.max(1, opts?.humanCount ?? 1),
    ghostCount: opts?.ghostCount,
    botMoveLimits: opts?.botMoveLimits ?? [],
    nmpz: opts?.nmpz,
    nmpzRounds: opts?.nmpzRounds,
    tileViewer: opts?.tileViewer,
  });
  return {
    metrics: {
      static: buildQuotaMetric(q.staticRequests, ceilings.staticRequests, nowMs),
      pano: buildQuotaMetric(q.panoLoads, ceilings.panoLoads, nowMs),
      map: buildQuotaMetric(q.mapLoads, ceilings.mapLoads, nowMs),
      ...(ceilings.streetViewTiles > 0 && {
        tiles: buildQuotaMetric(q.streetViewTiles ?? 0, ceilings.streetViewTiles, nowMs),
      }),
    },
    staticUsed: q.staticRequests,
    staticCeiling: ceilings.staticRequests,
    staticWorstCase: check.worstCase.staticRequests,
    panoUsed: q.panoLoads,
    panoCeiling: ceilings.panoLoads,
    panoWorstCase: check.worstCase.panoLoads,
    mapUsed: q.mapLoads,
    mapCeiling: ceilings.mapLoads,
    mapWorstCase: check.worstCase.mapLoads,
    needsResetConfirm: quotaManager.needsResetConfirm(),
    resetReason: quotaManager.hasWriteError() ?? undefined,
    sufficient: check.allowed,
    exceedsMessage: check.reasons.length > 0 ? check.reasons.join('; ') : undefined,
  };
}

function writeSentinelBestEffort(sentinelFile: string, nowMs: number): string | null {
  try {
    const value = new Date(nowMs).toISOString() + '\n';
    syncWrite(sentinelFile, 'quotaReset', value, () => {
      atomicWriteFile(sentinelFile, value);
    });
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

function clearSentinelChecked(sentinelFile: string): string | null {
  try {
    if (existsSync(sentinelFile))
      syncWrite(sentinelFile, 'quotaReset', null, () => {
        rmSync(sentinelFile, { force: true });
      });
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

function applyDebit(
  state: QuotaFile,
  field: keyof QuotaCeilings,
  count: number,
  nowMs: number,
  replay: boolean,
): QuotaFile {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const daily = state.daily ?? {};
  const today = daily[day] ?? { staticRequests: 0, panoLoads: 0, mapLoads: 0 };
  return {
    ...state,
    [field]: (state[field] ?? 0) + count,
    ...(replay ? { replayStaticRequests: (state.replayStaticRequests ?? 0) + count } : {}),
    daily: { ...daily, [day]: { ...today, [field]: (today[field] ?? 0) + count } },
  };
}

function canReserveStatic(
  state: QuotaFile,
  ceiling: number,
  count: number,
  resetConfirmNeeded: boolean,
  replay?: { keepForMatch: number },
): boolean {
  if (!replay) return state.staticRequests + count <= ceiling;
  return (
    !resetConfirmNeeded &&
    state.staticRequests + count + replay.keepForMatch <= ceiling &&
    (state.replayStaticRequests ?? 0) + count <= Math.floor(ceiling / 10)
  );
}

function appendUsageBestEffort(file: string, row: object): void {
  try {
    appendFileSync(file, JSON.stringify(row) + '\n');
  } catch {
    /* Usage logging is best effort after both projections have succeeded. */
  }
}

function withUsage(
  file: string | undefined,
  row: { ts: string; api: QuotaApi; count: number },
  commit: () => boolean,
  reject: () => void,
) {
  if (!file) return commit();
  try {
    // Browser loads have already incurred a charge. Save the authoritative
    // debit even if the separate usage journal cannot represent its row.
    if (row.api === 'pano' || row.api === 'map') {
      const saved = commit();
      syncWrite(file, 'usage', row, () => {
        appendUsageBestEffort(file, row);
      });
      return saved;
    }
    return syncWrite(file, 'usage', row, () => {
      const saved = commit();
      if (saved) appendUsageBestEffort(file, row);
      return saved;
    });
  } catch {
    reject();
    return false;
  }
}

function saveQuota(file: string, next: QuotaFile): string | null {
  try {
    syncWrite(file, 'quota', next, () => {
      atomicWriteFile(file, `${JSON.stringify(next, null, 2)}\n`);
    });
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

function recordLoad(
  api: 'pano' | 'map',
  rollover: () => void,
  debit: (api: QuotaApi, count: number) => boolean,
) {
  return (count = 1) => {
    rollover();
    debit(api, count);
  };
}

export function createQuotaManager(
  quotaFile: string,
  nowFn: () => number = () => Date.now(),
  options: { ceilings?: Partial<QuotaCeilings>; apiUsageFile?: string } = {},
): QuotaManager {
  const ceilings = { ...QUOTA_CEILINGS, ...options.ceilings };
  const sentinelFile = `${quotaFile}.reset-pending`;
  const initial = loadInitialQuota(quotaFile, sentinelFile, nowFn());
  let { state, resetConfirmNeeded } = initial;
  let writeErrorMsg: string | null = initial.shouldPersistSentinel
    ? writeSentinelBestEffort(sentinelFile, nowFn())
    : null;

  const rolloverIfNeeded = () => {
    if (state.month !== getUtcMonth(nowFn())) state = createEmptyQuota(nowFn());
  };

  const persist = (next = state): boolean => {
    writeErrorMsg = saveQuota(quotaFile, next);
    if (writeErrorMsg !== null) resetConfirmNeeded = true;
    return writeErrorMsg === null;
  };

  const debit = (api: QuotaApi, count: number, replay = false): boolean => {
    const nowMs = nowFn();
    const next = applyDebit(state, USAGE_FIELD[api], count, nowMs, replay);
    const row = { ts: new Date(nowMs).toISOString(), api, count };
    return withUsage(
      options.apiUsageFile,
      row,
      () => {
        const saved = persist(next);
        if (saved || !replay) state = next;
        return saved;
      },
      () => {
        resetConfirmNeeded = true;
        writeErrorMsg = engine.en.usageWriteFailed;
      },
    );
  };

  return {
    getCeilings: () => ({ ...ceilings }),
    getNowMs: nowFn,
    getState: () => {
      rolloverIfNeeded();
      return structuredClone(state);
    },
    needsResetConfirm: () => resetConfirmNeeded,
    hasWriteError: () => writeErrorMsg,
    confirmReset: () => {
      rolloverIfNeeded();
      if (!persist()) return;
      writeErrorMsg = clearSentinelChecked(sentinelFile);
      resetConfirmNeeded = writeErrorMsg !== null;
    },
    canStartMatch: (opts) => {
      rolloverIfNeeded();
      return checkWorstCaseReasons(state, resetConfirmNeeded, ceilings, opts);
    },
    holdTiles: createTilePool(
      () => {
        rolloverIfNeeded();
        return resetConfirmNeeded ? -1 : ceilings.streetViewTiles - (state.streetViewTiles ?? 0);
      },
      () => debit('tiles', 1),
    ),
    tryReserveStatic: (count, replay) => {
      rolloverIfNeeded();
      return (
        canReserveStatic(state, ceilings.staticRequests, count, resetConfirmNeeded, replay) &&
        debit('static', count, Boolean(replay))
      );
    },
    recordPanoLoad: recordLoad('pano', rolloverIfNeeded, debit),
    recordMapLoad: recordLoad('map', rolloverIfNeeded, debit),
  };
}
