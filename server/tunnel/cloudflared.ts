import type { TunnelStatusView } from '../../shared/protocol.ts';
import { GeoError } from '../errors.ts';
import { spawnManaged, type ManagedProcess } from '../proc/spawn.ts';

export type TunnelStatus = TunnelStatusView['status'];

export interface TunnelManager {
  start: () => void;
  stop: () => Promise<void>;
}

const URL_REGEX = /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i;
const RESTART_BACKOFFS_MS = [2_000, 5_000, 10_000] as const;

export function extractTryCloudflareUrl(text: string): string | null {
  const m = URL_REGEX.exec(text);
  return m ? m[0] : null;
}

export interface PublicReadinessProbe {
  ok: boolean;
  stage: 'ok' | 'dns' | 'http';
  detail: string;
}

export async function probePublicReadiness(
  inviteUrl: string,
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response> = (u, i) => fetch(u, i),
): Promise<PublicReadinessProbe> {
  const host = new URL(inviteUrl).hostname;
  const dohEndpoints = [
    `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
    `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=A`,
  ];

  const failures: string[] = [];
  let resolvedDns = false;
  for (const endpoint of dohEndpoints) {
    const resolver = new URL(endpoint).hostname;
    try {
      const res = await fetchImpl(endpoint, {
        headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(4_000),
      });
      if (!res.ok) {
        failures.push(`${resolver} HTTP ${res.status}`);
        continue;
      }
      const body = (await res.json()) as { Status?: number; Answer?: Array<{ data?: string }> };
      if (
        Array.isArray(body.Answer) &&
        body.Answer.some((a) => typeof a.data === 'string' && a.data.length > 0)
      ) {
        resolvedDns = true;
        break;
      }
      failures.push(
        `${resolver} ${body.Status === 3 ? 'NXDOMAIN' : 'DNS ' + String(body.Status ?? '?')}`,
      );
    } catch {
      failures.push(`${resolver} недоступен`);
    }
  }
  if (!resolvedDns) {
    return {
      ok: false,
      stage: 'dns',
      detail: `DNS не вернул A-запись (${failures.join(', ')})`,
    };
  }

  try {
    const hz = await fetchImpl(`${inviteUrl}/healthz`, { signal: AbortSignal.timeout(4_000) });
    if (hz.status === 200) {
      return { ok: true, stage: 'ok', detail: 'ok' };
    }
    return { ok: false, stage: 'http', detail: `GET /healthz вернул HTTP ${hz.status}` };
  } catch (err) {
    return {
      ok: false,
      stage: 'http',
      detail: `GET /healthz ошибка: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function checkDohAndHealthz(
  inviteUrl: string,
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response> = (u, i) => fetch(u, i),
): Promise<boolean> {
  const probe = await probePublicReadiness(inviteUrl, fetchImpl);
  return probe.ok;
}

export interface CloudflaredDependencies {
  localPort: number;
  guestToken: string;
  childrenFile?: string;
  onStatus: (status: TunnelStatusView) => void;
  whichCloudflared?: () => string | null;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  spawnFn?: typeof spawnManaged;
  onDiagnostic?: (data: Record<string, unknown>) => void;
  now?: () => number;
  schedule?: (callback: () => void | Promise<void>, delayMs: number) => () => void;
  initialDelayMs?: number;
}

interface TunnelRuntime {
  deps: CloudflaredDependencies;
  stopping: boolean;
  restarts: number;
  proc: ManagedProcess | null;
  cancelTimer?: () => void;
  cancelWarning?: () => void;
  lastFailure?: string;
  lastReadyUrl: string | null;
}

const WARMUP_MS = 180_000;
const REPLACE_MS = 300_000;

function setTimer(
  rt: TunnelRuntime,
  callback: () => void | Promise<void>,
  delay: number,
): () => void {
  if (rt.deps.schedule) return rt.deps.schedule(callback, delay);
  const timer = setTimeout(() => {
    void callback();
  }, delay);
  return () => {
    clearTimeout(timer);
  };
}

function schedule(rt: TunnelRuntime, callback: () => void | Promise<void>, delay: number): void {
  rt.cancelTimer?.();
  rt.cancelTimer = setTimer(rt, callback, delay);
}

// The local startup deadline spans all attempts, even if no URL ever arrives.
function warnIfPending(rt: TunnelRuntime): void {
  const reason = rt.lastFailure ?? 'ждём публикации адреса';
  rt.deps.onStatus({
    mode: 'tunnel',
    status: 'error',
    inviteUrl: null,
    errorReason: `Ссылка не готова за 180 с (${reason}). Продолжаем проверку в фоне.`,
    changedSinceStart: false,
  });
}

function watchWarmup(rt: TunnelRuntime, baseUrl: string, proc: ManagedProcess): void {
  const now = rt.deps.now ?? Date.now;
  const start = now();
  const stale = (): boolean => rt.stopping || rt.proc !== proc;
  let lastDetail = '';
  const check = async (): Promise<void> => {
    if (stale()) return;
    const probe = await probePublicReadiness(baseUrl, rt.deps.fetchImpl);
    if (stale()) return;
    const elapsedMs = now() - start;
    if (probe.detail !== lastDetail) {
      rt.deps.onDiagnostic?.({ baseUrl, elapsedMs, ...probe });
      lastDetail = probe.detail;
    }
    if (probe.ok) {
      rt.cancelWarning?.();
      const inviteUrl = baseUrl + '/#t=' + rt.deps.guestToken;
      const changedSinceStart = Boolean(rt.lastReadyUrl && rt.lastReadyUrl !== inviteUrl);
      rt.lastReadyUrl = inviteUrl;
      rt.deps.onStatus({ mode: 'tunnel', status: 'ready', inviteUrl, changedSinceStart });
      return;
    }
    rt.lastFailure = probe.detail;
    if (elapsedMs >= REPLACE_MS && rt.restarts < RESTART_BACKOFFS_MS.length) {
      rt.deps.onDiagnostic?.({ baseUrl, elapsedMs, reason: 'replace_unready_tunnel' });
      // The exit handler owns the restart budget and backoff.
      await proc.stop(2_000);
      return;
    }
    schedule(rt, check, elapsedMs >= WARMUP_MS ? 10_000 : 2_000);
  };
  // A lookup before publication can cache NXDOMAIN for a full minute.
  schedule(rt, check, rt.deps.initialDelayMs ?? 25_000);
}

function watchExit(rt: TunnelRuntime, proc: ManagedProcess): void {
  void proc.exited.then((info) => {
    if (rt.stopping || rt.proc !== proc) return;
    rt.proc = null;
    rt.cancelTimer?.();
    rt.deps.onDiagnostic?.({ reason: 'exit', ...info });
    if (rt.restarts >= RESTART_BACKOFFS_MS.length) {
      rt.cancelWarning?.();
      rt.deps.onStatus({
        mode: 'tunnel',
        status: 'error',
        inviteUrl: null,
        errorReason: `cloudflared завершился (${info.code ?? info.signal ?? 'unknown'}) после 3 перезапусков`,
        changedSinceStart: false,
      });
      return;
    }
    const backoff = RESTART_BACKOFFS_MS[rt.restarts] ?? 10_000;
    rt.restarts += 1;
    rt.deps.onStatus({
      mode: 'tunnel',
      status: 'checking',
      inviteUrl: null,
      errorReason: `Перезапуск туннеля через ${Math.round(backoff / 1000)} с...`,
      changedSinceStart: false,
    });
    schedule(
      rt,
      () => {
        launchCloudflared(rt);
      },
      backoff,
    );
  });
}

function launchCloudflared(rt: TunnelRuntime): void {
  if (rt.stopping) return;
  rt.lastFailure = undefined;
  const spawnImpl = rt.deps.spawnFn ?? spawnManaged;
  let capturedUrl: string | null = null;
  let stdoutTail = '';
  let stderrTail = '';

  const inspectChunk = (chunk: string, isStderr: boolean): void => {
    if (rt.stopping || rt.proc !== proc) return;
    for (const line of chunk.split(/\r?\n/)) {
      if (/ (?:ERR|WRN) |Registered tunnel connection|Retrying connection/.test(line)) {
        rt.deps.onDiagnostic?.({ message: line.slice(0, 1024) });
      }
    }
    if (capturedUrl) return;
    const prev = isStderr ? stderrTail : stdoutTail;
    const combined = `${prev}${chunk}`;
    const trimmed = combined.length > 512 ? combined.slice(-512) : combined;
    if (isStderr) stderrTail = trimmed;
    else stdoutTail = trimmed;
    const found = extractTryCloudflareUrl(combined);
    if (found) {
      capturedUrl = found;
      watchWarmup(rt, found, proc);
    }
  };

  rt.deps.onStatus({
    mode: 'tunnel',
    status: 'checking',
    inviteUrl: null,
    changedSinceStart: false,
  });

  const proc = spawnImpl({
    cmd: [
      'cloudflared',
      'tunnel',
      '--url',
      `http://127.0.0.1:${rt.deps.localPort}`,
      '--no-autoupdate',
    ],
    cwd: process.cwd(),
    kind: 'tunnel',
    childrenFile: rt.deps.childrenFile,
    onStdoutChunk: (chunk) => {
      inspectChunk(chunk, false);
    },
    onStderrChunk: (chunk) => {
      inspectChunk(chunk, true);
    },
  });
  rt.proc = proc;

  watchExit(rt, proc);
  schedule(
    rt,
    () => {
      if (rt.stopping || rt.proc !== proc || capturedUrl) return;
      rt.deps.onDiagnostic?.({ reason: 'missing_tunnel_url' });
      void proc.stop(2_000);
    },
    WARMUP_MS,
  );
}

export function createCloudflaredManager(deps: CloudflaredDependencies): TunnelManager {
  const which = deps.whichCloudflared ?? (() => Bun.which('cloudflared'));
  if (!which()) {
    throw new GeoError({
      code: 'GEO_CLOUDFLARED_MISSING',
      causeDetail: 'cloudflared binary not found in PATH',
    });
  }

  const rt: TunnelRuntime = {
    deps,
    stopping: false,
    restarts: 0,
    proc: null,
    lastReadyUrl: null,
  };

  return {
    start() {
      rt.stopping = false;
      rt.cancelWarning = setTimer(
        rt,
        () => {
          warnIfPending(rt);
        },
        WARMUP_MS,
      );
      launchCloudflared(rt);
    },
    async stop() {
      rt.stopping = true;
      rt.cancelWarning?.();
      rt.cancelTimer?.();
      if (rt.proc) {
        const p = rt.proc;
        rt.proc = null;
        await p.stop(2_000);
      }
    },
  };
}
