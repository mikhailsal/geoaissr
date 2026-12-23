import { runClient } from './loop.ts';
import { ClientFailure } from './transport.ts';

try {
  const envelope: unknown = JSON.parse(await Bun.stdin.text());
  await runClient(envelope, (row) => {
    console.log(JSON.stringify(row));
  });
} catch (error) {
  // Both streams reach the host. Never print a thrown object or provider body.
  console.error(
    error instanceof ClientFailure ? error.message : new ClientFailure('launch').message,
  );
  process.exitCode = 1;
}
