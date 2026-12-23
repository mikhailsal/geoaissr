import { expect, test } from 'bun:test';
import type { ServerMessage } from '../../../shared/protocol';
import type { OrbitGesture } from './orbit/types';

// Bun runs the store without Svelte's compiler. Keep the rune module in the web TS project.
const modulePath = './lobby-avatars.svelte.ts';
interface Avatars {
  playing: Record<string, OrbitGesture | undefined>;
  syncBots(bots: { id: string; enabled: boolean }[]): void;
  receive(message: Extract<ServerMessage, { type: 'avatar_gesture' }>): void;
  animate(gesture: 'wave', botId?: string): void;
  onAck(message: Extract<ServerMessage, { type: 'ack' }>): void;
}

test('re-enabling a bot cannot replay a seen motion or a queued gesture', async () => {
  const { LobbyAvatars } = (await import(modulePath)) as {
    LobbyAvatars: new (client: object) => Avatars;
  };
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalState = Object.getOwnPropertyDescriptor(globalThis, '$state');
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  const sent: (string | undefined)[] = [];
  Object.assign(globalThis, {
    $state: <T>(value: T) => value,
    window: {
      setTimeout(callback: () => void) {
        timers.set(++nextTimer, callback);
        return nextTimer;
      },
      clearTimeout(id: number) {
        timers.delete(id);
      },
    },
  });
  try {
    const avatars = new LobbyAvatars({
      sendSequencedWithSeq(_type: string, command: { botId?: string }) {
        return { sent: true, seq: sent.push(command.botId) };
      },
    });
    const sync = (enabled: boolean) => {
      avatars.syncBots([
        { id: 'bot', enabled },
        { id: 'other', enabled: true },
      ]);
    };
    const wave = (participantId: string) => {
      avatars.receive({ type: 'avatar_gesture', participantId, gesture: 'wave', serverNow: 0 });
    };
    sync(true);
    avatars.animate('wave');
    avatars.animate('wave', 'bot');
    avatars.animate('wave', 'other');
    wave('bot');
    wave('other');
    const seen = avatars.playing.bot;
    const other = avatars.playing.other;
    expect(seen?.kind).toBe('wave');
    expect(other?.kind).toBe('wave');
    expect([...timers.keys()]).toEqual([1, 2]);
    sync(false);
    expect(avatars.playing.bot).toBeUndefined();
    expect([...timers.keys()]).toEqual([2]);
    wave('bot'); // Late relay while the actor is hidden.
    sync(true);
    expect(avatars.playing.bot).toBeUndefined();
    expect(avatars.playing.other).toBe(other);
    avatars.onAck({ type: 'ack', serverNow: 0, seq: 1, result: 'ok' });
    timers.get(nextTimer)?.();
    expect(sent).toEqual([undefined, 'other']);
    wave('bot');
    expect(avatars.playing.bot?.kind).toBe('wave');
    expect(avatars.playing.bot).not.toBe(seen);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (originalState) Object.defineProperty(globalThis, '$state', originalState);
    else Reflect.deleteProperty(globalThis, '$state');
  }
});
