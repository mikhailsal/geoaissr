import { History } from './messages.ts';
import { complete, type RecordUsage } from './provider.ts';
import { nativeTools, relay, validateCall } from './relay.ts';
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
  let observed = false;
  let failures = 0;
  const turns = config.vision ? Math.min(6, budget.turns) : budget.turns;
  for (let i = 0; i < turns; i++) {
    const finalOnly = observed && (i === turns - 1 || remaining(deadline) < 16_000);
    const body = history.request(config, tools, finalOnly);
    const message = await complete(
      config,
      body,
      report,
      Math.min(budget.requestMs, remaining(deadline)),
    );
    const call = validateCall(message, tools, seen, observed);
    const urgent = observed && (finalOnly || remaining(deadline) < 16_000);
    if (typeof call === 'string' || (urgent && call.function.name !== 'final_guess')) {
      history.correction = typeof call === 'string' ? call : 'Времени на новый кадр нет.';
      if (++failures >= 3) throw new ClientFailure('calls');
      continue;
    }
    const name = call.function.name;
    const timeout = name === 'observe' ? budget.observeMs : budget.toolMs;
    const result = await relay(config, call, Math.min(timeout, remaining(deadline)));
    if (!result.isError && name === 'final_guess') return;
    if (result.seconds !== undefined) {
      // The queue floors seconds. The parent's round timer is authoritative.
      deadline = Math.min(deadline, performance.now() + result.seconds * 1000 + 999);
    }
    if (!result.isError) {
      observed = true;
      failures = 0;
    } else if (++failures >= 3) throw new ClientFailure('calls');
    history.append(call, result);
  }
  throw new ClientFailure('end');
}
