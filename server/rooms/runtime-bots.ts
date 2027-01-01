import { wire } from '../../shared/i18n/wire.ts';
import { vision } from '../../shared/i18n/vision.ts';
import { MAX_BOTS, type HarnessCatalogEntry } from '../../shared/protocol.ts';
import { harnessProblem } from '../../shared/play-style.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import { HttpError } from '../accounts/http-request.ts';
import { apiModelCheckId } from '../engine/bot-eligibility.ts';
import type { EngineEvent } from '../engine/types.ts';
import type { AppPaths } from '../paths.ts';
import { openBotLibrary } from '../storage/bot-library.ts';

/** A room can seat fewer opponents than the host wants, even if all are available today. */
function projectSlots(saved: BotSlotConfig[], catalog: readonly HarnessCatalogEntry[]) {
  let seats = MAX_BOTS;
  return structuredClone(saved).map((slot) => {
    const problem =
      harnessProblem(slot, catalog) ??
      (slot.harness === 'api' && !apiModelCheckId(slot, catalog)
        ? vision.en.unavailable
        : undefined);
    if (problem) return { ...slot, enabled: false, disabledReason: problem };
    delete slot.disabledReason;
    if (slot.enabled && seats-- <= 0) slot.enabled = false;
    return slot;
  });
}

// Never promote a temporary room restriction to a preference. A request to disable an
// already unavailable slot is significant even though the projected value did not change.
function savedSlot(slot: BotSlotConfig, previous: BotSlotConfig | undefined, event: EngineEvent) {
  const next = { ...slot };
  if (previous) next.enabled = previous.enabled;
  if (
    event.type === 'update_bot' &&
    event.botId === slot.id &&
    typeof event.patch.enabled === 'boolean'
  ) {
    next.enabled = event.patch.enabled;
  }
  if (previous?.disabledReason !== undefined) next.disabledReason = previous.disabledReason;
  else delete next.disabledReason;
  return next;
}

export function openRoomBots(
  paths: AppPaths,
  ownerId: string,
  isOwner: boolean,
  seed: BotSlotConfig[] | null,
  catalog: readonly HarnessCatalogEntry[],
) {
  try {
    const library = openBotLibrary(paths, ownerId, isOwner, seed);
    let saved = library.bots;
    return {
      saved,
      bots: projectSlots(saved, catalog),
      commitBots(event: EngineEvent, bots: BotSlotConfig[]) {
        const next = structuredClone(bots).map((slot) =>
          savedSlot(
            slot,
            saved.find((b) => b.id === slot.id),
            event,
          ),
        );
        library.commit(next);
        saved = next;
      },
    };
  } catch {
    throw new HttpError(500, wire.en.botLibraryOpenFailed);
  }
}
