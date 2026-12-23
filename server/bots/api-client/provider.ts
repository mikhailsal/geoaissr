import { z } from 'zod';
import { ClientFailure, post, readJson, type Launch } from './transport.ts';

const completion = z.object({
  choices: z.array(z.object({ message: z.unknown() })).optional(),
  usage: z.unknown(),
  error: z.unknown(),
});
const count = z.number().int().safe().nonnegative().catch(0);
const accounting = z.object({
  prompt_tokens: count,
  completion_tokens: count,
  prompt_tokens_details: z.object({ cached_tokens: count }).optional().catch(undefined),
  cost: z.number().finite().nonnegative().optional().catch(undefined),
});

function usage(value: unknown) {
  const info = accounting.parse(value);
  return {
    type: 'api_usage' as const,
    inputTokens: info.prompt_tokens,
    outputTokens: info.completion_tokens,
    cachedInputTokens: Math.min(info.prompt_tokens, info.prompt_tokens_details?.cached_tokens ?? 0),
    ...(info.cost !== undefined ? { costUsd: info.cost } : {}),
  };
}
export type RecordUsage = (row: ReturnType<typeof usage>) => void;

function delay(header: string | null): number {
  if (!header) return 250;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const when = Date.parse(header);
  return Number.isFinite(when) ? Math.max(0, when - Date.now()) : 250;
}

async function request(
  config: Launch,
  body: string,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<Response> {
  const until = performance.now() + timeoutMs;
  const url = `${config.baseUrl.replace(/\/$/, '')}/chat/completions`;
  for (let attempt = 0; ; attempt++) {
    const response = await post(url, config.key, body, signal);
    if (response.ok) return response;
    await response.body?.cancel();
    if (response.status !== 429) throw new ClientFailure('provider');
    const ms = delay(response.headers.get('Retry-After'));
    if (attempt || ms > 2000 || ms >= until - performance.now()) throw new ClientFailure('limited');
    await Bun.sleep(ms);
    signal.throwIfAborted();
  }
}

export async function complete(
  config: Launch,
  body: string,
  report: RecordUsage,
  timeoutMs: number,
): Promise<unknown> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await request(config, body, signal, timeoutMs);
    const data = completion.parse(await readJson(response, 256 * 1024));
    report(usage(data.usage ?? {}));
    if (data.error != null) throw new ClientFailure('provider');
    return data.choices?.[0]?.message;
  } catch (error) {
    if (signal.aborted) throw new ClientFailure('timeout');
    throw error instanceof ClientFailure ? error : new ClientFailure('provider');
  }
}
