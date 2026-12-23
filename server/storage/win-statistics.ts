import type { WinTableRow } from '../../shared/statistics.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { exactId } from '../bots/api-catalog/config.ts';

type Participant = MatchRecord['participants'][number];
type SharedGame = { record: MatchRecord; self: Participant };

// Only use recorded model IDs, never live settings or approximate billing matches.
// A Detective's primary model is its brain, not the optional separate vision model.
function archivedModels(record: MatchRecord) {
  const models = new Map<string, string | null>();
  function remember(id: string, raw: string | undefined) {
    const model = raw?.trim();
    if (!model) return;
    const previous = models.get(id);
    const ambiguous = previous !== undefined && previous !== model;
    const sensitive = /^(?:sk-|AIza|ghp_|github_pat_|[a-f\d]{32}$)/i.test(model);
    models.set(id, !ambiguous && !sensitive && exactId(model) ? model : null);
  }
  for (const round of record.rounds) {
    for (const bot of round.bots) remember(bot.botId, bot.model);
    for (const answer of round.answers ?? []) remember(answer.id, answer.bot?.roleModels?.brain);
  }
  return models;
}

function humanKey(player: Participant): string {
  return player.profileId ? `profile:${player.profileId}` : `seat:${player.id}`;
}

/** Input is the viewer's shared archive, newest first, before filtering by player or page. */
export function getWinTable(games: readonly SharedGame[], viewerName: string): WinTableRow[] {
  const names = new Map<string, string>();
  const rows = new Map<string, WinTableRow>();
  for (const { record, self } of games) {
    const { participants } = record;
    for (const participant of participants) {
      if (participant.isAi) continue;
      const key = humanKey(participant);
      const name = participant === self ? viewerName : participant.name;
      if (!names.has(key) && name.trim()) names.set(key, name);
    }
    if (record.playedRounds !== record.plannedRounds || participants.length < 2) continue;
    // A tie is still a tie when both leaders ran the same model.
    const leaders = participants.filter((p) => p.rank === 1);
    const winner = leaders.length === 1 ? leaders[0] : undefined;
    const models = archivedModels(record);
    const seen = new Set<string>();
    for (const participant of participants) {
      const { id, isAi } = participant;
      const model = models.get(id);
      const key = isAi ? `model:${model ?? ''}` : humanKey(participant);
      let row = rows.get(key);
      if (!row) {
        const name = isAi ? (model ?? 'Неизвестная модель') : (names.get(key) ?? 'Игрок');
        row = { name, isAi, games: 0, wins: 0 };
        rows.set(key, row);
      }
      if (!seen.has(key)) row.games++;
      seen.add(key);
      if (participant === winner) row.wins++;
    }
  }
  return [...rows.values()].sort(
    (a, b) =>
      b.wins - a.wins || b.wins / b.games - a.wins / a.games || a.name.localeCompare(b.name, 'ru'),
  );
}
