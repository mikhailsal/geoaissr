import { visionSubject } from '$shared/play-style';
import type { BotSlotConfig } from '$shared/storage-schemas';

/** A Detective tests its eyes, not the model making the guess. */
export function currentVisionCheck(slot: BotSlotConfig) {
  const check = slot.lastVisionCheck;
  const target = visionSubject(slot);
  return check &&
    check.model === target.model &&
    check.effort === target.effort &&
    check.imageSize === slot.imageSize
    ? check
    : undefined;
}
