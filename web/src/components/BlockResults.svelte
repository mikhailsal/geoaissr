<script lang="ts">
  import GhostAnswer from './GhostAnswer.svelte';
  import GhostBadge from './GhostBadge.svelte';
  import PreviousAnswer from './PreviousAnswer.svelte';
  import type { DisplayRound } from '../lib/country-bonus';
  import type { RoundBlockView } from '$shared/round-pacing';
  import DamageResult from './DamageResult.svelte';
  import GoalOutcome from './GoalOutcome.svelte';
  import type { Snippet } from 'svelte';
  import { roundJournalOrigin } from '../lib/round-journal';
  import type { ClientViewState, RoundResultEntryView } from '$shared/protocol';
  import { RU } from '../i18n/ru';
  import CountryBonus from './CountryBonus.svelte';
  import JournalReader from './JournalReader.svelte';
  import { formatDistanceRu, formatNumberRu } from '../i18n/format';
  import ReadyMark from './ReadyMark.svelte';
  import ReplayMap from './ReplayMap.svelte';

  let {
    block,
    view,
    readyIds,
    footer,
    loadBotCard,
  }: {
    block: Omit<RoundBlockView, 'rounds'> & {
      rounds: DisplayRound<RoundBlockView['rounds'][number]>[];
    };
    view: ClientViewState;
    readyIds: readonly string[];
    footer: Snippet;
    loadBotCard: (roundNumber: number, botId: string) => Promise<RoundResultEntryView | null>;
  } = $props();
  let selectedRound = $state<number | null>(null);
  let selectedEntryId = $state<string | null>(null);
  const round = $derived(
    block.rounds.find((item) => item.roundNumber === selectedRound) ?? block.rounds.at(-1),
  );
  const titleId = $props.id();
  let journal = $state.raw<ReturnType<typeof roundJournalOrigin> | null>(null);

  function selectEntry(id: string, button?: HTMLButtonElement): void {
    selectedEntryId = id;
    const entry = round?.entries.find((item) => item.id === id);
    if (entry?.isAi) journal = roundJournalOrigin(entry, button);
  }

  function rankLabel(rank: number, previous: number | undefined): string {
    if (previous === undefined) return `${rank} (первый блок или новый участник)`;
    if (rank === previous) return `${rank} (без изменений)`;
    return `${previous} → ${rank}`;
  }
</script>

<main class="block-layout">
  <section class="panel summary">
    <h1 class="display-title">Итоги блока</h1>
    <p class="muted">Раунды {block.rounds[0]?.roundNumber}–{block.rounds.at(-1)?.roundNumber}</p>
    <GoalOutcome {view} />
    {#if block.standings}
      <div class="scroll">
        <table aria-label="Места и очки за блок">
          <thead>
            <tr>
              <th>Место в блоке</th><th>Участник</th><th>Очки за блок</th>
              <th>Место в партии</th>
            </tr>
          </thead>
          <tbody>
            {#each block.standings as row (row.id)}
              {@const seat = view.damage?.find(({ id }) => id === row.id)}
              <tr>
                <td>{row.blockRank}</td>
                <th scope="row"
                  >{row.name}
                  {#if row.isGhost}<GhostBadge />{/if}
                  {#if readyIds.includes(row.id)}<ReadyMark />{/if}
                  {#if view.winCondition === 'damage'}
                    <DamageResult {seat} maximum={view.startingHealth} animated />
                  {/if}</th
                >
                <td>{formatNumberRu(row.blockScore)}</td>
                <td
                  >{view.winCondition === 'damage' && !seat
                    ? '—'
                    : rankLabel(row.overallRank, row.previousRank)}</td
                >
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else if view.winCondition === 'damage'}
      {#each view.results?.entries ?? [] as entry (entry.id)}
        <div>
          {entry.name}
          {#if entry.isGhost}<GhostBadge />{/if}
          <DamageResult
            seat={view.damage?.find(({ id }) => id === entry.id)}
            maximum={view.startingHealth}
            animated
          />
        </div>
      {/each}
    {/if}
    {@render footer()}
  </section>
  <section class="panel replay" aria-labelledby={titleId}>
    <ReplayMap
      {titleId}
      title="Разбор блока"
      rounds={block.rounds}
      {round}
      growth={view}
      entries={round?.entries ?? []}
      {selectedEntryId}
      onSelectRound={(number: number) => {
        selectedRound = number;
        selectedEntryId = null;
        journal = null;
      }}
      onSelectEntry={selectEntry}
    />
    {#if round}
      <div class="scroll">
        <table aria-label={`Результаты раунда ${round.roundNumber}`}>
          <thead>
            <tr
              ><th>Участник</th><th>Очки</th><th>Расстояние до ответа</th><th>Бонус за страну</th
              ></tr
            >
          </thead>
          <tbody>
            {#each round.entries as entry (entry.id)}
              <tr>
                <th scope="row">
                  {entry.name}
                  {#if entry.isGhost}<GhostBadge />{/if}
                  {#if entry.isAi}
                    <button
                      type="button"
                      class="btn"
                      aria-haspopup="dialog"
                      data-journal-for={entry.id}
                      aria-expanded={journal?.initialId === entry.id}
                      onclick={(event) => {
                        selectEntry(entry.id, event.currentTarget);
                      }}>{RU.results.whyBtn}</button
                    >
                  {/if}
                </th>
                <td>{formatNumberRu(entry.roundScore)}</td>
                <td>
                  {#if entry.ghost}
                    {#if entry.distanceKm !== null}{formatDistanceRu(entry.distanceKm)} ·
                    {/if}
                    <GhostAnswer answer={entry.ghost} />
                  {:else if entry.previous}
                    <PreviousAnswer previous={entry.previous} currentKm={entry.distanceKm} />
                  {:else}
                    {entry.distanceKm === null ? '—' : formatDistanceRu(entry.distanceKm)}
                  {/if}
                </td>
                <td>
                  {#if entry.countryBonusPoints !== undefined}
                    <CountryBonus compact {entry} />
                  {:else}—{/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if journal}
        <JournalReader
          {...journal}
          roundNumber={round.roundNumber}
          country={round.countryNameRu}
          bots={round.entries
            .filter((entry) => entry.isAi)
            .map((entry) => ({ kind: 'live' as const, entry }))}
          {loadBotCard}
          onClose={() => (journal = null)}
        />
      {/if}
    {/if}
  </section>
</main>

<style>
  .block-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-items: start;
    gap: var(--sp-3);
    padding: var(--sp-3);
  }
  .summary {
    display: grid;
    gap: var(--sp-3);
    padding: var(--sp-4);
  }
  .replay {
    overflow: hidden;
  }
  .scroll {
    overflow-x: auto;
  }
  h1,
  p {
    margin: 0;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    border-bottom: 1px solid var(--line);
    padding: var(--sp-2);
    text-align: start;
  }
  @media (max-width: 800px) {
    .block-layout {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
