<script lang="ts">
  import { botReason } from '../i18n/bots';
  import { resultText } from '../i18n/results';

  import GhostAnswer from './GhostAnswer.svelte';
  import GhostBadge from './GhostBadge.svelte';
  import PreviousAnswer from './PreviousAnswer.svelte';
  import { MessageCircleQuestion } from '@lucide/svelte';
  import { roundScoreMaximum } from '$shared/score';
  import type { CountryBonusDisplay } from '../lib/country-bonus';
  import DamageResult from './DamageResult.svelte';
  import type { ClientViewState, RoundResultEntryView } from '$shared/protocol';
  import { UI } from '../i18n/messages';
  import Avatar from './Avatar.svelte';
  import CountryBonus from './CountryBonus.svelte';
  import ReadyMark from './ReadyMark.svelte';
  import { formatDistance, formatNumber, formatScorePercent } from '../i18n/format';

  let {
    entries,
    view,
    readyIds,
    roundNumber,
    played,
    selectedId = $bindable(),
    activeId,
    onInspect,
  }: {
    view: ClientViewState;
    entries: (RoundResultEntryView & CountryBonusDisplay)[];
    readyIds: string[];
    roundNumber: number;
    played?: Set<string>;
    selectedId: string | null;
    activeId?: string;
    onInspect: (entry: RoundResultEntryView, button: HTMLButtonElement) => void;
  } = $props();
  const maximum = $derived(roundScoreMaximum(view));
</script>

<div class="table-scroll">
  <table
    class="results-table"
    class:damage={view.winCondition === 'damage'}
    class:small={entries.length <= 4}
  >
    <thead>
      <tr>
        <th class="rank-cell" aria-label={resultText.roundRank}>#</th>
        <th>{resultText.player}</th>
        <th class="distance">{resultText.distance}</th>
        <th class="score">{resultText.thisRound}</th>
        <th class="act-col"></th>
      </tr>
    </thead>
    <tbody>
      {#each entries as entry (entry.id)}
        {@const cardOpen = activeId === entry.id}
        <tr
          class:leader={entry.rank === 1}
          class:selected-row={selectedId === entry.id}
          class:ready-row={readyIds.includes(entry.id)}
          onclick={() => (selectedId = entry.id)}
        >
          <td class="rank-cell">{entry.rank}</td>
          <td class="participant">
            <div class="player-cell">
              <Avatar
                dimmed={entry.isGhost}
                wins6h={entry.isGhost ? undefined : entry.wins6h}
                name={entry.name}
                colorId={entry.color}
                isAi={entry.isAi}
                size="sm"
              />
              <button
                type="button"
                class="select-player"
                aria-pressed={selectedId === entry.id}
                onclick={() => {
                  selectedId = entry.id;
                }}>{entry.name}</button
              >
              {#if entry.isGhost}<GhostBadge />{/if}
              {#if readyIds.includes(entry.id)}<ReadyMark />{/if}
            </div>
            {#if view.winCondition === 'damage' && view.damage}
              <div class="health">
                {#key roundNumber}
                  <DamageResult
                    seat={view.damage.find(({ id }) => id === entry.id)}
                    maximum={view.startingHealth}
                    animated
                    round
                    {played}
                  />
                {/key}
              </div>
            {/if}
            {#if entry.ghost}
              <div class="history"><GhostAnswer answer={entry.ghost} /></div>
            {:else if entry.previous}
              <div class="history">
                <PreviousAnswer previous={entry.previous} currentKm={entry.distanceKm} />
              </div>
            {/if}
          </td>
          <td class="distance">
            {#if entry.distanceKm !== null}
              {formatDistance(entry.distanceKm)}
            {:else if !entry.ghost}
              <span class="muted"
                >{entry.isAi ? UI.results.noBotGuess : UI.results.noHumanAnswer}</span
              >
              {#if entry.isAi && entry.terminationReason && entry.terminationReason !== 'normal'}
                <span class="muted">· {botReason(entry.terminationReason)}</span>
              {/if}
            {/if}
          </td>
          <td class="score">
            <div class="legend">
              <strong class="percentage">{formatScorePercent(entry.roundScore, maximum)}</strong>
              <span class="num-col">{formatNumber(entry.roundScore)}</span>
            </div>
            <CountryBonus {entry} />
          </td>
          <td class="act-col">
            {#if entry.isAi}
              <button
                type="button"
                class="btn why-btn"
                aria-label={UI.results.whyBtn}
                aria-haspopup="dialog"
                data-journal-for={entry.id}
                aria-expanded={cardOpen}
                onclick={(e) => {
                  e.stopPropagation();
                  selectedId = entry.id;
                  onInspect(entry, e.currentTarget);
                }}
              >
                <MessageCircleQuestion size={22} aria-hidden="true" />
                <span role="tooltip">{UI.results.whyBtn}</span>
              </button>
            {/if}
          </td>
        </tr>
      {/each}
      {#each view.damage ?? [] as seat (seat.id)}
        {#if !entries.some((entry) => entry.id === seat.id)}
          <tr class="absent">
            <td class="rank-cell">—</td>
            <td colspan={4} class="participant">
              <div class="absent-name">
                {view.players.find((player) => player.id === seat.id)?.name ??
                  resultText.eliminated}
              </div>
              <div class="health">
                <DamageResult {seat} maximum={view.startingHealth} round />
              </div>
            </td>
          </tr>
        {/if}
      {/each}
    </tbody>
  </table>
</div>

<style>
  .table-scroll {
    container-type: inline-size;
    flex: 1;
    overflow: auto;
    min-height: 0;
    /* The sticky headings occupy two lines in the narrow grid. */
    scroll-padding-top: 3.5rem;
    padding-bottom: 2px;
  }
  .results-table,
  thead,
  tbody {
    display: block;
  }
  thead {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--asphalt-800);
    color: var(--paper-dim);
    font-size: 0.78rem;
    text-align: left;
  }
  tr {
    display: grid;
    grid-template-columns: 1.75rem minmax(0, 1fr) 6rem 9.5rem 4rem;
    align-items: center;
    gap: var(--sp-1) var(--sp-2);
    padding: var(--sp-2) var(--sp-1);
    border-bottom: 1px solid var(--line);
    overflow-wrap: anywhere;
  }
  th,
  td {
    min-width: 0;
    padding: 0;
  }
  th {
    text-align: inherit;
  }
  thead tr {
    padding-block: var(--sp-1);
  }
  tbody tr:not(.absent) {
    cursor: pointer;
  }
  tbody tr:not(.absent):hover,
  .selected-row {
    background: var(--asphalt-700);
  }
  .ready-row {
    box-shadow: inset 3px 0 0 var(--ok);
  }
  .rank-cell {
    text-align: center;
    color: var(--paper-dim);
  }
  .leader .rank-cell,
  .leader .num-col {
    color: var(--paint);
    font-weight: 700;
  }
  /* A single semantic row, with HP spanning all of its columns. */
  .participant {
    display: contents;
  }
  .history {
    grid-column: 1/-1;
    grid-row: 3;
  }
  .health {
    grid-column: 1/-1;
    grid-row: 2;
  }
  .absent-name {
    grid-column: 2/-1;
  }
  .player-cell {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sp-1) var(--sp-2);
  }
  .player-cell :global(.avatar.is-ai) {
    width: 40px;
    gap: 2px;
  }
  .player-cell :global(.ai-badge) {
    position: static;
  }
  .select-player {
    min-width: 0;
    border: 0;
    padding: 0;
    background: none;
    font-weight: 650;
    overflow-wrap: anywhere;
    text-align: left;
  }
  .select-player:hover {
    text-decoration: underline;
  }
  .score {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: end;
    text-align: right;
    line-height: 1.3;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: flex-end;
    column-gap: var(--sp-2);
  }
  .num-col {
    font-weight: 700;
    font-size: var(--text-lg);
    line-height: 1.2;
  }
  .percentage,
  .muted {
    color: var(--paper-dim);
    font-size: var(--text-xs);
    font-weight: 500;
  }
  .why-btn {
    width: 100%;
    flex-direction: column;
    gap: 0;
    padding: 0;
    background: transparent;
    border-color: transparent;
    color: var(--paper-dim);
  }
  .why-btn:is(:hover, :focus-visible, [aria-expanded='true']) {
    color: var(--paint);
    border-color: currentColor;
  }
  [role='tooltip'] {
    display: none;
    width: max-content;
    max-width: 100%;
    font-size: var(--text-xs);
    line-height: 1.2;
  }
  .why-btn:is(:hover, :focus) [role='tooltip'] {
    display: block;
  }
  @media (min-width: 900px) and (min-height: 581px) {
    .table-scroll {
      container-type: size;
      /* Keep a full participant below the sticky two-line heading. */
      min-height: 180px;
    }
    /* Keep space for the sticky heading and four complete hits on short screens. */
    .damage tbody tr {
      padding-block: clamp(2px, 5cqh - 15px, 8px);
    }
    .damage.small tbody tr {
      padding-block: clamp(2px, 10cqh - 33px, 21px);
    }
    @container (min-height: 480px) {
      .damage.small tbody tr {
        row-gap: var(--sp-2);
      }
    }
  }
  @container (max-width: 490px) {
    tr {
      grid-template-columns: 1.5rem minmax(0, 1fr) minmax(0, 1fr) 4rem;
      column-gap: var(--sp-1);
    }
    .player-cell,
    th:nth-child(2) {
      grid-column: 2/4;
    }
    .act-col {
      grid-column: 4;
      grid-row: 1;
    }
    .distance {
      grid-column: 1/3;
      grid-row: 2;
    }
    .score {
      grid-column: 3/-1;
      grid-row: 2;
    }
    .history {
      grid-row: 4;
    }
    .health {
      grid-row: 3;
    }
  }
</style>
