import { isLocalHost } from './public-host.ts';
import { isIPv4, isIPv6 } from 'node:net';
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

interface DnsAnswer {
  Status?: number;
  Answer?: Array<{ type?: number; data?: string }>;
}

function hasAddress(body: DnsAnswer, ipv6: boolean): boolean {
  const type = ipv6 ? 28 : 1;
  const valid = ipv6 ? isIPv6 : isIPv4;
  return (
    (body.Status === undefined || body.Status === 0) &&
    Array.isArray(body.Answer) &&
    body.Answer.some(
      (a) =>
        (a.type === undefined || a.type === type) &&
        typeof a.data === 'string' &&
        valid(a.data) &&
        !isLocalHost(a.data),
    )
  );
}

function resolverUrls(inviteUrl: string, quickTunnel: boolean): string[] {
  const hostname = new URL(inviteUrl).hostname;
  if (isIPv4(hostname) || isIPv6(hostname.slice(1, -1))) return [];
  const host = encodeURIComponent(hostname);
  // A custom reverse proxy may publish only AAAA, including through a CNAME.
  const types = quickTunnel ? ['A'] : ['A', 'AAAA'];
  return types.flatMap((type) => [
    `https://cloudflare-dns.com/dns-query?name=${host}&type=${type}`,
    `https://dns.google/resolve?name=${host}&type=${type}`,
  ]);
}

async function validHealthResponse(response: Response, requireJson: boolean): Promise<boolean> {
  const reader = response.body?.getReader();
  if (!reader) return false;
  const buffer = new Uint8Array(4096);
  let size = 0;
  let chunk = await reader.read();
  while (!chunk.done) {
    if (size + chunk.value.length > buffer.length) {
      await reader.cancel();
      return false;
    }
    buffer.set(chunk.value, size);
    size += chunk.value.length;
    chunk = await reader.read();
  }
  const text = new TextDecoder().decode(buffer.subarray(0, size)).trim();
  if (!requireJson && text.toLowerCase() === 'ok') return true;
  try {
    const body: unknown = JSON.parse(text);
    return typeof body === 'object' && body !== null && 'ok' in body && body.ok === true;
  } catch {
    return false;
  }
}

export async function probePublicReadiness(
  inviteUrl: string,
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response> = (u, i) => fetch(u, i),
  mode: boolean | 'custom' = false,
  deadline?: AbortSignal,
): Promise<PublicReadinessProbe> {
  const requestSignal = (): AbortSignal => {
    const limit = AbortSignal.timeout(4_000);
    return deadline ? AbortSignal.any([deadline, limit]) : limit;
  };
  if (isLocalHost(new URL(inviteUrl).hostname))
    return { ok: false, stage: 'dns', detail: 'Адрес недоступен гостям' };
  const dohEndpoints = resolverUrls(inviteUrl, mode === true);
  const failures: string[] = [];
  let resolvedDns = dohEndpoints.length === 0;
  let negativeAnswer = false;
  for (const endpoint of dohEndpoints) {
    if (deadline?.aborted) return { ok: false, stage: 'dns', detail: 'Время проверки DNS истекло' };
    const ipv6 = endpoint.endsWith('type=AAAA');
    const resolver = new URL(endpoint).hostname + (ipv6 ? ' AAAA' : '');
    try {
      const res = await fetchImpl(endpoint, {
        headers: { accept: 'application/dns-json' },
        signal: requestSignal(),
      });
      if (!res.ok) {
        failures.push(`${resolver} HTTP ${res.status}`);
        continue;
      }
      const body = (await res.json()) as DnsAnswer;
      if (hasAddress(body, ipv6)) {
        resolvedDns = true;
        break;
      }
      // A DNS error such as SERVFAIL is still a reply from a reachable resolver.
      if (typeof body.Status === 'number' || Array.isArray(body.Answer)) negativeAnswer = true;
      failures.push(
        `${resolver} ${body.Status === 3 ? 'NXDOMAIN' : 'DNS ' + String(body.Status ?? '?')}`,
      );
    } catch {
      failures.push(`${resolver} недоступен`);
    }
  }
  if (!resolvedDns && (mode === false || negativeAnswer)) {
    return {
      ok: false,
      stage: 'dns',
      detail: `DNS не вернул адрес (${failures.join(', ')})`,
    };
  }

  // A network can block both DoH services while ordinary DNS still works.
  const context = failures.length === 0 ? '' : ' (' + failures.join(', ') + ')';
  try {
    const hz = await fetchImpl(`${inviteUrl}/healthz`, {
      signal: requestSignal(),
      redirect: 'error',
    });
    if (hz.status !== 200) {
      return {
        ok: false,
        stage: 'http',
        detail: `GET /healthz вернул HTTP ${hz.status}${context}`,
      };
    }
    if (!(await validHealthResponse(hz, mode === true || !resolvedDns))) {
      return { ok: false, stage: 'http', detail: `GET /healthz вернул неверный ответ${context}` };
    }
    return { ok: true, stage: 'ok', detail: 'ok' + context };
  } catch (err) {
    return {
      ok: false,
      stage: 'http',
      detail: `GET /healthz ошибка: ${err instanceof Error ? err.message : String(err)}${context}`,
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
  rt.cancelWarning = undefined;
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
  const now = rt.deps.now ?? (() => performance.now());
  const start = now();
  const stale = (): boolean => rt.stopping || rt.proc !== proc;
  let lastDetail = '';
  const check = async (): Promise<void> => {
    if (stale()) return;
    const probe = await probePublicReadiness(baseUrl, rt.deps.fetchImpl, true);
    if (stale()) return;
    const elapsedMs = now() - start;
    if (probe.detail !== lastDetail) {
      rt.deps.onDiagnostic?.({ baseUrl, elapsedMs, ...probe });
      lastDetail = probe.detail;
    }
    if (probe.ok) {
      rt.cancelWarning?.();
      rt.cancelWarning = undefined;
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
  const delay = rt.deps.initialDelayMs ?? 25_000;
  if (delay === 0) {
    rt.cancelTimer?.();
    void check();
  } else schedule(rt, check, delay);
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
        errorReason: `cloudflared завершился (${info.code ?? info.signal ?? 'unknown'}) после 3 перезапусков. Попытки исчерпаны. Запустите сервер заново.`,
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

function connectorLines(rt: TunnelRuntime) {
  let pending = '';
  let nextWindow = 0;
  let emitted = 0;
  let suppressed = 0;
  const now = rt.deps.now ?? (() => performance.now());
  return (chunk: string): void => {
    const lines = (pending + chunk).split(/\r?\n/);
    pending = lines.pop()?.slice(0, 1024) ?? '';
    for (const line of lines) {
      if (/ (?:ERR|WRN) |Registered tunnel connection|Retrying connection/.test(line)) {
        const time = now();
        if (time >= nextWindow) {
          emitted = 0;
          nextWindow = time + 60_000;
        }
        if (emitted >= 10) {
          suppressed++;
          continue;
        }
        emitted++;
        const message = line.slice(0, 1024);
        rt.deps.onDiagnostic?.(suppressed ? { message, suppressed } : { message });
        suppressed = 0;
      }
    }
  };
}

function armWarning(rt: TunnelRuntime): void {
  if (!rt.cancelWarning) {
    rt.cancelWarning = setTimer(
      rt,
      () => {
        warnIfPending(rt);
      },
      WARMUP_MS,
    );
  }
}

function launchCloudflared(rt: TunnelRuntime): void {
  if (rt.stopping) return;
  armWarning(rt);
  rt.lastFailure = undefined;
  const spawnImpl = rt.deps.spawnFn ?? spawnManaged;
  let capturedUrl: string | null = null;
  let stdoutTail = '';
  let stderrTail = '';
  const logStdout = connectorLines(rt);
  const logStderr = connectorLines(rt);

  let drained = false;
  const inspectChunk = (chunk: string, isStderr: boolean): void => {
    if (rt.stopping || drained) return;
    if (isStderr) logStderr(chunk);
    else logStdout(chunk);
    if (capturedUrl || rt.proc !== proc) return;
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

  void (proc.drained ?? proc.exited).then(() => {
    drained = true;
    if (rt.stopping) return;
    logStdout('\n');
    logStderr('\n');
  });
  watchExit(rt, proc);
  schedule(
    rt,
    () => {
      if (rt.stopping || rt.proc !== proc || capturedUrl) return;
      rt.deps.onDiagnostic?.({ reason: 'missing_tunnel_url' });
      if (rt.restarts < RESTART_BACKOFFS_MS.length) void proc.stop(2_000);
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
      if (rt.stopping) {
        rt.restarts = 0;
        rt.lastReadyUrl = null;
      }
      rt.stopping = false;
      launchCloudflared(rt);
    },
    async stop() {
      rt.stopping = true;
      rt.cancelWarning?.();
      rt.cancelWarning = undefined;
      rt.cancelTimer?.();
      if (rt.proc) {
        const p = rt.proc;
        rt.proc = null;
        await p.stop(2_000);
      }
    },
  };
}
