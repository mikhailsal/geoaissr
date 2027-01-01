import { parsePublicOrigin } from '../tunnel/public-host.ts';
import { existsSync } from 'node:fs';
import { loadHarnessVerified } from '../storage/harness-verified.ts';
import { buildQuotaSummaryForRoom, QUOTA_FREE_MONTHLY } from '../storage/quota.ts';
import { createConfiguredQuotaManager, formatQuotaUsageLine } from './quota.ts';
import { loadSettings } from '../storage/settings.ts';
import { takeApiEnv } from '../bots/api-catalog/index.ts';
import { loadCatalog } from '../bots/api-catalog/load.ts';
import { detectAllHarnesses } from '../bots/adapters/index.ts';
import type { CommandProbe } from '../bots/adapters/types.ts';
import { resolveAppPaths } from '../paths.ts';
import { redactSecrets } from '../errors.ts';
import type { HarnessCatalogEntry } from '../../shared/protocol.ts';
import type { HarnessId } from '../../shared/storage-schemas.ts';

export type DoctorLevel = 'required' | 'warning' | 'info';

export interface DoctorCheckItem {
  code: string;
  level: DoctorLevel;
  ok: boolean;
  what: string;
  fix: string;
  context: string;
}

export interface DoctorCliFlags {
  json: boolean;
  noTunnel: boolean;
  publicUrl: string | null;
}

export function parseDoctorArgs(argv: readonly string[]): DoctorCliFlags {
  const flags: DoctorCliFlags = { json: false, noTunnel: false, publicUrl: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] ?? '';
    if (a === '--') continue;
    if (a === '--json') {
      flags.json = true;
    } else if (a === '--no-tunnel') {
      flags.noTunnel = true;
    } else if (a === '--public-url') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('--public-url requires a URL (https://...)');
      }
      i += 1;
      flags.publicUrl = parsePublicOrigin(next);
    } else {
      throw new Error(`Unknown doctor flag: ${a}`);
    }
  }
  if (flags.noTunnel && flags.publicUrl) {
    throw new Error('Cannot combine --no-tunnel and --public-url');
  }
  return flags;
}

export function classifyMapsJsErrorCode(errorCode: string): string {
  const clean = errorCode.trim();
  const map: Record<string, string> = {
    RefererNotAllowedMapError:
      'In Cloud Console -> Credentials, add *.trycloudflare.com/*, http://localhost:*/* and the address from --public-url to the HTTP referrers for the browser key.',
    ApiNotActivatedMapError:
      'Enable the Maps JavaScript API in Google Cloud Console -> APIs & Services -> Library.',
    InvalidKeyMapError:
      'Check GOOGLE_MAPS_BROWSER_KEY in .env. The key is invalid or contains an extra space.',
    BillingNotEnabledMapError:
      'Enable billing in Google Cloud Console -> Billing. The free allowance requires a payment card on file.',
    OverQuotaMapError:
      'Daily or monthly Maps JavaScript API quota exceeded. Check Cloud Console -> Quotas.',
  };
  return (
    map[clean] ??
    `Google Maps JS error (${clean || 'unknown'}): check GOOGLE_MAPS_BROWSER_KEY, Maps JavaScript API activation, billing and the referrer list in Cloud Console.`
  );
}

export function interpretMetadataProbeResponse(
  statusText: string,
  errorMessage: string | undefined,
  serverKey: string,
): { ok: boolean; code: string; what: string; fix: string } {
  const safeErr = redactSecrets(errorMessage ?? '', [serverKey]);
  if (statusText === 'OK' || statusText === 'ZERO_RESULTS') {
    return {
      ok: true,
      code: 'GOOGLE_SERVER_KEY_OK',
      what: `Google server key passed the metadata check (${statusText})`,
      fix: '',
    };
  }
  if (statusText === 'OVER_QUERY_LIMIT') {
    return {
      ok: false,
      code: 'GEO_GOOGLE_QUOTA',
      what: `The server key has reached its quota (OVER_QUERY_LIMIT${safeErr ? `: ${safeErr}` : ''})`,
      fix: 'Check the daily Street View Static API quota in Cloud Console -> Quotas (recommended: 500 requests/day).',
    };
  }
  const lower = safeErr.toLowerCase();
  if (lower.includes('not activated') || lower.includes('not authorized')) {
    return {
      ok: false,
      code: 'GEO_GOOGLE_KEY_DENIED',
      what: `Street View Static API is not enabled (${safeErr})`,
      fix: 'Enable Street View Static API in Cloud Console -> APIs & Services -> Library, then run `bun run doctor` again.',
    };
  }
  if (lower.includes('billing')) {
    return {
      ok: false,
      code: 'GEO_GOOGLE_KEY_DENIED',
      what: `Billing is not enabled in Cloud Console (${safeErr})`,
      fix: 'Link a billing account in Cloud Console -> Billing. The free allowance of 10,000 requests/month requires billing.',
    };
  }
  if (lower.includes('expired') || lower.includes('invalid')) {
    return {
      ok: false,
      code: 'GEO_GOOGLE_KEY_DENIED',
      what: `Invalid Google server key (${safeErr})`,
      fix: 'Check GOOGLE_MAPS_SERVER_KEY in .env (no quotes or extra spaces) or create a new key.',
    };
  }
  if (lower.includes('referer') || lower.includes('restriction') || lower.includes('ip')) {
    return {
      ok: false,
      code: 'GEO_GOOGLE_KEY_DENIED',
      what: `Server key restrictions block the request (${safeErr})`,
      fix: 'Restrict the server key to Street View Static API only and remove the HTTP referrer restriction.',
    };
  }
  return {
    ok: false,
    code: 'GEO_GOOGLE_KEY_DENIED',
    what: `Server key rejected (${statusText || 'REQUEST_DENIED'}${safeErr ? `: ${safeErr}` : ''})`,
    fix: 'Check in order: 1) you copied the entire key, 2) Street View Static API is enabled, 3) billing is active, 4) the API restriction allows Street View Static API.',
  };
}

export interface DoctorDependencies {
  env?: Record<string, string | undefined>;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  probe?: CommandProbe;
  which?: (bin: string) => string | null;
  bunVersion?: string;
}

function checkBunAndKeys(
  flags: DoctorCliFlags,
  env: Record<string, string | undefined>,
  bunVersion: string,
): DoctorCheckItem[] {
  const checks: DoctorCheckItem[] = [];
  const [maj, min, patch] = bunVersion.split('.').map((p) => Number.parseInt(p, 10));
  const bunOk =
    (maj ?? 0) > 1 ||
    ((maj ?? 0) === 1 && ((min ?? 0) > 4 || ((min ?? 0) === 4 && (patch ?? 0) >= 2)));
  checks.push({
    code: 'BUN_VERSION',
    level: 'required',
    ok: bunOk,
    what: `Bun ${bunVersion}`,
    fix: bunOk ? '' : 'Upgrade to Bun 1.4.2 or later (`curl -fsSL https://bun.sh/install | bash`)',
    context: `required>=1.4.2, current=${bunVersion}`,
  });

  const browserKey = env.GOOGLE_MAPS_BROWSER_KEY?.trim() ?? '';
  const serverKey = env.GOOGLE_MAPS_SERVER_KEY?.trim() ?? '';
  checks.push({
    code: 'GEO_ENV_KEY_MISSING',
    level: 'required',
    ok: Boolean(browserKey && serverKey),
    what:
      browserKey && serverKey
        ? 'Google keys are set in the environment or .env'
        : 'Missing GOOGLE_MAPS_BROWSER_KEY or GOOGLE_MAPS_SERVER_KEY',
    fix:
      browserKey && serverKey
        ? ''
        : 'Copy .env.example to .env and set both keys as described in the README under “How to get Google Maps Platform keys”',
    context: `browserKey=${browserKey ? 'set' : 'missing'}, serverKey=${serverKey ? 'set' : 'missing'}`,
  });

  const refRule = flags.publicUrl
    ? `${flags.publicUrl}/*`
    : '*.trycloudflare.com/* and http://localhost:*/*';
  checks.push({
    code: 'BROWSER_KEY_GUIDANCE',
    level: 'info',
    ok: true,
    what: `Browser key referrer restriction: ${refRule}`,
    fix: `Cloud Console -> Credentials -> browser key -> HTTP referrers: add ${refRule}; daily limits: Maps JS 500/day, Dynamic Pano 250/day, Static 500/day`,
    context: `monthlyFree: static=${QUOTA_FREE_MONTHLY.staticRequests}, pano=${QUOTA_FREE_MONTHLY.panoLoads}, map=${QUOTA_FREE_MONTHLY.mapLoads}`,
  });
  return checks;
}

async function checkServerKeyLive(
  serverKey: string,
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<DoctorCheckItem> {
  if (!serverKey) {
    return {
      code: 'GEO_GOOGLE_KEY_DENIED',
      level: 'required',
      ok: false,
      what: 'Skipped server key check (key not set)',
      fix: 'Set GOOGLE_MAPS_SERVER_KEY in .env',
      context: 'metadata=skipped',
    };
  }
  const url = `https://maps.googleapis.com/maps/api/streetview/metadata?location=55.7558,37.6173&key=${encodeURIComponent(serverKey)}`;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(6_000) });
    const data = (await res.json()) as { status?: string; error_message?: string };
    const interpreted = interpretMetadataProbeResponse(
      data.status ?? `HTTP_${res.status}`,
      data.error_message,
      serverKey,
    );
    return {
      code: interpreted.code,
      level: 'required',
      ok: interpreted.ok,
      what: interpreted.what,
      fix: interpreted.fix,
      context: `httpStatus=${res.status}, apiStatus=${data.status ?? 'unknown'}`,
    };
  } catch (err) {
    const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err), [serverKey]);
    return {
      code: 'GEO_GOOGLE_KEY_DENIED',
      level: 'required',
      ok: false,
      what: `Network error while checking the server key (${safeMsg})`,
      fix: 'Check that maps.googleapis.com is reachable and run `bun run doctor` again',
      context: 'network_error',
    };
  }
}

function readHarnessVersion(probe: CommandProbe | undefined, id: HarnessId): string | null {
  if (probe) {
    const r = probe(id, ['--version'], 4_000);
    if (r.found && r.status === 0) return r.stdout.trim().split(/\r?\n/)[0] ?? null;
    return null;
  }
  const res = Bun.spawnSync([id, '--version'], { stdout: 'pipe', stderr: 'ignore' });
  if (res.exitCode !== 0) return null;
  return new TextDecoder().decode(res.stdout).trim().split(/\r?\n/)[0] ?? null;
}

function checkHarnesses(
  harnesses: readonly HarnessCatalogEntry[],
  verifiedFile: string,
  probe?: CommandProbe,
): DoctorCheckItem[] {
  const verified = loadHarnessVerified(verifiedFile).harnesses;
  const anyOk = harnesses.some((h) => h.available);
  const items: DoctorCheckItem[] = [
    {
      code: 'GEO_HARNESS_NOT_LOGGED_IN',
      level: 'required',
      ok: anyOk,
      what: anyOk
        ? `Available AI harnesses: ${harnesses
            .filter((h) => h.available)
            .map((h) => h.id)
            .join(', ')}`
        : 'No AI harnesses available',
      fix: anyOk
        ? ''
        : 'Configure the API or sign in to at least one CLI: `claude auth login`, `codex login` or `agy`',
      context: `available=${harnesses.filter((h) => h.available).length}/${harnesses.length}`,
    },
  ];
  for (const h of harnesses) {
    if (h.id === 'api') continue;
    const curVer = h.available ? readHarnessVersion(probe, h.id) : null;
    const prevVer = verified[h.id]?.cliVersion;
    const mismatch = Boolean(curVer && prevVer && curVer !== prevVer);
    const privacyNote = h.readsOwnerFiles ? '; reads owner files' : '';
    const modelsNote = `models: ${h.models.slice(0, 4).join(', ')}`;
    items.push({
      code: `HARNESS_${h.id.toUpperCase()}`,
      level: 'warning',
      ok: h.available && !mismatch,
      what: h.available
        ? `${h.id}: ready (${curVer ?? 'version unknown'}${privacyNote}, ${modelsNote})${mismatch ? ` — differs from verified version ${prevVer}` : ''}`
        : `${h.id}: ${h.reason ?? 'unavailable'}`,
      fix: !h.available
        ? (h.fixCommand ?? `Install or sign in to ${h.id}`)
        : mismatch
          ? 'Run `bun run test:harness` after upgrading the CLI'
          : '',
      context: `available=${h.available}, readsOwnerFiles=${h.readsOwnerFiles}`,
    });
  }
  return items;
}

export function pickDoctorExitCode(checks: readonly DoctorCheckItem[]): 0 | 2 | 3 {
  const failed = checks.filter((c) => c.level === 'required' && !c.ok);
  if (failed.length === 0) return 0;
  const envCodes = new Set([
    'BUN_VERSION',
    'GEO_ENV_KEY_MISSING',
    'GEO_CLOUDFLARED_MISSING',
    'GEO_QUOTA_NEWER',
  ]);
  return failed.some((c) => envCodes.has(c.code)) ? 2 : 3;
}

function isPlaywrightInstalled(env: Record<string, string | undefined>): boolean {
  const cacheDir = env.PLAYWRIGHT_BROWSERS_PATH || `${env.HOME ?? ''}/.cache/ms-playwright`;
  return Boolean(cacheDir && existsSync(cacheDir));
}

function checkDevTools(
  env: Record<string, string | undefined>,
  which: (b: string) => string | null,
): DoctorCheckItem[] {
  const sc = which('shellcheck');
  const pwOk = isPlaywrightInstalled(env);
  return [
    {
      code: 'DEV_SHELLCHECK',
      level: 'warning',
      ok: Boolean(sc),
      what: sc ? `Found shellcheck (${sc})` : 'shellcheck not found (only needed for development)',
      fix: sc ? '' : 'For development: `sudo apt install shellcheck` or `brew install shellcheck`',
      context: 'devOnly=true',
    },
    {
      code: 'DEV_PLAYWRIGHT',
      level: 'warning',
      ok: pwOk,
      what: pwOk
        ? 'Found Playwright browsers'
        : 'Playwright browsers not found (only needed for E2E tests)',
      fix: pwOk ? '' : 'For development: `bunx playwright install chromium`',
      context: 'devOnly=true',
    },
  ];
}

function checkStorageAndDevTools(
  env: Record<string, string | undefined>,
  which: (b: string) => string | null,
  flags: DoctorCliFlags,
): DoctorCheckItem[] {
  const paths = resolveAppPaths(env);
  const items: DoctorCheckItem[] = [];
  const cfPath = which('cloudflared');
  const skipTunnel = flags.noTunnel || Boolean(flags.publicUrl);
  items.push({
    code: 'GEO_CLOUDFLARED_MISSING',
    level: 'required',
    ok: skipTunnel || Boolean(cfPath),
    what: skipTunnel
      ? 'cloudflared (skipped because of --no-tunnel or --public-url)'
      : cfPath
        ? `Found cloudflared (${cfPath})`
        : 'cloudflared not found in PATH',
    fix:
      skipTunnel || cfPath
        ? ''
        : 'Install cloudflared or start with `--no-tunnel` or `--public-url`',
    context: `path=${cfPath ?? 'missing'}`,
  });

  const sOutcome = loadSettings(paths.settingsFile);
  // A file of an older version is read in full; the game rewrites it at the next save.
  const settingsOk = ['ok', 'missing', 'migrated'].includes(sOutcome.status);
  items.push({
    code: 'SETTINGS_STATUS',
    level: 'warning',
    ok: settingsOk,
    what: settingsOk
      ? `Settings: OK (${paths.settingsFile})`
      : `Settings (${sOutcome.status}): using defaults`,
    fix: sOutcome.status === 'newer_version' ? 'Update geoaissr (`git pull && bun install`)' : '',
    context: `status=${sOutcome.status}`,
  });

  try {
    const qm = createConfiguredQuotaManager(paths, sOutcome.value);
    const q = qm.getState();
    items.push({
      code: 'QUOTA_STATUS',
      level: 'warning',
      ok: !qm.needsResetConfirm(),
      what: `Quota for ${q.month} (UTC): ${formatQuotaUsageLine(buildQuotaSummaryForRoom(qm))}`,
      fix: qm.needsResetConfirm() ? 'Confirm the quota counter reset in the host lobby' : '',
      context: `resetNeeded=${qm.needsResetConfirm()}`,
    });
  } catch (err) {
    items.push({
      code: 'GEO_QUOTA_NEWER',
      level: 'required',
      ok: false,
      what: err instanceof Error ? err.message : 'Could not read quota.json',
      fix: 'Update geoaissr to a newer version',
      context: 'quota=error',
    });
  }

  return [...items, ...checkDevTools(env, which)];
}

export async function runDoctorChecks(
  flags: DoctorCliFlags,
  deps: DoctorDependencies = {},
): Promise<{ ok: boolean; checks: DoctorCheckItem[] }> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? ((u, i) => fetch(u, i));
  const which = deps.which ?? ((b) => Bun.which(b));
  const paths = resolveAppPaths(env);

  const checks: DoctorCheckItem[] = [
    ...checkBunAndKeys(flags, env, deps.bunVersion ?? Bun.version),
  ];
  const serverKey = env.GOOGLE_MAPS_SERVER_KEY?.trim() ?? '';
  checks.push(await checkServerKeyLive(serverKey, fetchImpl));
  checks.push(...checkStorageAndDevTools(env, which, flags));

  const harnesses = detectAllHarnesses(deps.probe);
  const api = await loadCatalog({ env, fetchImpl }, true);
  if (api) {
    const { entry } = api;
    harnesses.push(entry);
    checks.push({
      code: 'API_CATALOG',
      level: 'required',
      ok: entry.available,
      what: entry.available
        ? `API: catalog loaded, models available: ${entry.models.length}. Generation access has not been tested.`
        : `API: ${entry.reason ?? 'catalog unavailable'}`,
      fix: entry.available
        ? 'Click “Check vision” for the selected model before playing.'
        : 'Check the local API settings and key permissions.',
      context: `models=${entry.models.length}`,
    });
  }
  checks.push(...checkHarnesses(harnesses, paths.harnessVerifiedFile, deps.probe));

  const ok = checks.every((c) => c.level !== 'required' || c.ok);
  return { ok, checks };
}

function printHumanReport(checks: readonly DoctorCheckItem[], ok: boolean): void {
  for (const c of checks) {
    const mark = c.ok ? '[OK]' : c.level === 'required' ? '[FAIL]' : '[WARN]';
    console.log(`${mark} ${c.what}`);
    if (c.fix) console.log(`       -> ${c.fix}`);
  }
  console.log(ok ? '\ndoctor: all required checks passed.' : '\ndoctor: critical issues found.');
}

async function main(): Promise<void> {
  let flags: DoctorCliFlags;
  try {
    flags = parseDoctorArgs(Bun.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
  const env = { ...process.env };
  takeApiEnv(process.env);
  const result = await runDoctorChecks(flags, { env });
  if (flags.json) {
    console.log(JSON.stringify(result.checks, null, 2));
  } else {
    printHumanReport(result.checks, result.ok);
  }
  process.exit(pickDoctorExitCode(result.checks));
}

if (import.meta.main) {
  await main();
}
