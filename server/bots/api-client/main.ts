import { writeSync } from 'node:fs';
import { runClient } from './loop.ts';
import { ClientFailure } from './transport.ts';

// Write to the pipe before sending a billable request, even if the parent kills us mid-turn.
function emit(row: unknown): void {
  writeSync(1, `${JSON.stringify(row)}\n`);
}

try {
  const envelope: unknown = JSON.parse(await Bun.stdin.text());
  const report = Object.assign(emit, {
    start: () => {
      emit({ type: 'api_usage_start' });
    },
  });
  await runClient(envelope, report);
} catch (error) {
  // Both streams reach the host. Never print a thrown object or provider body.
  console.error(
    error instanceof ClientFailure ? error.message : new ClientFailure('launch').message,
  );
  process.exitCode = 1;
}
