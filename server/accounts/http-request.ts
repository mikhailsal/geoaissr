import { wire } from '../../shared/i18n/wire.ts';

const BODY_LIMIT = 8192;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function reply(value: unknown, status = 200, cookie?: string) {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  if (cookie) headers.set('Set-Cookie', cookie);
  return Response.json(value, { status, headers });
}

export function trustedOrigin(req: Request, publicOrigin: string | null) {
  const origin = req.headers.get('origin');
  if (!origin || origin === 'null') return false;
  if (publicOrigin !== null) {
    try {
      const expected = new URL(publicOrigin);
      return expected.protocol === 'https:' && origin === expected.origin;
    } catch {
      return false;
    }
  }
  const target = new URL(req.url);
  return (
    (target.hostname === 'localhost' || target.hostname === '127.0.0.1') &&
    (target.protocol === 'http:' || target.protocol === 'https:') &&
    origin === target.origin
  );
}

function tooLarge(): never {
  throw new HttpError(413, wire.en.requestTooLarge);
}

export async function readObject(req: Request): Promise<Record<string, unknown>> {
  if (req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, wire.en.jsonRequired);
  }
  if (Number(req.headers.get('content-length')) > BODY_LIMIT) tooLarge();
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  if (reader) {
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        length += part.value.byteLength;
        if (length > BODY_LIMIT) {
          void reader.cancel().catch(() => undefined);
          tooLarge();
        }
        if (part.value.byteLength) chunks.push(part.value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  try {
    const body: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    );
    if (typeof body === 'object' && body !== null && !Array.isArray(body))
      return body as Record<string, unknown>;
  } catch {
    /* Use the same error for invalid JSON and non-object values. */
  }
  throw new HttpError(400, wire.en.invalidJson);
}

export function text(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (typeof value !== 'string' || !value) throw new HttpError(400, wire.en.requiredFields);
  return value;
}

export function optionalText(body: Record<string, unknown>, key: string) {
  return body[key] === undefined ? undefined : text(body, key);
}
