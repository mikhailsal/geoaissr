import { wire } from '../../shared/i18n/wire.ts';
import type { AckResult, ClientMessage, ServerMessage } from '../../shared/protocol.ts';
import type { RoomShell } from '../engine/shell.ts';
import { apiStartProblem } from '../../shared/api-opponents.ts';
import { apiModelCheckId } from '../engine/bot-eligibility.ts';
import { apiRoleProblem, visionSubject } from '../../shared/play-style.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import type { BotRunner, VisionCheckOutcome } from '../bots/runner-types.ts';

export interface VisionCheckActionDeps {
  shell: RoomShell;
  botRunner?: BotRunner;
  inflightVisionChecks: Set<string>;
  playerId: string;
  msg: Extract<ClientMessage, { type: 'check_bot_vision' }>;
  sendAck: (result: AckResult, message?: string) => void;
  onVisionResult?: (msg: Extract<ServerMessage, { type: 'vision_check_result' }>) => void;
}

/** The check tested one process (the eyes of a Detective): it counts while that one is unchanged. */
function sameVisionSubject(tested: BotSlotConfig, live: BotSlotConfig): boolean {
  const a = visionSubject(tested);
  const b = visionSubject(live);
  return (
    a.harness === b.harness &&
    a.model === b.model &&
    a.effort === b.effort &&
    tested.imageSize === live.imageSize
  );
}

async function visionOutcome(runner: BotRunner, slot: BotSlotConfig): Promise<VisionCheckOutcome> {
  try {
    return await runner.runVisionCheck(slot);
  } catch (err) {
    // An API launch exception can contain private configuration. Do not persist or echo it.
    const message =
      slot.harness === 'api'
        ? wire.en.visionStartFailed
        : err instanceof Error
          ? err.message
          : String(err);
    return { passed: false, elapsedMs: 0, message };
  }
}

function recordVisionCheck(
  shell: RoomShell,
  snap: BotSlotConfig,
  apiCheckId: string | undefined,
  outcome: VisionCheckOutcome,
): BotSlotConfig['lastVisionCheck'] {
  const tested = visionSubject(snap);
  const check = {
    passed: outcome.passed,
    elapsedMs: outcome.elapsedMs,
    model: tested.model,
    effort: tested.effort,
    imageSize: snap.imageSize,
    ...(apiCheckId ? { apiCheckId } : {}),
    error: outcome.passed ? undefined : outcome.message,
    checkedAt: new Date().toISOString(),
  };
  if (shell.dispatch({ type: 'update_bot_vision_check', botId: snap.id, check }) === 'invalid')
    return undefined;
  return check;
}

function rejectStaleApiCheck({ shell, msg, sendAck, onVisionResult }: VisionCheckActionDeps): void {
  sendAck('invalid');
  onVisionResult?.({
    type: 'vision_check_result',
    serverNow: Date.now(),
    botId: msg.botId,
    passed: false,
    elapsedMs: 0,
    message: wire.en.modelListChanged,
  });
  // Republish the current lobby without changing settings or the previous check.
  const { quotaSummary, quotaWarning } = shell.getState();
  shell.dispatch({ type: 'quota_updated', quotaSummary, quotaWarning });
}

/** Validate host authority, deduplicate in-flight checks per slot, and launch async vision check. */
export function handleVisionCheckMsg(deps: VisionCheckActionDeps): void {
  const { shell, botRunner, inflightVisionChecks, playerId, msg, sendAck } = deps;
  const st = shell.getState();
  if (!st.players[playerId]?.isHost) {
    sendAck('forbidden');
    return;
  }
  const slot = st.settings.bots.find((b) => b.id === msg.botId);
  if (st.phase !== 'LOBBY' || !slot || !botRunner) {
    sendAck('invalid');
    return;
  }
  const apiCheckId = apiModelCheckId(slot, st.availableHarnesses);
  if (apiRoleProblem(slot) || (slot.harness === 'api' && st.fakeMode)) {
    sendAck('invalid');
    return;
  }
  if (msg.apiCheckId !== apiCheckId || (slot.harness === 'api' && !apiCheckId)) {
    rejectStaleApiCheck(deps);
    return;
  }
  if (inflightVisionChecks.has(slot.id)) {
    sendAck('ok');
    return;
  }

  const snap = { ...slot };
  inflightVisionChecks.add(snap.id);
  // A match must not start on the old pass while the replacement check is pending.
  const previous =
    apiCheckId && !apiStartProblem(snap, st.availableHarnesses) ? snap.lastVisionCheck : undefined;
  let pending: BotSlotConfig['lastVisionCheck'];
  if (apiCheckId && snap.lastVisionCheck?.passed) {
    pending = recordVisionCheck(shell, snap, apiCheckId, {
      passed: false,
      elapsedMs: 0,
      message: wire.en.visionRecheckIncomplete,
    });
    if (!pending) {
      inflightVisionChecks.delete(snap.id);
      sendAck('invalid', wire.en.botLibrarySaveFailed);
      return;
    }
  }
  sendAck('ok');
  void finishVisionCheck(deps, botRunner, snap, apiCheckId, previous, pending).catch(() => {
    // Ignore dispatch errors if the room coordinator is shutting down.
  });
}

async function finishVisionCheck(
  { shell, inflightVisionChecks, onVisionResult }: VisionCheckActionDeps,
  botRunner: BotRunner,
  snap: BotSlotConfig,
  apiCheckId: string | undefined,
  previous: BotSlotConfig['lastVisionCheck'],
  pending: BotSlotConfig['lastVisionCheck'],
) {
  const outcome = await visionOutcome(botRunner, snap);
  inflightVisionChecks.delete(snap.id);
  const cur = shell.getState();
  const live = cur.settings.bots.find((b) => b.id === snap.id);
  const current =
    cur.phase === 'LOBBY' &&
    live &&
    sameVisionSubject(snap, live) &&
    !apiRoleProblem(live) &&
    apiModelCheckId(live, cur.availableHarnesses) === apiCheckId;
  let failed = false;
  if (current && !outcome.skipped) {
    failed = !recordVisionCheck(shell, snap, apiCheckId, outcome);
  } else if (
    current &&
    outcome.skipped === 'launch_limit' &&
    previous &&
    pending &&
    live.lastVisionCheck === pending
  ) {
    // No launch took place. Only undo this request's own pending revocation.
    failed =
      shell.dispatch({ type: 'update_bot_vision_check', botId: snap.id, check: previous }) ===
      'invalid';
  }
  onVisionResult?.({
    type: 'vision_check_result',
    serverNow: Date.now(),
    botId: snap.id,
    passed: !failed && !!current && outcome.passed,
    elapsedMs: outcome.elapsedMs,
    message: failed
      ? wire.en.botLibrarySaveFailed
      : current || outcome.skipped
        ? outcome.message
        : wire.en.slotChanged,
  });
}
