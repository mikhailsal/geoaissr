import { expect, test } from 'bun:test';
import {
  cleanTelemetryName,
  cleanTelemetryStack,
  cleanTelemetryText,
} from './telemetry-sanitize.ts';

test('preserves useful renderer, setup, version and diagnostic labels', () => {
  for (const [label, max] of [
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 (0x00002704) Direct3D11 vs_5_0 ps_5_0, D3D11)', 160],
    ['ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4080/PCIe/SSE2, OpenGL 4.5.0)', 160],
    ['ANGLE (NVIDIA, NVIDIA GeForce GTX 1080 Ti/PCIe/SSE2, OpenGL 4.6.0)', 160],
    ['Microsoft Basic Render Driver', 160],
    ['NVIDIA GeForce RTX 4080/PCIe/SSE2', 160],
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

test('keeps public Unicode names without trusting credentials or address data', () => {
  for (const name of ['José', "O'Neil", '小明', 'Author', 'Key', 'Мария', 'Zoë 🌙']) {
    expect(cleanTelemetryName(name)).toBe(name);
    expect(cleanTelemetryName(cleanTelemetryName(name))).toBe(name);
  }
  for (const value of [
    'Key=private',
    'Authorization: abc',
    "O'Neil@host.test",
    'https://host/path',
    '192.168.0.1',
    '2001:db8::1',
    '0123456789abcdef',
    'ghp_abcdefghijk',
    'name\u001b[2K',
    'name\u202eabc',
  ]) {
    expect(cleanTelemetryName(value)).toBe('[redacted]');
  }
  expect(cleanTelemetryName('José token=abc')).toBe('José [redacted]');
});

test('renderer exceptions do not allow other paths or Basic credentials', () => {
  expect(cleanTelemetryText('Basic abcdefg', 160)).toBe('[redacted]');
  expect(cleanTelemetryText('Microsoft Basic abcdefg', 160)).toBe('Microsoft [redacted]');
  for (const suffix of ['/users/Alice', '/PCIe/SSE2/private', '/PCIe/SSE2?key=abc']) {
    expect(cleanTelemetryText(`NVIDIA GeForce RTX 4080${suffix}`, 160)).toBe(
      'NVIDIA GeForce RTX [redacted]',
    );
  }
});

test('only allows the complete Linux ANGLE label in the renderer field', () => {
  const prefix = 'ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX';
  const label = `${prefix} 4080/PCIe/SSE2, OpenGL 4.5.0)`;
  expect(cleanTelemetryText(label, 80)).toBe(`${prefix} [redacted]`);
  for (const value of [
    label.replace('/PCIe/SSE2', '/users/Alice'),
    label.replace('SSE2', 'SSE2/private'),
    label.replace('SSE2', 'SSE2?key=abc'),
    `${label}/users/Alice`,
    `${label}?key=abc`,
    `${label} Basic abcdefg`,
  ]) {
    const result = cleanTelemetryText(value, 160);
    expect(result).toBe(`${prefix} [redacted]`);
    expect(cleanTelemetryText(result, 160)).toBe(result);
  }
});

test('retains only safe locations from anonymous Firefox and Chromium frames', () => {
  const raw = [
    'outer/<@https://host/users/Alice/main.js?private:4:2',
    'at Object.<anonymous> (https://host/app.js:1:7)',
    'at Object.<anonymous> (https://host/token.js:1:7)',
    'outer/<@example.js:4:2',
    'privateToken/<@https://host/main.js:4:2',
    'at injected message (main.js:1:1)',
  ].join('\n');
  const stack = cleanTelemetryStack(raw);
  expect(stack).toBe('at main.js:4:2\nat app.js:1:7');
  expect(cleanTelemetryStack(stack)).toBe(stack);
});
