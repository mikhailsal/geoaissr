import {
  MOVE_DISTANCE_MAX_M,
  QUIP_MAX_LEN,
  type BotImageSize,
  type PersonalityPreset,
} from '../../shared/bot-tools.ts';
import { replyLanguageName, type ReplyLanguage } from '../../shared/reply-languages.ts';
import { loadPrompt } from './prompt-files.ts';

const PRESET_TONE: Record<PersonalityPreset, string> = {
  neutral: 'Calm, precise and professional.',
  braggart: 'Confident, a little cocky and eager to win.',
  humble: 'Modest, cautious and polite.',
  scientist: 'Analytical, focusing on facts: road markings, architecture, climate and signs.',
};

function sanitizeSingleLine(raw: string, maxLen: number): string {
  let cleaned = '';
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    cleaned += code < 32 || code === 127 ? ' ' : ch;
  }
  return cleaned.replace(/\s+/g, ' ').replace(/[«»]/g, '"').trim().slice(0, maxLen);
}

export function sanitizePersonalityText(raw: string): string {
  return sanitizeSingleLine(raw, 200);
}

/** The tone of a bot's summary and quip: the preset, plus the host's own words when given. */
export function buildToneLine(preset: PersonalityPreset, personalityText: string): string {
  const customTone = sanitizePersonalityText(personalityText);
  return customTone ? `${PRESET_TONE[preset]} Quip style: «${customTone}».` : PRESET_TONE[preset];
}

/** The values the Intuit template may use; see `prompts/intuit.txt`. */
export function buildBotRoundPrompt(opts: {
  botName: string;
  regionLabelRu: string;
  moveEnabled: boolean;
  nmpz?: boolean;
  moveLimit: number;
  budgetSec: number;
  personalityPreset: PersonalityPreset;
  personalityText: string;
  deliveryMode: 'mcp' | 'file';
  apiDelivery?: boolean;
  replyLanguage?: ReplyLanguage;
}): string {
  return loadPrompt(opts.nmpz ? 'nmpz.txt' : 'intuit.txt', {
    botName: sanitizeSingleLine(opts.botName, 24) || 'Bot',
    regionLabel: opts.regionLabelRu,
    replyLanguage: replyLanguageName(opts.replyLanguage ?? 'en'),
    moveEnabled: opts.moveEnabled,
    moveLimit: opts.moveLimit,
    budgetSec: opts.budgetSec,
    moveDistanceMax: MOVE_DISTANCE_MAX_M,
    quipMaxLen: QUIP_MAX_LEN,
    toneLine: buildToneLine(opts.personalityPreset, opts.personalityText),
    fileDelivery: opts.deliveryMode === 'file',
    apiDelivery: opts.apiDelivery ?? false,
  });
}

export function buildVisionCheckPrompt(
  deliveryMode: 'mcp' | 'file',
  imageSize: BotImageSize,
): string {
  const readInstruction =
    deliveryMode === 'file'
      ? 'Read the saved file in the working directory with read_file.'
      : 'Inspect the image you receive after calling observe.';
  return [
    `Vision self-check (${imageSize}px).`,
    `1. Call observe().`,
    `2. ${readInstruction}`,
    `3. The image shows a four-digit code in large print. Call final_guess with lat=0 and lng=0. Start summary with the exact four-digit code and describe what you see in finding.`,
  ].join('\n');
}
