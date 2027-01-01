import { parsePublicOrigin } from '../tunnel/public-host.ts';
import { GeoError } from '../errors.ts';

export interface StartCliOptions {
  rooms?: boolean;
  backupRoot?: string;
  stableBuild?: string;
  fake: boolean;
  noTunnel: boolean;
  noOpen: boolean;
  port: number;
  publicUrl: string | null;
}

const VALUE_FLAGS = new Set(['--port', '--public-url', '--backup-root', '--stable-build']);

/**
 * Flags that once set match settings for one start. They leaked into settings.json on the first
 * lobby save, and the host sets all of them in the lobby, so they are gone.
 */
const REMOVED_SETTING_FLAGS = new Set(['--rounds', '--map', '--region', '--duration', '--no-move']);

function parsePositiveInt(val: string, flag: string, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new GeoError({
      code: 'GEO_INVALID_ARGS',
      causeDetail: `${flag} requires an integer from ${min} to ${max} (got “${val}”)`,
    });
  }
  return n;
}

function parseDefaultPort(env: Record<string, string | undefined>): number {
  const raw = env.PORT?.trim();
  if (!raw) return 5174;
  return parsePositiveInt(raw, 'PORT', 1, 65535);
}

function applyValueFlag(opts: StartCliOptions, arg: string, val: string): void {
  if (arg === '--backup-root') opts.backupRoot = val;
  if (arg === '--stable-build') opts.stableBuild = val;
  if (arg === '--port') {
    opts.port = parsePositiveInt(val, '--port', 1, 65535);
    return;
  }
  if (arg === '--public-url') {
    opts.publicUrl = parsePublicOrigin(val);
  }
}

export function parseStartArgs(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
): StartCliOptions {
  const opts: StartCliOptions = {
    fake: false,
    noTunnel: false,
    noOpen: false,
    port: parseDefaultPort(env),
    publicUrl: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--') continue;
    if (arg === '--rooms') {
      opts.rooms = true;
    } else if (arg === '--fake') {
      opts.fake = true;
    } else if (arg === '--no-tunnel') {
      opts.noTunnel = true;
    } else if (arg === '--no-open') {
      opts.noOpen = true;
    } else if (REMOVED_SETTING_FLAGS.has(arg)) {
      throw new GeoError({
        code: 'GEO_INVALID_ARGS',
        causeDetail: `The ${arg} flag has been removed: the host sets the round count, map, region, round duration and movement in the lobby`,
      });
    } else if (VALUE_FLAGS.has(arg)) {
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) {
        throw new GeoError({
          code: 'GEO_INVALID_ARGS',
          causeDetail: `Missing value for ${arg}`,
        });
      }
      i += 1;
      applyValueFlag(opts, arg, val);
    } else {
      throw new GeoError({
        code: 'GEO_INVALID_ARGS',
        causeDetail: `Unknown command-line argument: “${arg}”`,
      });
    }
  }
  if (opts.noTunnel && opts.publicUrl) {
    throw new GeoError({
      code: 'GEO_INVALID_ARGS',
      causeDetail: 'Cannot combine --public-url and --no-tunnel: choose one mode',
      fix: 'remove --no-tunnel to check your own public URL or remove --public-url',
    });
  }
  return opts;
}

export function resolveGoogleEnvKeys(
  fakeMode: boolean,
  env: Record<string, string | undefined> = process.env,
): { browserKey: string | null; serverKey: string | null } {
  const browserKey = env.GOOGLE_MAPS_BROWSER_KEY?.trim() ?? '';
  const serverKey = env.GOOGLE_MAPS_SERVER_KEY?.trim() ?? '';
  if (fakeMode) {
    return { browserKey: browserKey || null, serverKey: serverKey || null };
  }
  const missing: string[] = [];
  if (!browserKey) missing.push('GOOGLE_MAPS_BROWSER_KEY');
  if (!serverKey) missing.push('GOOGLE_MAPS_SERVER_KEY');
  if (missing.length > 0) {
    throw new GeoError({
      code: 'GEO_ENV_KEY_MISSING',
      causeDetail: `Keys missing from .env or the environment: ${missing.join(', ')}`,
    });
  }
  return { browserKey, serverKey };
}

export async function assertPortAvailable(port: number): Promise<void> {
  if (port === 0) return;
  try {
    const srv = Bun.serve({
      hostname: '127.0.0.1',
      port,
      fetch: () => new Response('ok'),
    });
    await srv.stop(true);
  } catch (err) {
    throw new GeoError({
      code: 'GEO_PORT_BUSY',
      causeDetail: `Port 127.0.0.1:${port} is already in use (${err instanceof Error ? err.message : String(err)})`,
    });
  }
}
