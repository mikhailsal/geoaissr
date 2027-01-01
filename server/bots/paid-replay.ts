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

export interface PaidDispatch {
  disposition: 'queued' | 'replayed' | 'refused';
  response: Promise<ToolResponsePayload>;
}

function refusal(text: string): PaidDispatch {
  return { disposition: 'refused', response: Promise.resolve({ text, isError: true }) };
}

export function withPaidReplay(
  enqueue: BotToolEndpoint['dispatch'],
  signal: AbortSignal,
  cameraClosed: () => boolean,
): BotToolEndpoint['dispatch'] {
  const dispatch = createPaidReplay(signal, cameraClosed);
  return (tool, raw) => dispatch(tool, raw, (args) => enqueue(tool, args)).response;
}

/** One ledger per round's camera queue (or Detective eyes), shared by both HTTP routes. */
export function createPaidReplay(signal: AbortSignal, cameraClosed: () => boolean) {
  const operations = new Map<string, Operation>();
  signal.addEventListener(
    'abort',
    () => {
      operations.clear();
    },
    { once: true },
  );

  return (
    tool: string,
    raw: unknown,
    enqueue: (args: unknown) => Promise<ToolResponsePayload>,
  ): PaidDispatch => {
    // Direct, unkeyed callers predate the MCP contract and remain distinct calls.
    if (
      (tool !== 'look' && tool !== 'move') ||
      !raw ||
      typeof raw !== 'object' ||
      !('operation_id' in raw)
    ) {
      return { disposition: 'queued', response: enqueue(raw) };
    }
    if (signal.aborted || cameraClosed()) return refusal('The camera is no longer available.');
    const { operation_id, ...args } = raw;
    const id = paidToolFields.operation_id.safeParse(operation_id);
    if (!id.success) return refusal('Invalid operation_id.');
    if (JSON.stringify(args).length > 16_384) return refusal('Request too long.');

    const prior = operations.get(id.data);
    if (prior) {
      if (prior.tool !== tool || !isDeepStrictEqual(prior.args, args)) {
        return refusal('This operation_id was already used with a different tool or arguments.');
      }
      return { disposition: 'replayed', response: prior.response };
    }
    if (operations.size >= MAX_PAID_OPERATIONS) return refusal('Camera request limit reached.');

    // Both queues schedule work on a promise tail. Publish before it can run, retaining
    // failures too: a thrown error is not proof that the action had no effects.
    const response = enqueue(args);
    operations.set(id.data, { tool, args, response });
    return { disposition: 'queued', response };
  };
}
