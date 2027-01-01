import { indexTranslations } from './catalog.ts';
import { engine, translateEngine } from './engine.ts';
import { rules, translateRules } from './rules.ts';
import { vision, translateVision } from './vision.ts';
import { wire, translateWire } from './wire.ts';

const exactMessages = indexTranslations(wire.ru, vision.ru, engine.ru, rules.ru);

/** Only for complete system messages, never player names, bot replies or journal entries. */
export function russianServiceMessage(message: string): string {
  return (
    exactMessages.get(message) ??
    translateWire(message) ??
    translateVision(message) ??
    translateEngine(message) ??
    translateRules(message) ??
    message
  );
}
