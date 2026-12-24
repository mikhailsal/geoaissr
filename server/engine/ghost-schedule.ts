import { selectedCameraModes, type CameraMode } from '../../shared/camera.ts';
import { isDynamicGoal } from '../../shared/match-goals.ts';
import type { GhostDraw } from './ghost-pool.ts';
import type { RoomState } from './types.ts';

type Edges = ReadonlyMap<CameraMode, readonly GhostDraw[]>;

/** Camera cycles come from the lobby, not a second independent shuffle. */
export function ghostSlots(state: RoomState): readonly CameraMode[] {
  const modes = selectedCameraModes(state.settings);
  const count = isDynamicGoal(state.settings) ? modes.length : state.settings.rounds;
  const first = modes[0];
  if (modes.length === 1 && first) return Array.from({ length: count }, () => first);
  const schedule = state.cameraSchedule;
  return schedule && schedule.length >= count ? schedule.slice(0, count) : [];
}

export interface GhostPlan {
  profiles: Record<string, string>;
  edges: Edges;
  fixed?: readonly CameraMode[];
  reserved: readonly GhostDraw[];
  used: ReadonlySet<string>;
  nextRound: number;
}

function shuffled(draws: readonly GhostDraw[]): GhostDraw[] {
  const result: GhostDraw[] = [];
  for (const draw of draws) {
    const index = Math.floor(Math.random() * (result.length + 1));
    result.push(result[index] ?? draw);
    result[index] = draw;
  }
  return result;
}

/** A shared panorama may need to move to a more constrained slot. Never relax its camera. */
function assign(
  edges: Edges,
  slots: readonly CameraMode[],
  used: ReadonlySet<string>,
  allowPrefix = false,
) {
  const owners = new Map<string, number>();
  const assignment: GhostDraw[] = [];
  function place(index: number, seen: Set<string>): boolean {
    const mode = slots[index];
    if (!mode) return false;
    for (const draw of edges.get(mode) ?? []) {
      const { panoId } = draw.candidate;
      if (used.has(panoId) || seen.has(panoId)) continue;
      seen.add(panoId);
      const previous = owners.get(panoId);
      if (previous !== undefined && !place(previous, seen)) continue;
      owners.set(panoId, index);
      assignment[index] = draw;
      return true;
    }
    return false;
  }
  for (let i = 0; i < slots.length; i++) {
    // A failed augmenting path leaves the longest playable prefix intact.
    if (!place(i, new Set())) return allowPrefix ? assignment : undefined;
  }
  return assignment;
}

export function reserveGhostRounds(
  profiles: Record<string, string>,
  state: RoomState,
  pool: Edges,
): GhostPlan | undefined {
  const slots = ghostSlots(state);
  if (!slots.length) return;
  const fixed = isDynamicGoal(state.settings) ? undefined : slots;
  const edges = new Map<CameraMode, GhostDraw[]>();
  for (const [mode, draws] of pool) edges.set(mode, shuffled(draws));
  const used = new Set<string>();
  const reserved = assign(edges, fixed ?? slots.slice(0, 1), used);
  if (reserved) return { profiles, edges, fixed, reserved, used, nextRound: 1 };
}

/** A retry of an unavailable scene consumes its panorama but not its camera slot.
 * Transient retries reuse the caller's pending draw instead of calling this function. */
export function drawGhost(
  plan: GhostPlan,
  state: RoomState,
  roundNumber: number,
): { draw: GhostDraw; plan: GhostPlan } | undefined {
  const { fixed, used, edges, nextRound } = plan;
  if (roundNumber < 1 || (roundNumber !== nextRound && roundNumber !== nextRound - 1)) return;
  let reserved = plan.reserved;
  if (fixed && roundNumber !== nextRound) {
    // Only a provider miss during loading can shorten a validated fixed schedule.
    const allowPrefix = state.phase === 'ROUND_LOADING';
    reserved = assign(edges, fixed.slice(roundNumber - 1), used, allowPrefix) ?? [];
  } else if (!fixed) {
    const slot = state.cameraSchedule
      ? state.cameraSchedule[roundNumber - 1]
      : ghostSlots(state)[0];
    if (!slot) return;
    reserved = assign(edges, [slot], used) ?? [];
  }
  const [draw, ...rest] = reserved;
  if (!draw) return;
  return {
    draw,
    plan: {
      ...plan,
      reserved: rest,
      used: new Set(used).add(draw.candidate.panoId),
      nextRound: roundNumber + 1,
    },
  };
}
