import { AsyncLocalStorage } from 'node:async_hooks';
import { fail, StorageError } from './identity.ts';

// Writes run concurrently until a snapshot reaches the head of the queue.
// Nested appends belong to their parent's batch, including unawaited appends.
export class Barrier {
  private active = 0;
  private readonly context = new AsyncLocalStorage<{ open: boolean }>();
  private readonly queue: { snapshot: boolean; start: () => void }[] = [];
  private capturing = false;
  constructor(private readonly now: () => number = () => performance.now()) {}
  private pump() {
    while (!this.capturing && this.queue.length) {
      if (this.queue[0]?.snapshot && this.active) return;
      this.queue.shift()?.start();
    }
  }
  withWrite<T>(fn: () => Promise<T> | T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        this.active++;
        const token = { open: true };
        this.context
          .run(token, async () => {
            try {
              resolve(await fn());
            } catch (error) {
              reject(error instanceof Error ? error : new Error('Storage operation failed'));
            } finally {
              token.open = false;
              this.active--;
              this.pump();
            }
          })
          .catch(reject);
      };
      if (this.context.getStore()?.open) start();
      else {
        this.queue.push({ snapshot: false, start });
        this.pump();
      }
    });
  }

  // Synchronous quota decisions, settings and logs cannot yield to a capture.
  // They linearize before the synchronous copy, even during an async drain.
  withSyncWrite<T>(fn: () => T): T {
    if (this.capturing) fail('write_rejected');
    return fn();
  }

  withSnapshot<T>(fn: (deadline: number) => T, budget = 5000): Promise<T> {
    const deadline = this.now() + budget;
    return new Promise<T>((resolve, reject) => {
      const entry = {
        snapshot: true,
        start: () => {
          clearTimeout(timer);
          this.capturing = true;
          try {
            if (this.now() >= deadline) fail('deadline', 'GEO_BACKUP_FAILED');
            resolve(fn(deadline));
          } catch (error) {
            reject(error instanceof Error ? error : new Error('Storage operation failed'));
          } finally {
            this.capturing = false;
          }
        },
      };
      const timer = setTimeout(() => {
        const index = this.queue.indexOf(entry);
        if (index < 0) return;
        this.queue.splice(index, 1);
        reject(new StorageError('deadline', 'GEO_BACKUP_FAILED'));
        this.pump();
      }, budget);
      this.queue.push(entry);
      this.pump();
    });
  }
}
