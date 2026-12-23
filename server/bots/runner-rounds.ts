import type { ActiveBotHandle } from './process.ts';
import type { BotRunner } from './runner-types.ts';

export type RoundLaunch = Parameters<BotRunner['startRoundBots']>[0];
type RoundControls = Pick<
  BotRunner,
  'startRoundBots' | 'stopBot' | 'stopAll' | 'releaseObserve' | 'setRoundDeadline'
>;

interface Observe {
  startedAt: number;
  blinkEndsAt?: number;
}

interface PendingRound extends RoundLaunch {
  observe?: Observe;
  deadline?: number;
  cancelled: Set<string>;
}

function matches(
  round: Pick<RoundLaunch, 'matchId' | 'gen' | 'roundNumber'>,
  matchId: string,
  gen: number,
  roundNumber: number,
): boolean {
  return round.matchId === matchId && round.gen === gen && round.roundNumber === roundNumber;
}

function release(handle: ActiveBotHandle, observe: Observe): void {
  handle.setStartedAt(observe.startedAt);
  handle.releaseObserve(observe.blinkEndsAt);
}

/** A room has one generation of bot processes, including those still shutting down. */
export function createRoundRunner(opts: {
  activeHandles: Map<string, ActiveBotHandle>;
  launch: (round: RoundLaunch, slot: RoundLaunch['bots'][number]) => void;
  stop: (handle: ActiveBotHandle, reason: string) => Promise<void>;
  isClosed: () => boolean;
}): RoundControls {
  const { activeHandles } = opts;
  const draining = new Map<ActiveBotHandle, Promise<void>>();
  let pending: PendingRound | undefined;

  function launchReadyRound(): void {
    const round = pending;
    if (!round || draining.size || opts.isClosed()) return;
    for (const slot of round.bots) {
      if (pending !== round) return;
      if (round.cancelled.has(slot.id)) continue;
      opts.launch(round, slot);
      const handle = activeHandles.get(slot.id);
      if (!handle || !matches(handle, round.matchId, round.gen, round.roundNumber)) continue;
      if (round.observe) release(handle, round.observe);
      if (round.deadline !== undefined) handle.setRoundDeadline?.(round.deadline);
    }
    if (pending === round) pending = undefined;
  }

  function stop(handle: ActiveBotHandle, reason: string): void {
    if (draining.has(handle)) return;
    const done = () => {
      draining.delete(handle);
      launchReadyRound();
    };
    draining.set(handle, opts.stop(handle, reason).then(done, done));
  }

  return {
    startRoundBots(round) {
      if (opts.isClosed()) return;
      // A preparation retry can supersede a generation without a preceding stopAll.
      pending = { ...round, cancelled: new Set() };
      for (const handle of activeHandles.values()) stop(handle, 'superseded');
      launchReadyRound();
    },
    releaseObserve(matchId, gen, roundNumber, blinkEndsAt) {
      const observe = { startedAt: Date.now(), blinkEndsAt };
      if (pending && matches(pending, matchId, gen, roundNumber)) pending.observe = observe;
      for (const handle of activeHandles.values()) {
        if (matches(handle, matchId, gen, roundNumber)) release(handle, observe);
      }
    },
    setRoundDeadline(matchId, gen, roundNumber, atMs) {
      if (pending && matches(pending, matchId, gen, roundNumber)) pending.deadline = atMs;
      for (const handle of activeHandles.values()) {
        if (matches(handle, matchId, gen, roundNumber)) handle.setRoundDeadline?.(atMs);
      }
    },
    stopBot(matchId, gen, botId, reason) {
      if (pending?.matchId === matchId && pending.gen === gen) pending.cancelled.add(botId);
      const handle = activeHandles.get(botId);
      if (handle?.matchId === matchId && handle.gen === gen) stop(handle, reason);
    },
    async stopAll(reason) {
      pending = undefined;
      for (const handle of activeHandles.values()) stop(handle, reason);
      await Promise.allSettled(draining.values());
    },
  };
}
