import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { MatchRecord } from '../../shared/storage-schemas';

export const bot = { id: 'history-bot', name: 'Архивный ИИ', color: 'p-4', isAi: true } as const;
export const point = { lat: 32, lng: 24 };
export const explanation = 'Я выбрал эту точку по форме дорожных знаков.';

export function seedBotLog(dataDir: string, match: MatchRecord): string {
  const logTime = new Date(Date.parse(match.endedAt) - 1000).toISOString();
  const logDir = path.join(dataDir, 'logs');
  mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, `${logTime.slice(0, 10)}.jsonl`);
  writeFileSync(
    logFile,
    JSON.stringify({
      event: 'bot_tool_call',
      ts: logTime,
      data: {
        matchId: match.matchId,
        roundNumber: 1,
        slotId: bot.id,
        tool: 'final_guess',
        ok: true,
        durationMs: 1,
        args: { ...point, summary: explanation, finding: 'На втором кадре видны дорожные знаки.' },
      },
    }) + '\n',
  );
  return logFile;
}
