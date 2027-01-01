import { expect, test } from 'bun:test';
import type { ClientViewState, GamePhase, ServerMessage } from '../../../shared/protocol';

// Bun runs without the Svelte compiler; keep the rune module in the web TS project.
const modulePath = './game-commands.svelte.ts';
interface Commands {
  botActionError: string | null;
  resetBotWins(botId: string): void;
  onBotAck(message: Extract<ServerMessage, { type: 'ack' }>): void;
  syncBotActions(prev: GamePhase, view: Pick<ClientViewState, 'phase' | 'viewerIsHost'>): void;
}

test('a rejected win reset stays visible through FINAL broadcasts until retry or exit', async () => {
  const { GameCommands } = (await import(modulePath)) as { GameCommands: new () => Commands };
  let seq = 0;
  class HostCommands extends GameCommands {
    readonly client = {
      sendSequencedWithSeq: () => ({ sent: true, seq: ++seq }),
    };
  }
  const originalState = Object.getOwnPropertyDescriptor(globalThis, '$state');
  Object.assign(globalThis, { $state: <T>(value: T) => value });
  try {
    const host = new HostCommands();
    const message = 'Save failed. Try again.';
    const reject = () => {
      host.onBotAck({ type: 'ack', serverNow: 0, seq, result: 'invalid', message });
    };
    const broadcast = (phase: GamePhase, viewerIsHost = true) => {
      host.syncBotActions('FINAL', { phase, viewerIsHost });
    };
    host.resetBotWins('bot');
    reject();
    expect(host.botActionError).toBe(message);
    broadcast('FINAL');
    expect(host.botActionError).toBe(message);
    host.resetBotWins('bot');
    expect(host.botActionError).toBeNull();
    reject();
    expect(host.botActionError).toBe(message);
    broadcast('LOBBY');
    expect(host.botActionError).toBeNull();
    host.syncBotActions('LOBBY', { phase: 'FINAL', viewerIsHost: true });
    host.resetBotWins('bot');
    reject();
    expect(host.botActionError).toBe(message);
    broadcast('FINAL', false);
    expect(host.botActionError).toBeNull();
    host.syncBotActions('FINAL', { phase: 'FINAL', viewerIsHost: true });
    host.resetBotWins('bot');
    broadcast('LOBBY');
    reject();
    expect(host.botActionError).toBeNull();
  } finally {
    if (originalState) Object.defineProperty(globalThis, '$state', originalState);
    else Reflect.deleteProperty(globalThis, '$state');
  }
});
