import { expect, test } from 'bun:test';
import { createBotToolApiServer } from '../api.ts';
import { correctionText } from '../queue-journal.ts';
import { relay } from './relay.ts';

const urgent =
  '\nTime left: 15 s. Submit your best guess immediately via final_guess with a finding for the last frame.';

function errorRelay() {
  const api = createBotToolApiServer();
  let text = '';
  const config = {
    apiUrl: api.baseUrl,
    botToken: api.registerBot({ dispatch: () => Promise.resolve({ text, isError: true }) }),
    baseUrl: 'https://provider.invalid',
    key: 'test-provider-key',
    model: 'test',
    prompt: 'Observe.',
    moveEnabled: true,
    vision: false,
    nmpz: false,
  };
  return {
    close() {
      api.close();
    },
    send(message: string) {
      text = message;
      return relay(
        config,
        {
          id: 'look-1',
          type: 'function',
          function: { name: 'look', arguments: '{"operation_id":"look-1"}' },
        },
        20_000,
      );
    },
  };
}

test('English queue instructions retain the deadline and urgent final guess reminder', async () => {
  const bridge = errorRelay();
  try {
    for (const instruction of [
      `${correctionText('look', ['finding', 'current_guess'])}\nNo turn spent.`,
      `${correctionText('move', ['current_guess'])}\nNo turn spent.`,
      correctionText('final_guess', ['summary']),
      'Movement (move) is disabled for this match.\nNo turn spent.',
      'Turn limit (12) reached. Submit your guess via final_guess.',
      'Panorama viewing time is up. Answer from memory.',
    ]) {
      const text = instruction + urgent;
      expect(await bridge.send(text)).toMatchObject({
        text,
        isError: true,
        seconds: 15,
        timing: urgent,
      });
    }
  } finally {
    bridge.close();
  }
});

test('camera diagnostics cannot hitch a ride on an instruction prefix or clock suffix', async () => {
  const bridge = errorRelay();
  try {
    const timing = '\nTime left: 40 s.';
    const secret = 'https://host.invalid/private';
    const result = await bridge.send(`Call to look rejected: ${secret}${timing}`);
    expect(result).toMatchObject({ seconds: 40, timing, isError: true, images: [] });
    expect(result.text).toContain('Use a new operation_id');
    expect(result.text.endsWith(timing)).toBe(true);
    expect(result.text).not.toContain(secret);
    const malformed = await bridge.send(`Camera failed.${timing} ${secret}`);
    expect(malformed.seconds).toBeUndefined();
    expect(malformed.timing).toBe('');
    expect(malformed.text).not.toContain(secret);
  } finally {
    bridge.close();
  }
});
