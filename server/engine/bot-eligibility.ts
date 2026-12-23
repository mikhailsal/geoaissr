import { apiStartProblem } from '../../shared/api-opponents.ts';
import { apiRoleProblem, roundHarnessProblem } from '../../shared/play-style.ts';
import type { HarnessCatalogEntry } from '../../shared/protocol.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import type { RoomState } from './types.ts';

/** Before sending even a vision challenge, require an explicit, available API route. */
export function apiModelCheckId(
  slot: BotSlotConfig,
  catalog: readonly HarnessCatalogEntry[],
): string | undefined {
  if (slot.harness !== 'api' || apiRoleProblem(slot)) return undefined;
  const api = catalog.find((entry) => entry.id === 'api');
  if (!api?.available || !api.models.includes(slot.model)) return undefined;
  return api.apiModels?.find((model) => model.id === slot.model)?.checkId;
}

/** The same admission rule at match start and when assembling each round. */
export function botStartProblem(slot: BotSlotConfig, state: RoomState): string | undefined {
  const catalog = state.availableHarnesses;
  if (state.fakeMode && slot.harness === 'api') return 'В тестовой игре модели API недоступны.';
  const apiProblem = apiStartProblem(slot, catalog);
  if (apiProblem) return `ИИ-бот «${slot.name}»: ${apiProblem}`;
  if (roundHarnessProblem(slot, state.settings.roundDurationSec, catalog)) {
    return `ИИ-бот «${slot.name}» недоступен в текущей среде`;
  }
  return undefined;
}
