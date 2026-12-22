import type { ServerWebSocket } from 'bun';
import type { ClientMessage } from '../../shared/protocol.ts';
import { telemetryMessageSchema, type TelemetryReport } from '../../shared/telemetry.ts';
import {
  cleanTelemetryName,
  cleanTelemetryStack,
  cleanTelemetryText,
} from '../../shared/telemetry-sanitize.ts';
import type { ServerLogger } from '../log.ts';
import type { CoordCtx, WsClientData } from './ws.ts';

type Socket = ServerWebSocket<WsClientData>;
type MapsMessage = Extract<ClientMessage, { type: 'client_error' }>;
const MAP_CODES = new Set([
  'missing_key',
  'gm_authFailure',
  'guess_map_load',
  'results_map_load',
  'street_view_load',
  'UNKNOWN_ERROR',
  'ZERO_RESULTS',
  'REQUEST_DENIED',
  'OVER_QUERY_LIMIT',
  'INVALID_REQUEST',
]);

interface Budget {
  until: number;
  attempts: number;
  maps: number;
  errors: Map<string, number>;
}

// Keep a minute of history across tab replacement and seat re-enrollment. Refuse new
// reporters rather than evict a live budget when the room sees heavy profile churn.
function createBudgets() {
  const budgets = new Map<string, Budget>();
  return (key: string): Budget | undefined => {
    const now = Date.now();
    const current = budgets.get(key);
    if (current && current.until > now) return current;
    if (budgets.size >= 256) {
      for (const [id, budget] of budgets) if (budget.until <= now) budgets.delete(id);
      if (budgets.size >= 256) return;
    }
    const fresh: Budget = { until: now + 60000, attempts: 0, maps: 0, errors: new Map() };
    budgets.set(key, fresh);
    return fresh;
  };
}

function cleanReport(report: TelemetryReport, redact: (text: string) => string): TelemetryReport {
  switch (report.kind) {
    case 'setup':
      return {
        ...report,
        browser: cleanTelemetryText(redact(report.browser), 80),
        os: cleanTelemetryText(redact(report.os), 80),
      };
    case 'renderer':
      return {
        ...report,
        gpu: report.gpu === null ? null : cleanTelemetryText(redact(report.gpu), 160),
      };
    case 'error':
      return {
        ...report,
        message: cleanTelemetryText(redact(report.message), 200),
        stack: cleanTelemetryStack(redact(report.stack)),
      };
    case 'fps':
      return report;
  }
}

function admitReport(budget: Budget, report: TelemetryReport): boolean {
  if (report.kind !== 'error') return true;
  const key = JSON.stringify([report.screen, report.source, report.message, report.stack]);
  // A second report is a count delta, not a retransmission. Allow clock jitter
  // around the client's 30 s delay but reject immediate duplicates even on reconnect.
  const eligibleAt = budget.errors.get(key);
  if (eligibleAt !== undefined) {
    if (Date.now() < eligibleAt) return false;
    budget.errors.set(key, budget.until);
    return true;
  }
  if (budget.errors.size >= 10) return false;
  budget.errors.set(key, Date.now() + 15_000);
  return true;
}

function activePlayer(ctx: CoordCtx, ws: Socket) {
  const data = ws.data;
  if (
    ws.readyState !== 1 ||
    !data.authenticated ||
    !data.playerId ||
    data.pendingProfileEnrollment ||
    !ctx.sockets.has(ws)
  )
    return;
  const player = ctx.shell.getState().players[data.playerId];
  if (!player?.connected || player.leftRoom || player.profileId !== data.profileId) return;
  if (data.accountRoom && data.accountRoom.profileId !== player.profileId) return;
  return player;
}

export function createTelemetryRecorder(logger: ServerLogger) {
  const budgetFor = createBudgets();
  const setupSent = new WeakSet<Socket>();
  return (ctx: CoordCtx, ws: Socket, input: { telemetry: unknown } | { maps: MapsMessage }) => {
    try {
      const player = activePlayer(ctx, ws);
      if (!player) return;
      const budget = budgetFor(player.profileId ?? player.id);
      if (!budget) return;
      const redact = (value: string) => {
        const session = ws.data.accountRoom?.sessionId;
        const text = session ? value.replaceAll(session, '[redacted]') : value;
        return logger.redact(text.replaceAll(player.secret, '[redacted]'));
      };
      const identity = () => ({
        playerId: player.id,
        name: cleanTelemetryName(redact(player.name)),
        connectionId: ws.data.connId,
      });
      if ('maps' in input) {
        const { source, code } = input.maps;
        if (code === 'OK' || budget.maps >= 10) return;
        budget.maps++;
        logger.log('client_error', {
          ...identity(),
          source,
          code: MAP_CODES.has(code) ? code : 'unknown',
        });
        return;
      }
      if (budget.attempts >= 30) return;
      budget.attempts++;
      const parsed = telemetryMessageSchema.safeParse(input.telemetry);
      if (!parsed.success) return;
      if (parsed.data.report.kind === 'setup') {
        if (setupSent.has(ws)) return;
        setupSent.add(ws);
      }
      const report = cleanReport(parsed.data.report, redact);
      if (!admitReport(budget, report)) return;
      logger.log('client_telemetry', {
        ...identity(),
        version: cleanTelemetryText(redact(parsed.data.version), 40),
        report,
      });
    } catch {
      // Diagnostics must never interrupt play, including Maps nameplate updates and acks.
    }
  };
}
