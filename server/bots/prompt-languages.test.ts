import { expect, test } from 'bun:test';
import { REPLY_LANGUAGES, type ReplyLanguage } from '../../shared/reply-languages.ts';
import { buildDetectiveBrainPrompt, buildDetectiveEyesPrompt } from './detective/prompts.ts';
import { buildBotRoundPrompt } from './prompt.ts';
import { describePlayAreaRu } from './runner-types.ts';

const base = {
  botName: 'Bot',
  regionLabelRu: describePlayAreaRu({ map: 'standard', region: 'world' }),
  regionDiagonalKm: 15000,
  budgetSec: 120,
  personalityPreset: 'scientist',
  personalityText: '',
} as const;

const modes = [
  { moveLimit: 4, canMove: true, nmpz: false },
  { moveLimit: 4, canMove: false, nmpz: false },
  { moveLimit: 0, canMove: false, nmpz: false },
  { moveLimit: 0, canMove: false, nmpz: true },
] as const;

function guessingPrompts(replyLanguage?: ReplyLanguage): string[] {
  const prompts: string[] = [];
  for (const mode of modes) {
    const opts = { ...base, ...mode, replyLanguage, moveEnabled: mode.canMove };
    const brain = buildDetectiveBrainPrompt(opts);
    expect(brain).toContain('Write all requests to your partner (topic and target) in English.');
    prompts.push(brain);
    for (const delivery of [
      { deliveryMode: 'mcp' },
      { deliveryMode: 'file' },
      { deliveryMode: 'mcp', apiDelivery: true },
    ] as const) {
      prompts.push(buildBotRoundPrompt({ ...opts, ...delivery }));
    }
  }
  return prompts;
}

function instruction(language: string): string {
  return `Write hypothesis, finding, shifts[].because, summary and quip in ${language}. Keep tool names, argument names and enum values, and text quoted from a frame, as they are.`;
}

// Value: protects=only the journal language changes, not tools, tone or camera instructions;
// fails_when=any mode ignores the setting or changes more than one line; seam=shipped prompt files.
test('Intuit, NMPZ and Detective brain prompts default to English and change just one line', () => {
  const defaults = guessingPrompts();
  for (const prompt of defaults) {
    expect(prompt.split('\n').filter((line) => line === instruction('English'))).toHaveLength(1);
  }
  for (const { id, englishName } of REPLY_LANGUAGES) {
    expect(guessingPrompts(id)).toEqual(
      defaults.map((prompt) => prompt.replace(instruction('English'), instruction(englishName))),
    );
  }
});

// Value: protects=the eyes' English-only reports and the place guard; fails_when=the eyes receive
// a reply-language directive, even via options shared with the brain; seam=production prompt builder.
test('every reply language leaves the Detective eyes unchanged, including NMPZ and files', () => {
  for (const mode of modes) {
    for (const fileDelivery of [true, false]) {
      const opts = { ...mode, fileDelivery };
      const eyes = buildDetectiveEyesPrompt(opts);
      expect(eyes).toContain(
        'Always write your report and answers in the language of these instructions',
      );
      expect(eyes).not.toContain('Write hypothesis');
      for (const { id, englishName } of REPLY_LANGUAGES) {
        const withLanguage = { ...opts, replyLanguage: id };
        const rendered = buildDetectiveEyesPrompt(withLanguage);
        expect(rendered).toBe(eyes);
        expect(rendered).not.toContain(englishName);
      }
    }
  }
});
