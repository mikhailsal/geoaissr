import { writeFileSync } from 'node:fs';
import { spawnManaged } from '../../proc/spawn.ts';

// Adapter detection is synchronous. Run its timer in a separate Bun process so the
// CLI and its wrapper share a managed process group, not the server's pipes or group.
async function main(timeoutMs: number, cmd: string[]): Promise<void> {
  // The detached CLI won't receive terminal signals. Exit through spawnManaged's cleanup hook.
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    process.on(signal, () => {
      process.exit(1);
    });
  }
  const proc = spawnManaged({ cmd, cwd: process.cwd(), kind: 'cli-version' });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
    }, timeoutMs);
  });
  const result = await Promise.race([proc.exited, deadline]);
  if (!result) {
    // Stop the detached group immediately, even if the wrapper ignores SIGTERM.
    await Promise.race([proc.stop(0), Bun.sleep(250)]);
    process.exit(1);
  }
  // Once the leader exits, never signal its PID again or wait indefinitely for EOF.
  if ((await Promise.race([proc.drained, deadline])) === null) process.exit(1);
  clearTimeout(timer);
  // The managed drain itself has a cutoff. Don't keep the helper alive on open pipes.
  writeFileSync(1, proc.getStdout());
  writeFileSync(2, proc.getStderr());
  process.exit(result.code ?? 1);
}

if (import.meta.main) await main(Number(Bun.argv[2]), Bun.argv.slice(3));
