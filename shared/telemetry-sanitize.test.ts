import { expect, test } from 'bun:test';
import { cleanTelemetryStack, cleanTelemetryText } from './telemetry-sanitize.ts';

test('preserves useful renderer, setup, version and diagnostic labels', () => {
  for (const [label, max] of [
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 (0x00002704) Direct3D11 vs_5_0 ps_5_0, D3D11)', 160],
    ['Mesa Intel(R) UHD Graphics 620 (KBL GT2)', 160],
    ['Саша', 20],
    ['Алёна-7', 20],
    ['Firefox 143.0', 80],
    ['Chrome 145.0.0.0', 80],
    ['Chrome 130.0.6723.58', 80],
    ['Windows 11', 80],
    ['0.7.20', 40],
    ['0.7.21', 40],
    ['TypeError: Cannot read properties of undefined', 200],
    ['WebGL context lost', 200],
  ] as const) {
    let value: string = label;
    for (let pass = 0; pass < 3; pass++) {
      value = cleanTelemetryText(value, max);
      expect(value).toBe(label);
    }
  }
});

test('limits name and browser exceptions to their intended fields', () => {
  expect(cleanTelemetryText('Саша@example.org', 20)).toBe('[redacted]');
  expect(cleanTelemetryText('Саша token=abc', 20)).toBe('Саша [redacted]');
  expect(cleanTelemetryText('Error: Саша', 200)).toBe('Error: [redacted]');
  expect(cleanTelemetryText('Саша', 80)).toBe('[redacted]');
  expect(cleanTelemetryText('145.0.0.0', 80)).toBe('[redacted]');
  expect(cleanTelemetryText('Chrome 127.0.0.1', 80)).toBe('Chrome [redacted]');
  expect(cleanTelemetryText('Chrome 145.0.0.0', 160)).toBe('Chrome [redacted]');
  expect(cleanTelemetryText('Chrome 145.0.0.0 token=abc', 80)).toBe('Chrome [redacted]');
});

test('drops credentials including multiword values, email local parts, URLs and controls before truncation', () => {
  for (const detail of [
    'https://victim.test/route?a=private#fragment',
    '//victim.test/path',
    'victim@domain.test',
    'Authorization: Bearer victim has spaces',
    'api_key=victim has spaces',
    'password: victim has spaces',
    '{"sessionId":"victim has spaces"}',
    'Cookie: sid=victim has spaces',
    'userId victim has spaces',
    'data:text/plain,victim',
    'Mozilla/5.0 (victim)',
    'C:\\Users\\victim',
    '\u001b]8;;victim\u0007',
    '\u202evictim',
    'victim/path',
    'victim?query',
  ]) {
    for (const max of [40, 80, 160, 200]) {
      const result = cleanTelemetryText(`Error ${detail}`, max);
      expect(result).toBe('Error [redacted]');
      expect(cleanTelemetryText(result, max)).toBe(result);
    }
  }
});

test('removes opaque identifiers and network addresses', () => {
  for (const id of [
    '9fb2af6c-8439-4bae-847b-f2cf873ac922',
    '0123456789abcdef',
    '192.168.1.10',
    '2001:db8::1',
    'ghp_abcdefghijk',
    'eyJhbGciOiJIUzI1NiJ9.e30.signature',
  ]) {
    expect(cleanTelemetryText(id, 80)).toBe('[redacted]');
  }
});

test('summarizes errors without copying arbitrary words or quoted user input', () => {
  expect(cleanTelemetryText('Error: Alice played London', 200)).toBe('Error: [redacted]');
  expect(
    cleanTelemetryText("TypeError: Cannot read properties of null (reading 'myName')", 200),
  ).toBe('TypeError: Cannot read properties of null (reading [redacted]');
  expect(cleanTelemetryText('failed '.repeat(5000), 200).length).toBeLessThanOrEqual(200);
  expect(cleanTelemetryText('failed', 0)).toBe('');
});

test('keeps only Chromium and Firefox frames without paths, origins, message or query data', () => {
  const raw = [
    'TypeError: Alice at home',
    '    at async Orbit.draw (https://example.test/users/Alice/main.js?v=private:12:4)',
    '    at file:///Users/Alice/ui.svelte:3:7',
    'render@http://localhost:5173/src/renderer.ts#fragment:81:19',
    '@https://host/assets/index-Af8U2kLm.js:2:3456',
    'at eval (eval at render (https://host/app.js:2:2), <anonymous>:1:1)',
    '    at injected message (main.js:1:1)',
    '    at privateToken (main.js:3:2)',
    '    at run (https://host/secret.js:1:1)',
    'foo@example.js:2:4',
    'at https://example.js:7:1',
    'at bad\u001b[2K (main.js:1:1)',
  ].join('\r\n');
  const result = cleanTelemetryStack(raw);
  expect(result).toBe(
    [
      'at async Orbit.draw (main.js:12:4)',
      'at ui.svelte:3:7',
      'at render (renderer.ts:81:19)',
      'at index-Af8U2kLm.js:2:3456',
    ].join('\n'),
  );
  expect(cleanTelemetryStack(result)).toBe(result);
});

test('shortens stacks at frame boundaries and rejects bare messages', () => {
  const frame = 'at draw (renderer.js:21:12)';
  const stack = cleanTelemetryStack(`${frame}\n`.repeat(500));
  expect(stack.length).toBeLessThanOrEqual(600);
  expect(stack.endsWith(frame)).toBe(true);
  expect(cleanTelemetryStack('Error: failure at renderer.js:10:20')).toBe('');
});
