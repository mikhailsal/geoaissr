import { z } from 'zod';
import { ClientFailure, post, readJson, type Launch } from './transport.ts';

const completion = z.object({
  choices: z.unknown(),
  usage: z.unknown(),
  error: z.unknown(),
});
const choices = z.array(z.object({ message: z.unknown(), finish_reason: z.unknown() })).optional();
const count = z.number().int().safe().nonnegative();
const accounting = z.object({
  prompt_tokens: count.optional().catch(undefined),
  completion_tokens: count.optional().catch(undefined),
  prompt_tokens_details: z
    .object({ cached_tokens: count.nullish() })
    .nullish()
    .transform<number | undefined>((details) => details?.cached_tokens ?? 0)
    .catch(undefined),
  cost: z.number().finite().nonnegative().optional().catch(undefined),
});

// Emit one record per reply even when counters are unavailable. Only the cache breakdown is optional.
export function apiUsage(value: unknown) {
  const info = accounting.safeParse(value).data;
  const inputTokens = info?.prompt_tokens;
  const outputTokens = info?.completion_tokens;
  const cachedInputTokens = info?.prompt_tokens_details;
  return {
    type: 'api_usage' as const,
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(inputTokens !== undefined &&
    cachedInputTokens !== undefined &&
    cachedInputTokens <= inputTokens
      ? { cachedInputTokens }
      : {}),
    ...(info?.cost !== undefined ? { costUsd: info.cost } : {}),
  };
}
export interface RecordUsage {
  (row: ReturnType<typeof apiUsage>): void;
  start?: () => void;
}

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
) {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    report.start?.();
    const response = await request(config, body, signal, timeoutMs);
    const data = completion.parse(await readJson(response, 256 * 1024));
    report(apiUsage(data.usage));
    if (data.error != null) throw new ClientFailure('provider');
    return choices.parse(data.choices)?.[0];
  } catch (error) {
    if (signal.aborted) throw new ClientFailure('timeout');
    throw error instanceof ClientFailure ? error : new ClientFailure('provider');
  }
}
