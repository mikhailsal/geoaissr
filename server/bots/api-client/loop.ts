import { parseCurrentGuessInput } from '../../../shared/bot-tools.ts';
import { History, shortenReply } from './messages.ts';
import { complete, type RecordUsage } from './provider.ts';
import { nativeTools, relay, validateCall, type Call, type Result } from './relay.ts';
import { ClientFailure, launchSchema } from './transport.ts';

const limits = {
  requestMs: 30_000,
  observeMs: 110_000, // May block on the round's start gate.
  toolMs: 20_000,
  roundMs: 750_000, // 600 s round plus launch and start gate.
  turns: 48, // 20 moves, corrections, observe and final_guess.
};

function remaining(deadline: number) {
  const ms = Math.ceil(deadline - performance.now());
  if (ms <= 0) throw new ClientFailure('end');
  return ms;
}

// A coordinate-only final_guess saves a checkpoint only on the first journal
// correction for a step. Sending it again would finalize on the model's behalf.
class LateGuess {
  private checkpointAllowed = false;
  private readonly operations = new Set<string>();

  record(call: Call, result: Result): Result {
    this.checkpointAllowed = result.checkpointAllowed;
    const { name } = call.function;
    if (name !== 'look' && name !== 'move') return result;
    const args = JSON.parse(call.function.arguments) as { operation_id: string };
    if (this.operations.has(args.operation_id) && !result.isError) {
      // The queue refreshed the clock but returned an old frame and camera description.
      return {
        ...result,
        images: [],
        text: `Repeated operation. The camera has not changed.${result.timing}`,
      };
    }
    this.operations.add(args.operation_id);
    return result;
  }

  checkpoint(call: Call): Call | string {
    const args = JSON.parse(call.function.arguments) as {
      operation_id: string;
      current_guess?: unknown;
    };
    const point = parseCurrentGuessInput(args.current_guess);
    if (!point || !this.checkpointAllowed || this.operations.has(args.operation_id))
      return 'No time for another frame.';
    return { ...call, function: { name: 'final_guess', arguments: JSON.stringify(point) } };
  }
}

export async function runClient(
  envelope: unknown,
  report: RecordUsage,
  overrides: Partial<typeof limits> = {},
) {
  const config = launchSchema.parse(envelope);
  const budget = { ...limits, ...overrides };
  let deadline = performance.now() + Math.min(budget.roundMs, config.vision ? 60_000 : Infinity);
  const tools = nativeTools(config);
  const seen = new Set<string>();
  const history = new History();
  const late = new LateGuess();
  let observed = false;
  let failures = 0;
  const turns = config.vision ? Math.min(6, budget.turns) : budget.turns;
  for (let i = 0; i < turns; i++) {
    const finalOnly = observed && (i === turns - 1 || remaining(deadline) < 16_000);
    const body = history.request(config, tools, finalOnly);
    const choice = await complete(
      config,
      body,
      report,
      Math.min(budget.requestMs, remaining(deadline)),
    );
    const requested =
      choice?.finish_reason === 'length'
        ? shortenReply
        : validateCall(choice?.message, tools, seen, observed);
    const urgent = observed && (finalOnly || remaining(deadline) < 16_000);
    const call =
      urgent && typeof requested !== 'string' && requested.function.name !== 'final_guess'
        ? late.checkpoint(requested)
        : requested;
    if (typeof call === 'string') {
      history.correction = call;
      if (++failures >= 3) throw new ClientFailure('calls');
      continue;
    }
    const name = call.function.name;
    const timeout = name === 'observe' ? budget.observeMs : budget.toolMs;
    const result = await relay(config, call, Math.min(timeout, remaining(deadline)));
    if (!result.isError && name === 'final_guess') {
      if (call !== requested) throw new ClientFailure('end');
      return;
    }
    if (result.seconds !== undefined) {
      // The queue floors seconds. The parent's round timer is authoritative.
      deadline = Math.min(deadline, performance.now() + result.seconds * 1000 + 999);
    }
    if (!result.isError) {
      observed = true;
      failures = 0;
    } else if (++failures >= 3) throw new ClientFailure('calls');
    history.append(call, late.record(call, result));
  }
  throw new ClientFailure('end');
}
