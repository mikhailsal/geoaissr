import { expect, test } from 'bun:test';
import { ConnectionTelemetry } from './telemetry';

function withBrowser(value: string | null, run: (active: Set<number>) => void): void {
  const active = new Set<number>();
  let next = 0;
  const storage = { getItem: (key: string) => (key === 'geoaissr.telemetry' ? value : null) };
  const browser = {
    localStorage: storage,
    window: Object.assign(new EventTarget(), {
      localStorage: storage,
      setInterval() {
        active.add(++next);
        return next;
      },
      clearInterval(id: number) {
        active.delete(id);
      },
    }),
    document: Object.assign(new EventTarget(), { hidden: true }),
  };
  const previous = new Map<string, PropertyDescriptor | undefined>();
  try {
    for (const [name, mock] of Object.entries(browser)) {
      previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, { configurable: true, value: mock });
    }
    run(active);
  } finally {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}

// protects: collection starts only on admission and never spans identities;
// fails_when: old browser preferences enable early collection or suppress a joined player;
// no_claim: server authorization or report delivery (covered in browser tests).
for (const value of [null, 'on', 'off']) {
  test(`room telemetry ignores a ${value ?? 'missing'} legacy preference`, () => {
    withBrowser(value, (active) => {
      const connection = new ConnectionTelemetry(() => false);
      try {
        connection.state({ viewerId: '__unjoined__', phase: 'LOBBY' });
        expect(active.size).toBe(0);
        connection.state({ viewerId: 'A', phase: 'LOBBY' });
        connection.state({ viewerId: 'A', phase: 'ROUND_LOADING' });
        expect([...active]).toEqual([1]);
        connection.state({ viewerId: 'B', phase: 'LOBBY' });
        expect([...active]).toEqual([2]);
        connection.state({ viewerId: '__unjoined__', phase: 'LOBBY' });
        expect(active.size).toBe(0);
        connection.state({ viewerId: 'B', phase: 'LOBBY' });
      } finally {
        connection.disconnect();
      }
      expect(active.size).toBe(0);
    });
  });
}
