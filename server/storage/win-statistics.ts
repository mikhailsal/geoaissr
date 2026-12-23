import type { WinTableRow } from '../../shared/statistics.ts';
import type { HarnessId, MatchRecord } from '../../shared/storage-schemas.ts';
import { exactId } from '../bots/api-catalog/config.ts';

type Participant = MatchRecord['participants'][number];
type SharedGame = { record: MatchRecord; self: Participant };
type Tally = Omit<WinTableRow, 'name'> & { model: string | undefined };

const cliHarnesses = new Set<HarnessId>(['codex', 'claude', 'agy']);

// Only use recorded model IDs, never live settings or approximate billing matches.
// A Detective's primary model is its brain, not the optional separate vision model.
function archivedModels(record: MatchRecord, privateModels: Set<string>) {
  const models = new Map<string, string | null>();
  function remember(id: string, raw: string | undefined, isPublic: boolean) {
    const model = raw?.trim();
    if (!model) return;
    if (!isPublic) privateModels.add(model);
    const previous = models.get(id);
    const ambiguous = previous !== undefined && previous !== model;
    const sensitive = /^(?:sk-|AIza|ghp_|github_pat_|[a-f\d]{32}$)/i.test(model);
    models.set(id, !ambiguous && !sensitive && exactId(model) ? model : null);
  }
  for (const round of record.rounds) {
    const cli = new Set<string>();
    for (const bot of round.bots) {
      const isCli = cliHarnesses.has(bot.harness);
      if (isCli) cli.add(bot.botId);
      remember(bot.botId, bot.model, isCli);
    }
    // Role names alone don't establish which harness ran the brain.
    for (const answer of round.answers ?? []) {
      const roles = answer.bot?.roleModels;
      if (!roles) continue;
      remember(answer.id, roles.brain, cli.has(answer.id));
      // Eyes can use an API independently; the archive only identifies the brain harness.
      const eyes = roles.eyes.trim();
      if (eyes) privateModels.add(eyes);
    }
  }
  return models;
}

function humanKey(player: Participant): string {
  return player.profileId ? `profile:${player.profileId}` : `seat:${player.id}`;
}

// A route recorded anywhere in this shared history stays private, even if a newer
// match used the same ID on a CLI. The archive doesn't establish a per-match host.
function publicRows(
  tallies: Map<string, Tally>,
  names: Map<string, string[]>,
  privateModels: Set<string>,
): WinTableRow[] {
  const used = new Set<string>(['Неизвестная модель']);
  for (const { model } of tallies.values()) {
    if (model && !privateModels.has(model)) used.add(model);
  }
  function botLabel(key: string, model: string | undefined) {
    if (!model) return 'Неизвестная модель';
    if (!privateModels.has(model)) return model;
    const base = names.get(key)?.find((name) => !privateModels.has(name)) ?? 'Бот';
    let label = base;
    for (let n = 2; used.has(label); n++) label = `${base} №${n}`;
    used.add(label);
    return label;
  }
  return [...tallies].map(([key, { model, ...counts }]) => ({
    ...counts,
    name: counts.isAi ? botLabel(key, model) : (names.get(key)?.[0] ?? 'Игрок'),
  }));
}

/** Input is the viewer's shared archive, newest first, before filtering by player or page. */
export function getWinTable(games: readonly SharedGame[], viewerName: string): WinTableRow[] {
  const names = new Map<string, string[]>();
  const privateModels = new Set<string>();
  const tallies = new Map<string, Tally>();
  for (const { record, self } of games) {
    const { participants } = record;
    const competitive = record.playedRounds === record.plannedRounds && participants.length >= 2;
    // A tie is still a tie when both leaders ran the same model.
    const leaders = participants.filter((p) => p.rank === 1);
    const winner = leaders.length === 1 ? leaders[0] : undefined;
    const models = archivedModels(record, privateModels);
    const seen = new Set<string>();
    for (const participant of participants) {
      const { id, isAi } = participant;
      const model = isAi ? (models.get(id) ?? undefined) : undefined;
      const key = isAi ? `model:${model ?? ''}` : humanKey(participant);
      const name = participant === self ? viewerName : participant.name;
      // Older matches may establish that a newer bot alias is a private route.
      if (name.trim()) {
        const candidates = names.get(key);
        if (!candidates) names.set(key, [isAi ? name.trim() : name]);
        else if (isAi) candidates.push(name.trim());
      }
      if (!competitive) continue;
      let row = tallies.get(key);
      if (!row) {
        row = { model, isAi, games: 0, wins: 0 };
        tallies.set(key, row);
      }
      if (participant === self) row.isSelf = true;
      if (!seen.has(key)) row.games++;
      seen.add(key);
      if (participant === winner) row.wins++;
    }
  }
  return publicRows(tallies, names, privateModels).sort(
    (a, b) =>
      b.wins - a.wins || b.wins / b.games - a.wins / a.games || a.name.localeCompare(b.name, 'ru'),
  );
}
