import { isDeepStrictEqual } from 'node:util';
import { paidToolFields } from '../../shared/bot-tools.ts';
import type { BotToolEndpoint } from './api.ts';
import type { ToolResponsePayload } from './queue-state.ts';

// Up to 20 turns plus room for corrections and failures. Never evict an accepted ID:
// even a delayed retry must not become a new charge.
export const MAX_PAID_OPERATIONS = 64;

interface Operation {
  tool: string;
  args: unknown;
  response: Promise<ToolResponsePayload>;
}

function refusal(text: string): Promise<ToolResponsePayload> {
  return Promise.resolve({ text, isError: true });
}

/** One ledger per round's camera queue (or Detective eyes), shared by both HTTP routes. */
export function withPaidReplay(
  enqueue: BotToolEndpoint['dispatch'],
  signal: AbortSignal,
  cameraClosed: () => boolean,
): BotToolEndpoint['dispatch'] {
  const operations = new Map<string, Operation>();
  signal.addEventListener(
    'abort',
    () => {
      operations.clear();
    },
    { once: true },
  );

  return (tool, raw) => {
    if (tool !== 'look' && tool !== 'move') return enqueue(tool, raw);
    // Direct, unkeyed callers predate the MCP contract and remain distinct calls.
    if (!raw || typeof raw !== 'object' || !('operation_id' in raw)) return enqueue(tool, raw);
    if (signal.aborted || cameraClosed()) return refusal('Камера уже недоступна.');
    const { operation_id, ...args } = raw;
    const id = paidToolFields.operation_id.safeParse(operation_id);
    if (!id.success) return refusal('Неверный operation_id.');
    if (JSON.stringify(args).length > 16_384) return refusal('Слишком длинный запрос.');

    const prior = operations.get(id.data);
    if (prior) {
      if (prior.tool !== tool || !isDeepStrictEqual(prior.args, args)) {
        return refusal('Этот operation_id уже использован с другим инструментом или аргументами.');
      }
      return prior.response;
    }
    if (operations.size >= MAX_PAID_OPERATIONS) return refusal('Лимит запросов камеры исчерпан.');

    // Both queues schedule work on a promise tail. Publish before it can run, retaining
    // failures too: a thrown error is not proof that the action had no effects.
    const response = enqueue(tool, args);
    operations.set(id.data, { tool, args, response });
    return response;
  };
}
