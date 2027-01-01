import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { formatCliError } from './cli/report-error.ts';
import appPackage from '../package.json';
import { ERROR_CODES, ERROR_REGISTRY, maskToken, redactSecrets } from './errors.ts';

test('every error code in ERROR_REGISTRY has a matching section in docs/errors.md', () => {
  const docsPath = path.resolve(import.meta.dir, '../docs/errors.md');
  const docs = readFileSync(docsPath, 'utf8');
  for (const code of ERROR_CODES) {
    expect(docs).toContain(`## ${code}`);
    expect(ERROR_REGISTRY[code].docAnchor).toBe(`docs/errors.md#${code}`);
  }
});

test('error registry templates never interpolate env key values or secrets', () => {
  for (const entry of Object.values(ERROR_REGISTRY)) {
    expect(entry.whatTemplate).not.toMatch(/\$\{.*KEY/i);
    expect(entry.fixTemplate).not.toMatch(/\$\{.*KEY/i);
    expect([1, 2, 3, 70]).toContain(entry.exitCode);
  }
});

test('maskToken and redactSecrets strip keys and shorten tokens to 4 chars', () => {
  expect(maskToken('abcdef1234567890')).toBe('abcd…');
  expect(maskToken('ab')).toBe('****');
  const secret = 'AIzaSyFakeSecretValue123456';
  const token = 'HostToken998877665544';
  const redacted = redactSecrets(
    `key=${secret} AIzaSyAnotherKey_9988776655 url=#t=${token}`,
    [secret],
    [token],
  );
  expect(redacted).not.toContain(secret);
  expect(redacted).not.toContain(token);
  expect(redacted).not.toContain('AIzaSyAnotherKey');
  expect(redacted).toContain('[REDACTED]');
  expect(redacted).toContain('Host…');
});

// protects=registered profile credentials are masked in every accepted display spelling;
// fails_when=uppercase, hyphens or whitespace bypass masking, or arbitrary tokens become regex;
// why_new=profile login accepts normalized codes absent from prior error-format coverage;
// seam=none; no_claim=registered fixture strings only, not a claim about unknown secrets.
test('redactSecrets masks normalized profile code variants and keeps literal invitation matching', () => {
  const code = 'abcdef0123456789abcdef0123456789';
  const grouped = code.match(/.{4}/g) ?? [];
  const variants = [
    code,
    code.toUpperCase(),
    grouped.join('-'),
    grouped.join(' \t-').toUpperCase(),
  ];
  const input = variants.map((value) => `profile=${value}`).join(' | ');
  const redacted = redactSecrets(input, [], [code]);
  expect(variants.some((value) => redacted.includes(value))).toBe(false);
  expect(redacted.match(/abcd…/g)?.length).toBe(variants.length);
  const literal = 'invite.[a-z]+(token)';
  expect(redactSecrets(`${literal} inviteZa-token`, [], [literal])).toBe('invi… inviteZa-token');
});

// Protects the published version in CLI diagnostics; fails when a stale constant
// differs from package.json. Exercises formatted output, not a live tunnel.
test('formatCliError snapshot for GEO_TUNNEL_NOT_READY matches contract', () => {
  const out = formatCliError({
    command: 'start',
    code: 'GEO_TUNNEL_NOT_READY',
    what: 'the public URL https://demo.trycloudflare.com did not respond within 60 s: DNS could not resolve the hostname',
    cause: 'both DNS over HTTPS resolvers (cloudflare-dns.com and dns.google) returned NXDOMAIN',
    context: 'cloudflared 2025.11.1; server running on localhost:5174, match not started',
    fix: 'stop the server (Ctrl+C) and run `bun run start` again; it is safe to retry without losing data',
  });
  expect(out).toBe(
    [
      'start: the public URL https://demo.trycloudflare.com did not respond within 60 s: DNS could not resolve the hostname (GEO_TUNNEL_NOT_READY)',
      '  cause: both DNS over HTTPS resolvers (cloudflare-dns.com and dns.google) returned NXDOMAIN',
      `  context: geoaissr ${appPackage.version}, bun ${Bun.version}; cloudflared 2025.11.1; server running on localhost:5174, match not started`,
      '  fix: stop the server (Ctrl+C) and run `bun run start` again; it is safe to retry without losing data (docs/errors.md#GEO_TUNNEL_NOT_READY)',
    ].join('\n'),
  );
});

test('formatCliError snapshot for GEO_GOOGLE_KEY_DENIED masks inline key', () => {
  const fakeKey = 'AIzaSyTestLeak9876543210';
  const out = formatCliError({
    command: 'doctor',
    code: 'GEO_GOOGLE_KEY_DENIED',
    cause: `Google returned REQUEST_DENIED for key=${fakeKey}`,
    knownSecrets: [fakeKey],
  });
  expect(out).not.toContain(fakeKey);
  expect(out).toContain(
    'doctor: Google rejected the server key (REQUEST_DENIED) (GEO_GOOGLE_KEY_DENIED)',
  );
  expect(out).toContain('  fix: ');
  expect(out).toContain('(docs/errors.md#GEO_GOOGLE_KEY_DENIED)');
});

test('formatCliError snapshot for GEO_ENV_KEY_MISSING uses registry templates', () => {
  const out = formatCliError({
    command: 'start',
    code: 'GEO_ENV_KEY_MISSING',
    cause: 'GOOGLE_MAPS_SERVER_KEY is missing from .env',
  });
  expect(out).toBe(
    [
      'start: missing Google API key in .env (GEO_ENV_KEY_MISSING)',
      '  cause: GOOGLE_MAPS_SERVER_KEY is missing from .env',
      `  context: geoaissr ${appPackage.version}, bun ${Bun.version}`,
      '  fix: copy .env.example to .env and set GOOGLE_MAPS_BROWSER_KEY and GOOGLE_MAPS_SERVER_KEY as described in the README under “How to get Google Maps Platform keys” (docs/errors.md#GEO_ENV_KEY_MISSING)',
    ].join('\n'),
  );
});
