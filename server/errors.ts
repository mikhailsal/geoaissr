export type ErrorClass = 'usage' | 'environment' | 'dependency' | 'unexpected';
export type ExitCode = 1 | 2 | 3 | 70;

export interface ErrorRegistryEntry {
  code: ErrorCode;
  errorClass: ErrorClass;
  exitCode: ExitCode;
  whatTemplate: string;
  fixTemplate: string;
  docAnchor: string;
}

export const ERROR_CODES = [
  'GEO_INVALID_ARGS',
  'GEO_ENV_KEY_MISSING',
  'GEO_PORT_BUSY',
  'GEO_CLOUDFLARED_MISSING',
  'GEO_ALREADY_RUNNING',
  'GEO_STORAGE_INCOMPATIBLE',
  'GEO_STORAGE_RECOVERY_REQUIRED',
  'GEO_BACKUP_INVALID',
  'GEO_BACKUP_FAILED',
  'GEO_SETTINGS_UNREADABLE',
  'GEO_SETTINGS_NEWER',
  'GEO_QUOTA_UNREADABLE',
  'GEO_QUOTA_NEWER',
  'GEO_TUNNEL_NOT_READY',
  'GEO_GOOGLE_KEY_DENIED',
  'GEO_GOOGLE_QUOTA',
  'GEO_GOOGLE_UNREACHABLE',
  'GEO_HARNESS_NOT_LOGGED_IN',
  'GEO_HARNESS_HIDDEN',
  'GEO_QUOTA_CEILING',
  'GEO_BOT_JOURNAL_FIELD_MISSING',
  'GEO_BOT_BRIDGE_UNREACHABLE',
  'GEO_DETECTIVE_QUESTION_FORM',
  'GEO_DETECTIVE_PLACE_WORD',
  'GEO_DETECTIVE_CONTROL_MISSING',
  'GEO_CRASH',
  'GEO_EVAL_HARNESS_FAILED',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_REGISTRY: Record<ErrorCode, ErrorRegistryEntry> = {
  GEO_INVALID_ARGS: {
    code: 'GEO_INVALID_ARGS',
    errorClass: 'usage',
    exitCode: 1,
    whatTemplate: 'invalid command-line arguments',
    fixTemplate: 'check the flags and run the command again; it is safe to retry',
    docAnchor: 'docs/errors.md#GEO_INVALID_ARGS',
  },
  GEO_ENV_KEY_MISSING: {
    code: 'GEO_ENV_KEY_MISSING',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'missing Google API key in .env',
    fixTemplate:
      'copy .env.example to .env and set GOOGLE_MAPS_BROWSER_KEY and GOOGLE_MAPS_SERVER_KEY as described in the README under “How to get Google Maps Platform keys”',
    docAnchor: 'docs/errors.md#GEO_ENV_KEY_MISSING',
  },
  GEO_PORT_BUSY: {
    code: 'GEO_PORT_BUSY',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'another process is using this port',
    fixTemplate: 'free the port or choose another one: `bun run start --port 5175`',
    docAnchor: 'docs/errors.md#GEO_PORT_BUSY',
  },
  GEO_CLOUDFLARED_MISSING: {
    code: 'GEO_CLOUDFLARED_MISSING',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'cloudflared not found in PATH',
    fixTemplate: 'install cloudflared or run locally without a tunnel: `bun run start --no-tunnel`',
    docAnchor: 'docs/errors.md#GEO_CLOUDFLARED_MISSING',
  },
  GEO_ALREADY_RUNNING: {
    code: 'GEO_ALREADY_RUNNING',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'another server is already using this data directory',
    fixTemplate:
      'stop the running server or set GEOAISSR_DATA_DIR to a different directory; it is safe to retry',
    docAnchor: 'docs/errors.md#GEO_ALREADY_RUNNING',
  },
  GEO_STORAGE_INCOMPATIBLE: {
    code: 'GEO_STORAGE_INCOMPATIBLE',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'the data is incompatible with this build',
    fixTemplate:
      'check the versions and migration plan with `bun run storage -- plan --target <checkout>`',
    docAnchor: 'docs/errors.md#GEO_STORAGE_INCOMPATIBLE',
  },
  GEO_STORAGE_RECOVERY_REQUIRED: {
    code: 'GEO_STORAGE_RECOVERY_REQUIRED',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'storage recovery required',
    fixTemplate:
      'check both directories and the backups; for the first migration, run `bun run storage -- init`',
    docAnchor: 'docs/errors.md#GEO_STORAGE_RECOVERY_REQUIRED',
  },
  GEO_BACKUP_INVALID: {
    code: 'GEO_BACKUP_INVALID',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'backup verification failed',
    fixTemplate: 'select a verified backup with `bun run storage -- list`',
    docAnchor: 'docs/errors.md#GEO_BACKUP_INVALID',
  },
  GEO_BACKUP_FAILED: {
    code: 'GEO_BACKUP_FAILED',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'could not create a backup',
    fixTemplate:
      'stop the server, check disk space and permissions, then run `bun run storage -- backup`',
    docAnchor: 'docs/errors.md#GEO_BACKUP_FAILED',
  },
  GEO_SETTINGS_UNREADABLE: {
    code: 'GEO_SETTINGS_UNREADABLE',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'settings.json was corrupt and has been renamed with a .bad extension',
    fixTemplate: 'review the settings in the lobby; the game is using the defaults',
    docAnchor: 'docs/errors.md#GEO_SETTINGS_UNREADABLE',
  },
  GEO_SETTINGS_NEWER: {
    code: 'GEO_SETTINGS_NEWER',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'a newer version of geoaissr created settings.json',
    fixTemplate: 'update geoaissr (`git pull && bun install`) or use the default settings',
    docAnchor: 'docs/errors.md#GEO_SETTINGS_NEWER',
  },
  GEO_QUOTA_UNREADABLE: {
    code: 'GEO_QUOTA_UNREADABLE',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'quota.json was corrupt and has been renamed with a .bad extension',
    fixTemplate: 'check usage in Cloud Console and confirm the reset in the host lobby',
    docAnchor: 'docs/errors.md#GEO_QUOTA_UNREADABLE',
  },
  GEO_QUOTA_NEWER: {
    code: 'GEO_QUOTA_NEWER',
    errorClass: 'environment',
    exitCode: 2,
    whatTemplate: 'a newer version of geoaissr created quota.json',
    fixTemplate:
      'update geoaissr (`git pull && bun install && bun run start`); the file is unchanged',
    docAnchor: 'docs/errors.md#GEO_QUOTA_NEWER',
  },
  GEO_TUNNEL_NOT_READY: {
    code: 'GEO_TUNNEL_NOT_READY',
    errorClass: 'dependency',
    exitCode: 3,
    whatTemplate: 'the public tunnel URL did not respond in time',
    fixTemplate:
      'wait for the background tunnel check or verify the address passed to --public-url',
    docAnchor: 'docs/errors.md#GEO_TUNNEL_NOT_READY',
  },
  GEO_GOOGLE_KEY_DENIED: {
    code: 'GEO_GOOGLE_KEY_DENIED',
    errorClass: 'dependency',
    exitCode: 3,
    whatTemplate: 'Google rejected the server key (REQUEST_DENIED)',
    fixTemplate:
      'check the key, Street View Static API activation and billing in Cloud Console, then run `bun run doctor` again',
    docAnchor: 'docs/errors.md#GEO_GOOGLE_KEY_DENIED',
  },
  GEO_GOOGLE_QUOTA: {
    code: 'GEO_GOOGLE_QUOTA',
    errorClass: 'dependency',
    exitCode: 3,
    whatTemplate: 'Google Maps Platform quota exceeded (OVER_QUERY_LIMIT / 429)',
    fixTemplate:
      'check daily quotas in Cloud Console and current usage in quota.json; retry after the quota resets',
    docAnchor: 'docs/errors.md#GEO_GOOGLE_QUOTA',
  },
  GEO_GOOGLE_UNREACHABLE: {
    code: 'GEO_GOOGLE_UNREACHABLE',
    errorClass: 'dependency',
    exitCode: 3,
    whatTemplate:
      'Google Street View is unreachable: three consecutive requests failed to reach the service',
    fixTemplate:
      'check your internet connection and restart the round; it is safe to retry because these requests use no quota',
    docAnchor: 'docs/errors.md#GEO_GOOGLE_UNREACHABLE',
  },
  GEO_HARNESS_NOT_LOGGED_IN: {
    code: 'GEO_HARNESS_NOT_LOGGED_IN',
    errorClass: 'dependency',
    exitCode: 3,
    whatTemplate: 'no supported AI harness is signed in',
    fixTemplate: 'sign in to codex, claude or agy and run `bun run doctor` again',
    docAnchor: 'docs/errors.md#GEO_HARNESS_NOT_LOGGED_IN',
  },
  GEO_HARNESS_HIDDEN: {
    code: 'GEO_HARNESS_HIDDEN',
    errorClass: 'dependency',
    exitCode: 3,
    whatTemplate: 'the harness is unavailable or failed the S1 spike check',
    fixTemplate:
      'choose another harness in the lobby or check your sign-in status with `bun run doctor`',
    docAnchor: 'docs/errors.md#GEO_HARNESS_HIDDEN',
  },
  GEO_QUOTA_CEILING: {
    code: 'GEO_QUOTA_CEILING',
    errorClass: 'dependency',
    exitCode: 3,
    whatTemplate: 'the app has reached its monthly quota limit',
    fixTemplate:
      'reduce the number of rounds, bots or moves in the lobby and start the match again',
    docAnchor: 'docs/errors.md#GEO_QUOTA_CEILING',
  },
  GEO_BOT_JOURNAL_FIELD_MISSING: {
    code: 'GEO_BOT_JOURNAL_FIELD_MISSING',
    errorClass: 'usage',
    exitCode: 1,
    whatTemplate: 'a bot tool call is missing a required journal field',
    fixTemplate: 'the bot retries the call with the missing field; no host action is needed',
    docAnchor: 'docs/errors.md#GEO_BOT_JOURNAL_FIELD_MISSING',
  },
  GEO_BOT_BRIDGE_UNREACHABLE: {
    code: 'GEO_BOT_BRIDGE_UNREACHABLE',
    errorClass: 'environment',
    exitCode: 1,
    whatTemplate: 'the bot tool bridge could not reach the game server',
    fixTemplate:
      'the bot retries once before final_guess unless the turn may already have been charged; if this happens every round, restart `bun run start`',
    docAnchor: 'docs/errors.md#GEO_BOT_BRIDGE_UNREACHABLE',
  },
  GEO_DETECTIVE_QUESTION_FORM: {
    code: 'GEO_DETECTIVE_QUESTION_FORM',
    errorClass: 'usage',
    exitCode: 1,
    whatTemplate: 'the Detective brain sent the eyes a question instead of a topic to describe',
    fixTemplate:
      'the bot rephrases the topic without a question mark or an opening auxiliary or question word; no host action is needed',
    docAnchor: 'docs/errors.md#GEO_DETECTIVE_QUESTION_FORM',
  },
  GEO_DETECTIVE_PLACE_WORD: {
    code: 'GEO_DETECTIVE_PLACE_WORD',
    errorClass: 'usage',
    exitCode: 1,
    whatTemplate: 'the Detective brain sent the eyes a place name or demonym',
    fixTemplate:
      'the bot rephrases the request without place names or demonyms; no host action is needed',
    docAnchor: 'docs/errors.md#GEO_DETECTIVE_PLACE_WORD',
  },
  GEO_DETECTIVE_CONTROL_MISSING: {
    code: 'GEO_DETECTIVE_CONTROL_MISSING',
    errorClass: 'usage',
    exitCode: 1,
    whatTemplate: 'the Detective brain submitted a final guess without a control check',
    fixTemplate:
      'the bot requests a control check or repeats final_guess; no host action is needed',
    docAnchor: 'docs/errors.md#GEO_DETECTIVE_CONTROL_MISSING',
  },
  GEO_CRASH: {
    code: 'GEO_CRASH',
    errorClass: 'unexpected',
    exitCode: 70,
    whatTemplate: 'the server crashed unexpectedly',
    fixTemplate:
      'run `bun run start` again; the match was lost and the completed rounds were not saved',
    docAnchor: 'docs/errors.md#GEO_CRASH',
  },
  GEO_EVAL_HARNESS_FAILED: {
    code: 'GEO_EVAL_HARNESS_FAILED',
    errorClass: 'dependency',
    exitCode: 1,
    whatTemplate: 'eval:bots could not start the bot CLI',
    fixTemplate: 'check your environment with `bun run doctor`',
    docAnchor: 'docs/errors.md#GEO_EVAL_HARNESS_FAILED',
  },
};

export class GeoError extends Error {
  readonly code: ErrorCode;
  readonly causeDetail: string;
  readonly context: string;
  readonly whatOverride?: string;
  readonly fixOverride?: string;

  constructor(params: {
    code: ErrorCode;
    causeDetail: string;
    context?: string;
    what?: string;
    fix?: string;
  }) {
    const entry = ERROR_REGISTRY[params.code];
    super(params.what ?? entry.whatTemplate);
    this.name = 'GeoError';
    this.code = params.code;
    this.causeDetail = params.causeDetail;
    this.context = params.context ?? '';
    this.whatOverride = params.what;
    this.fixOverride = params.fix;
  }
}

export function maskToken(token: string): string {
  if (token.length <= 4) return '****';
  return `${token.slice(0, 4)}…`;
}

export function redactSecrets(
  input: string,
  knownSecrets: readonly string[] = [],
  knownTokens: readonly string[] = [],
): string {
  let out = input;
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  for (const token of knownTokens) {
    if (/^[0-9a-f]{32}$/i.test(token)) {
      // Only hex credentials become patterns; invitation tokens otherwise stay literal.
      const spelling = new RegExp(token.split('').join('[\\s-]*'), 'gi');
      out = out.replace(spelling, maskToken(token));
    } else if (token && token.length >= 8) {
      out = out.split(token).join(maskToken(token));
    }
  }
  out = out.replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
  out = out.replace(/(#t=)([^\s"']+)/gi, (_m, p1: string, tok: string) => `${p1}${maskToken(tok)}`);
  out = out.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]');
  return out;
}
