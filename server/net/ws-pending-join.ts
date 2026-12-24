import type { ClientMessage } from '../../shared/protocol.ts';
import { newBotDefaults } from '../engine/lobby.ts';
import { startDisplacesJoin } from '../rooms/activity.ts';
import type { CoordCtx } from './ws.ts';

export function displacesPendingJoin(ctx: CoordCtx, msg: ClientMessage, playerId: string): boolean {
  const state = ctx.shell.getState();
  const reservesSeat =
    msg.type === 'add_ghost' ||
    (state.ghostMode &&
      ((msg.type === 'add_bot' && newBotDefaults(state).enabled) ||
        (msg.type === 'update_bot' &&
          msg.patch.enabled &&
          !state.settings.bots.find((b) => b.id === msg.botId)?.enabled)));
  if (msg.type !== 'start_match' && !reservesSeat) return false;
  if (msg.type !== 'add_ghost' && !state.players[playerId]?.isHost) return false;
  const pending = [...ctx.pendingJoinRoles.keys()].filter((s) => ctx.sockets.has(s)).length;
  return startDisplacesJoin(state, pending, ctx.accountMembers, !!reservesSeat);
}
