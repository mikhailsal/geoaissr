import { expect, test } from 'bun:test';
import { availableWorker } from './worker-pool';

test('the seventh seat shares the software worker without the viewer', () => {
  const workers = [{ users: 0 }];
  for (let seat = 1; seat <= 7; seat++) {
    let worker = availableWorker(workers, 2);
    if (!worker) {
      worker = { users: 0 };
      workers.push(worker);
    }
    worker.users++;
    expect(workers.map((slot) => slot.users)).toEqual(
      seat === 1 ? [1] : [Math.floor(seat / 2), Math.ceil(seat / 2)],
    );
  }
});

test('a single-worker renderer keeps sharing the original worker', () => {
  const worker = { users: 6 };
  expect(availableWorker([worker], 1)).toBe(worker);
});
