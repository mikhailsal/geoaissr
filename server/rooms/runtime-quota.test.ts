import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { makeRoom, makeSettings, makeTarget } from '../engine/reduce-test-fixtures.ts';
import { createThumbStore } from '../http/thumbs.ts';
import { createBotImageService } from '../images/bot-image-service.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { createRoomQuota } from './runtime-quota.ts';

// Value: protects=manual retry can reach a recovered provider without borrowing another room's quota;
// fails_when=retry uses a dead lease, consumes peers' reservations, or records a replay debit; seam=image service to shared quota.
test('a failed account-room NMPZ frame can retry only against surplus Static quota', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-room-nmpz-retry-'));
  const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now, {
    ceilings: { staticRequests: 5 },
  });
  const first = createRoomQuota(ledger, () => undefined);
  const peer = createRoomQuota(ledger, () => undefined);
  try {
    const loading = makeRoom({
      phase: 'ROUND_LOADING',
      settings: makeSettings({ rounds: 1, nmpz: true }),
    });
    first.observe(loading);
    peer.observe(loading);
    const size = { width: 320, height: 180 };
    const jpeg = await sharp({ create: { ...size, channels: 3, background: 'red' } })
      .jpeg()
      .toBuffer();
    let calls = 0;
    const svc = createBotImageService({
      serverKey: 'test',
      fakeMode: false,
      quotaManager: first.manager,
      thumbStore: createThumbStore(),
      fetchImpl: () => {
        calls += 1;
        return Promise.resolve(
          calls <= 2 ? new Response(null, { status: 503 }) : new Response(new Uint8Array(jpeg)),
        );
      },
    });
    const target = makeTarget();
    const outcome = await svc
      .prepareNmpzFrame(target, size, () => true)
      .catch((error: unknown) => error);
    expect(outcome).toMatchObject({ message: 'HTTP 503' });
    expect(calls).toBe(2);
    expect(first.manager.tryReserveStatic(1)).toBe(false);
    const frame = await svc.prepareNmpzFrame(target, size, () => true, true);
    expect(frame?.jpeg.equals(jpeg)).toBe(true);
    expect(calls).toBe(3);
    expect(first.manager.tryReserveStaticRetry?.(1)).toBe(false);
    expect(peer.manager.tryReserveStatic(2)).toBe(true);
    expect(ledger.getState().staticRequests).toBe(5);
    expect(ledger.getState().replayStaticRequests ?? 0).toBe(0);
  } finally {
    first.dispose();
    peer.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});
