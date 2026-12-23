import type { WinTableRow } from '../../shared/statistics.ts';
import type { HarnessId, MatchRecord } from '../../shared/storage-schemas.ts';
import { exactId } from '../bots/api-catalog/config.ts';

type Participant = MatchRecord['participants'][number];
type SharedGame = { record: MatchRecord; self: Participant };
type Counts = Pick<WinTableRow, 'games' | 'wins'>;
type Tally = {
  model: string | undefined;
  isAi: boolean;
  isSelf?: true;
  all: Counts;
  withOthers: Counts;
};
const sensitiveName = /^(?:sk-|AIza|ghp_|github_pat_|[a-f\d]{32}$)/i;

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
    const sensitive = sensitiveName.test(model);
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

function compareRows(a: WinTableRow, b: WinTableRow) {
  return (
    b.wins - a.wins || b.wins / b.games - a.wins / a.games || a.name.localeCompare(b.name, 'ru')
  );
}

// Manual lobby copies append " 2", " 3", etc. A copy can itself be copied
// and has a different seat ID, so check each stem against all shared bot IDs.
function safeAlias(name: string, privateModels: Set<string>, botIds: Set<string>) {
  let stem = name;
  while (true) {
    if (sensitiveName.test(stem) || botIds.has(stem) || privateModels.has(stem)) return false;
    const suffix = / (?:[2-9]|[1-9]\d+)$/.exec(stem);
    if (!suffix) return true;
    stem = stem.slice(0, suffix.index);
  }
}

// Resolve labels only once, using privacy evidence and names from the full shared
// history. Filtering must neither expose a private route nor renumber namesakes.
function publicRows(
  grouping: 'characters' | 'models',
  tallies: Map<string, Tally>,
  names: Map<string, string[]>,
  privateModels: Set<string>,
  botIds: Set<string>,
) {
  const used = new Set<string>();
  if (grouping === 'models') used.add('Неизвестная модель');
  for (const [key, { model, isAi }] of tallies) {
    if (model && !privateModels.has(model)) used.add(model);
    if (!isAi && grouping === 'characters') used.add(names.get(key)?.[0] ?? 'Игрок');
  }
  const nextSuffix = new Map<string, number>();
  function botLabel(key: string, model: string | undefined) {
    if (grouping === 'models') {
      if (!model) return 'Неизвестная модель';
      if (!privateModels.has(model)) return model;
    }
    const base = names.get(key)?.find((name) => safeAlias(name, privateModels, botIds)) ?? 'Бот';
    let label = base;
    let n = nextSuffix.get(base) ?? 2;
    while (used.has(label)) label = `${base} №${n++}`;
    nextSuffix.set(base, n);
    used.add(label);
    return label;
  }
  const all: WinTableRow[] = [];
  const withOthers: WinTableRow[] = [];
  for (const [key, { model, all: counts, withOthers: filtered, ...player }] of tallies) {
    const name = player.isAi ? botLabel(key, model) : (names.get(key)?.[0] ?? 'Игрок');
    all.push({ name, ...player, ...counts });
    if (filtered.games) withOthers.push({ name, ...player, ...filtered });
  }
  return { all: all.sort(compareRows), withOthers: withOthers.sort(compareRows) };
}

function count(
  tallies: Map<string, Tally>,
  key: string,
  model: string | undefined,
  result: { isAi: boolean; isSelf: boolean; won: boolean; withOthers: boolean },
  seen: Set<string>,
) {
  let row = tallies.get(key);
  if (!row) {
    row = {
      model,
      isAi: result.isAi,
      all: { games: 0, wins: 0 },
      withOthers: { games: 0, wins: 0 },
    };
    tallies.set(key, row);
  }
  if (result.isSelf) row.isSelf = true;
  if (!seen.has(key)) {
    row.all.games++;
    if (result.withOthers) row.withOthers.games++;
    seen.add(key);
  }
  if (result.won) {
    row.all.wins++;
    if (result.withOthers) row.withOthers.wins++;
  }
  return row;
}

/** Input is the viewer's shared archive, newest first, before filtering by player or page. */
export function getWinTables(games: readonly SharedGame[], viewerName: string) {
  const names = new Map<string, string[]>();
  const privateModels = new Set<string>();
  const botIds = new Set<string>();
  const byModel = new Map<string, Tally>();
  const byCharacter = new Map<string, Tally>();
  for (const { record, self } of games) {
    const { participants } = record;
    const competitive = record.playedRounds === record.plannedRounds && participants.length >= 2;
    const withOthers = participants.some((p) => !p.isAi && p.profileId !== self.profileId);
    // A tie is still a tie when both leaders ran the same model.
    const leaders = participants.filter((p) => p.rank === 1);
    const winner = leaders.length === 1 ? leaders[0] : undefined;
    const models = archivedModels(record, privateModels);
    const seen = new Set<string>();
    for (const participant of participants) {
      const { id, isAi } = participant;
      const name = participant === self ? viewerName : participant.name;
      const result = {
        isAi,
        isSelf: participant === self,
        won: participant === winner,
        withOthers,
      };
      if (!isAi) {
        const key = humanKey(participant);
        if (name.trim() && !names.has(key)) names.set(key, [name]);
        if (competitive) byCharacter.set(key, count(byModel, key, undefined, result, seen));
        continue;
      }
      const model = models.get(id) ?? undefined;
      const modelKey = `model:${model ?? ''}`;
      const characterKey = `character:${id}`;
      botIds.add(id);
      const alias = name.trim();
      if (alias) {
        for (const key of [modelKey, characterKey]) {
          const candidates = names.get(key);
          if (candidates) candidates.push(alias);
          else names.set(key, [alias]);
        }
      }
      if (!competitive) continue;
      count(byModel, modelKey, model, result, seen);
      count(byCharacter, characterKey, undefined, result, seen);
    }
  }
  const models = publicRows('models', byModel, names, privateModels, botIds);
  // Allocate namesake suffixes by competitive seat key, not the latest finish order.
  const stableCharacters = new Map(
    [...byCharacter].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  const characters = publicRows('characters', stableCharacters, names, privateModels, botIds);
  return {
    winTable: models.all,
    winBreakdown: {
      characters: characters.all,
      charactersWithOthers: characters.withOthers,
      modelsWithOthers: models.withOthers,
    },
  };
}
