import { wire } from '../../shared/i18n/wire.ts';
import type { BotRunner, VisionCheckOutcome } from '../bots/runner-types.ts';
import type { createRoomQuota } from './runtime-quota.ts';

/** Keep vision checks and draining processes within the same launch pool as matches. */
export function limitRunner(
  runner: BotRunner,
  quota: ReturnType<typeof createRoomQuota>,
): BotRunner {
  const pending = new Set<Promise<unknown>>();
  const track = <T>(job: Promise<T>) => {
    const tracked: Promise<T> = job.finally(() => {
      pending.delete(tracked);
    });
    pending.add(tracked);
    return tracked;
  };
  const stop = runner.stopAll;
  runner.stopAll = (reason) => track(quota.drain(stop(reason)));
  const close = runner.close.bind(runner);
  runner.close = async () => {
    await close();
    await Promise.allSettled([...pending]);
  };
  const vision = runner.runVisionCheck;
  runner.runVisionCheck = (slot) =>
    track(
      quota.vision<VisionCheckOutcome>(() => vision(slot), {
        skipped: 'launch_limit',
        passed: false,
        elapsedMs: 0,
        message: wire.en.processLimit,
      }),
    );
  return runner;
}
