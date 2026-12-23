import { visionSubject } from '$shared/play-style';
import type { HarnessCatalogEntry } from '$shared/protocol';
import type { BotSlotConfig } from '$shared/storage-schemas';

/** A Detective tests its eyes, not the model making the guess. */
export function currentVisionCheck(slot: BotSlotConfig, catalog: readonly HarnessCatalogEntry[]) {
  const check = slot.lastVisionCheck;
  const target = visionSubject(slot);
  if (target.harness === 'api') {
    const api = catalog.find((entry) => entry.id === 'api');
    const model = api?.apiModels?.find((entry) => entry.id === target.model);
    if (
      !api?.available ||
      !api.models.includes(target.model) ||
      !model?.checkId ||
      model.checkId !== check?.apiCheckId
    )
      return undefined;
  }
  return check &&
    check.model === target.model &&
    check.effort === target.effort &&
    check.imageSize === slot.imageSize
    ? check
    : undefined;
}
