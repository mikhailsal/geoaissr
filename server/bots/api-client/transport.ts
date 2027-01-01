import { z } from 'zod';

// The parent resolves the wire model and URL from the operator's catalog. No part
// of either destination is read from assistant messages or tool arguments.
const secret = z.string().min(1).regex(/^\S+$/);
export const launchSchema = z
  .object({
    baseUrl: z
      .string()
      .url()
      .refine((value) => {
        const url = new URL(value);
        return (
          ['http:', 'https:'].includes(url.protocol) &&
          !url.username &&
          !url.password &&
          !value.includes('?') &&
          !value.includes('#')
        );
      }),
    key: secret,
    model: z.string().min(1),
    // Match raw input before URL normalization can hide traversal. RoomDirectory uses randomUUID().
    apiUrl: z
      .string()
      .url()
      .regex(
        /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}(?:\/|\/api\/rooms\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?$/,
      ),
    botToken: secret,
    prompt: z.string().min(1),
    moveEnabled: z.boolean(),
    nmpz: z.boolean(),
    vision: z.boolean(),
  })
  .strict();
export type Launch = z.infer<typeof launchSchema>;

const failures = {
  launch: 'Could not start the AI via the API.',
  provider: 'The AI service is unavailable or returned an invalid response.',
  timeout: 'The AI service did not respond in time.',
  limited: 'The AI service rate limit was reached (429).',
  relay:
    'No confirmation from the game. Do not retry the action with a new ID. [GEO_BOT_BRIDGE_UNREACHABLE]',
  frame: 'The game did not send a valid JPEG frame.',
  context: 'The AI context limit was exceeded.',
  calls: 'The AI could not make a valid tool call.',
  end: 'The AI reached the round limit without a final guess.',
};

export class ClientFailure extends Error {
  constructor(code: keyof typeof failures) {
    super(failures[code]);
  }
}

export function post(url: string, token: string, body: string, signal: AbortSignal) {
  return fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body,
    signal,
    redirect: 'error',
  });
}

/** Bound actual decompressed bytes even for chunked responses. */
export async function readJson(response: Response, limit: number): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    const bytes: unknown = part.value;
    if (!(bytes instanceof Uint8Array)) throw new Error();
    size += bytes.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error();
    }
    chunks.push(bytes);
  }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  return parsed;
}
