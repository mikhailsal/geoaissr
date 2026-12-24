import { LATE_PIN_GRACE_MS } from '../../shared/round-timing.ts';
import type { ShellDeps, RoomShell } from './shell.ts';
import type { EngineEffect } from './types.ts';

interface TimerContext {
  deps: ShellDeps;
  timers: TimerRegistry;
  nowFn: () => number;
  isDisposed: () => boolean;
  dispatch: RoomShell['dispatch'];
}

export interface TimerRegistry {
  panoTimeout: ReturnType<typeof setTimeout> | null;
  countdown: ReturnType<typeof setTimeout> | null;
  deadline: ReturnType<typeof setTimeout> | null;
  ghost: ReturnType<typeof setTimeout> | null;
  botBudgets: Map<string, ReturnType<typeof setTimeout>>;
  guestSeatExpiries: Map<string, ReturnType<typeof setTimeout>>;
}

export function createTimerRegistry(): TimerRegistry {
  return {
    panoTimeout: null,
    countdown: null,
    deadline: null,
    ghost: null,
    botBudgets: new Map(),
    guestSeatExpiries: new Map(),
  };
}
export function clearTimer(t: ReturnType<typeof setTimeout> | null): null {
  if (t !== null) clearTimeout(t);
  return null;
}
export function clearAllTimers(timers: TimerRegistry): void {
  timers.panoTimeout = clearTimer(timers.panoTimeout);
  timers.countdown = clearTimer(timers.countdown);
  timers.deadline = clearTimer(timers.deadline);
  timers.ghost = clearTimer(timers.ghost);
  for (const t of timers.botBudgets.values()) clearTimeout(t);
  timers.botBudgets.clear();
  for (const t of timers.guestSeatExpiries.values()) clearTimeout(t);
  timers.guestSeatExpiries.clear();
}
function scheduleDelay(
  ctx: TimerContext,
  atMs: number,
  fn: () => void,
): ReturnType<typeof setTimeout> {
  const delayMs = Math.max(0, atMs - ctx.nowFn());
  return setTimeout(() => {
    if (!ctx.isDisposed()) fn();
  }, delayMs);
}
type ScheduleEffect = Extract<
  EngineEffect,
  {
    type:
      | 'schedule_pano_timeout'
      | 'schedule_countdown'
      | 'schedule_ghost'
      | 'schedule_deadline'
      | 'schedule_guest_seat_expiry';
  }
>;

export function cancelGuestSeatExpiry(timers: TimerRegistry, playerId: string): void {
  const existing = timers.guestSeatExpiries.get(playerId);
  if (existing) clearTimeout(existing);
  timers.guestSeatExpiries.delete(playerId);
}
export function runScheduleEffect(ctx: TimerContext, effect: ScheduleEffect): void {
  const { timers } = ctx;
  if (effect.type === 'schedule_ghost') {
    const { matchId, gen, roundNumber, index } = effect;
    timers.ghost = clearTimer(timers.ghost);
    const timer = scheduleDelay(ctx, effect.atMs, () => {
      if (timer !== timers.ghost) return;
      timers.ghost = null;
      ctx.dispatch({ type: 'ghost_tick', matchId, gen, roundNumber, index });
    });
    timers.ghost = timer;
    return;
  }
  if (effect.type === 'schedule_guest_seat_expiry') {
    cancelGuestSeatExpiry(timers, effect.playerId);
    timers.guestSeatExpiries.set(
      effect.playerId,
      scheduleDelay(ctx, effect.atMs, () => {
        timers.guestSeatExpiries.delete(effect.playerId);
        ctx.dispatch({ type: 'expire_disconnected_guest', playerId: effect.playerId });
      }),
    );
    return;
  }
  if (effect.type === 'schedule_pano_timeout') {
    timers.countdown = clearTimer(timers.countdown);
    timers.panoTimeout = clearTimer(timers.panoTimeout);
    timers.panoTimeout = scheduleDelay(ctx, effect.atMs, () => {
      ctx.dispatch({ type: 'pano_load_timeout', matchId: effect.matchId, gen: effect.gen });
    });
    return;
  }
  if (effect.type === 'schedule_countdown') {
    timers.panoTimeout = clearTimer(timers.panoTimeout);
    timers.countdown = clearTimer(timers.countdown);
    timers.countdown = scheduleDelay(ctx, effect.atMs, () => {
      ctx.dispatch({ type: 'countdown_done', matchId: effect.matchId, gen: effect.gen });
    });
    return;
  }
  scheduleDeadline(ctx, effect);
}
function scheduleDeadline(
  ctx: TimerContext,
  effect: Extract<EngineEffect, { type: 'schedule_deadline' }>,
) {
  const { timers } = ctx;
  if (effect.kind === 'bot_budget' && effect.botId) {
    const prev = timers.botBudgets.get(effect.botId);
    if (prev) clearTimeout(prev);
    const bId = effect.botId;
    timers.botBudgets.set(
      bId,
      scheduleDelay(ctx, effect.atMs, () => {
        ctx.dispatch({
          type: 'deadline_tick',
          matchId: effect.matchId,
          gen: effect.gen,
          kind: 'bot_budget',
          botId: bId,
        });
      }),
    );
    return;
  }
  timers.deadline = clearTimer(timers.deadline);
  const { matchId, gen, kind, atMs } = effect;
  const fireAt = kind === 'round' ? atMs + (ctx.deps.latePinGraceMs ?? LATE_PIN_GRACE_MS) : atMs;
  const timer = scheduleDelay(ctx, fireAt, () => {
    if (timer !== timers.deadline) return;
    timers.deadline = null;
    const finish = () => ctx.dispatch({ type: 'deadline_tick', matchId, gen, kind });
    const collecting = kind === 'round' ? ctx.deps.collectRoundPins?.(gen) : undefined;
    if (collecting) {
      void collecting.then((shouldScore) => {
        if (shouldScore) finish();
      });
    } else finish();
  });
  timers.deadline = timer;
}
