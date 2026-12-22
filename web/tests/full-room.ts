import type { BotSlotConfig } from '../../shared/storage-schemas';

// Deliberately share a preferred color. Playing avatars must still be distinguishable.
export function roomBots({ includeReserve = false } = {}): BotSlotConfig[] {
  return Array.from({ length: includeReserve ? 12 : 11 }, (_, index): BotSlotConfig => ({
    id: `full-${index}`,
    name: index === 0 ? 'Север' : `Поиск ${index}`,
    color: 'p-4',
    enabled: index < 11,
    harness: 'claude',
    model: 'haiku',
    effort: 'low',
    moveLimit: 1,
    imageSize: 400,
    budgetSec: 60,
    difficultyPreset: 'amateur',
    personalityPreset: 'neutral',
    personalityText: '',
  }));
}
