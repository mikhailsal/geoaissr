import { apiRoleProblem } from './play-style.ts';
import type { HarnessCatalogEntry } from './protocol.ts';
import type { BotSlotConfig } from './storage-schemas.ts';

/** Extra start requirements for API opponents. Ordinary CLI checks stay advisory. */
export function apiStartProblem(
  slot: BotSlotConfig,
  catalog: readonly HarnessCatalogEntry[],
): string | undefined {
  const problem = apiRoleProblem(slot);
  if (problem || slot.harness !== 'api') return problem;

  const entry = catalog.find((item) => item.id === 'api');
  const model = entry?.apiModels?.find((item) => item.id === slot.model);
  if (!entry?.available || !entry.models.includes(slot.model) || !model?.checkId) {
    return 'Модель API недоступна. Выберите другую модель.';
  }

  const check = slot.lastVisionCheck;
  if (
    !check?.passed ||
    check.apiCheckId !== model.checkId ||
    check.model !== slot.model ||
    check.effort !== slot.effort ||
    check.imageSize !== slot.imageSize
  ) {
    return 'Перед игрой нажмите «Проверить зрение» и дождитесь успешной проверки модели API.';
  }
  return undefined;
}
