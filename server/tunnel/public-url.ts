import type { TunnelStatusView } from '../../shared/protocol.ts';
import { probePublicReadiness } from './cloudflared.ts';

interface PublicUrlOptions {
  publicUrl: string;
  guestToken: string | null;
  isStopped: () => boolean;
  onStatus: (status: TunnelStatusView) => void;
  onDiagnostic?: (data: Record<string, unknown>) => void;
  onRecovered?: (status: TunnelStatusView) => void;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  scheduleRetry?: (retry: () => Promise<void>) => void;
}

function scheduleRetry(retry: () => Promise<void>): void {
  setTimeout(() => {
    void retry();
  }, 10_000).unref();
}

export async function waitPublicUrlReady(opts: PublicUrlOptions): Promise<TunnelStatusView> {
  const checking: TunnelStatusView = {
    mode: 'public_url',
    status: 'checking',
    inviteUrl: null,
    changedSinceStart: false,
  };
  opts.onStatus(checking);
  const ready: TunnelStatusView = {
    ...checking,
    status: 'ready',
    inviteUrl:
      opts.guestToken === null ? opts.publicUrl : opts.publicUrl + '/#t=' + opts.guestToken,
  };
  const now = opts.now ?? (() => performance.now());
  const deadline = now() + 60_000;
  const timeout = AbortSignal.timeout(60_000);
  let lastDetail = 'check timed out';
  const finished = (): boolean => opts.isStopped() || timeout.aborted || now() >= deadline;
  while (!finished()) {
    const probe = await probePublicReadiness(opts.publicUrl, opts.fetchImpl, 'custom', timeout);
    if (finished()) break;
    if (probe.ok) {
      opts.onStatus(ready);
      return ready;
    }
    lastDetail = probe.detail;
    await Bun.sleep(Math.min(2_000, Math.max(0, deadline - now())));
  }
  const warning: TunnelStatusView = {
    ...checking,
    status: 'error',
    errorReason: `The URL did not respond within 60 s (${lastDetail}). Checks will continue in the background.`,
  };
  opts.onStatus(warning);
  const schedule = opts.scheduleRetry ?? scheduleRetry;
  let lastResult = lastDetail;
  const retry = async (): Promise<void> => {
    if (opts.isStopped()) return;
    const probe = await probePublicReadiness(opts.publicUrl, opts.fetchImpl, 'custom');
    if (opts.isStopped()) return;
    if (probe.detail !== lastResult) {
      lastResult = probe.detail;
      opts.onDiagnostic?.({ ...probe });
    }
    if (!probe.ok) {
      schedule(retry);
      return;
    }
    opts.onStatus(ready);
    opts.onRecovered?.(ready);
  };
  if (!opts.isStopped()) schedule(retry);
  return warning;
}
