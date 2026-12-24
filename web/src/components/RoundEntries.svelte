<script lang="ts">
  import type { CountryBonusDisplay } from '../lib/country-bonus';
  import DamageResult from './DamageResult.svelte';
  import type { ClientViewState, RoundResultEntryView } from '$shared/protocol';
  import { RU } from '../i18n/ru';
  import Avatar from './Avatar.svelte';
  import BotCard from './BotCard.svelte';
  import CountryBonus from './CountryBonus.svelte';
  import ReadyMark from './ReadyMark.svelte';
  import { formatDistanceRu, formatNumberRu } from '../i18n/format';

  let {
    entries,
    view,
    readyIds,
    roundNumber,
    selectedId = $bindable(),
    activeId,
    onClose,
    onInspect,
  }: {
    view: ClientViewState;
    entries: (RoundResultEntryView & CountryBonusDisplay)[];
    readyIds: string[];
    roundNumber: number;
    selectedId: string | null;
    activeId?: string;
    onClose: () => void;
    onInspect: (button: HTMLButtonElement, entry: RoundResultEntryView) => void;
  } = $props();
</script>

<div class="table-scroll">
  <table class="results-table" class:damage={view.winCondition === 'damage'}>
    <thead>
      <tr>
        <th aria-label="Место в раунде">#</th>
        <th>Участник</th>
        <th>Дистанция</th>
        <th class="num-col">За раунд</th>
        <th class="act-col"></th>
      </tr>
    </thead>
    <tbody>
      {#each entries as entry (entry.id)}
        {@const cardOpen = activeId === entry.id}
        {#snippet whyButton()}
          <button
            type="button"
            class="btn why-btn"
            aria-expanded={cardOpen}
            onclick={(e) => {
              e.stopPropagation();
              selectedId = entry.id;
              if (cardOpen) {
                onClose();
              } else {
                onInspect(e.currentTarget, entry);
              }
            }}
          >
            {cardOpen ? RU.results.hideWhyBtn : RU.results.whyBtn}
          </button>
        {/snippet}
        <tr
          class:leader={entry.rank === 1}
          class:selected-row={selectedId === entry.id}
          class:ready-row={readyIds.includes(entry.id)}
          onclick={() => (selectedId = entry.id)}
        >
          <td class="rank-cell">{entry.rank}</td>
          <td>
            <div class="player-cell">
              <Avatar
                wins6h={entry.wins6h}
                name={entry.name}
                colorId={entry.color}
                isAi={entry.isAi}
                size="sm"
              />
              <span class="p-name">
                <button
                  type="button"
                  class="select-player"
                  aria-pressed={selectedId === entry.id}
                  onclick={() => {
                    selectedId = entry.id;
                  }}>{entry.name}</button
                >
                <CountryBonus {entry} />
              </span>
              {#if readyIds.includes(entry.id)}<ReadyMark />{/if}
            </div>
            {#if view.winCondition === 'damage'}
              {#key roundNumber}
                <DamageResult
                  seat={view.damage?.find(({ id }) => id === entry.id)}
                  maximum={view.startingHealth}
                  animated
                />
              {/key}
            {/if}
            {#if entry.isAi}<div class="why-inline">{@render whyButton()}</div>{/if}
          </td>
          <td>
            {#if entry.distanceKm !== null}
              {formatDistanceRu(entry.distanceKm)}
            {:else}
              <span class="muted"
                >{entry.isAi ? RU.results.noBotGuess : RU.results.noHumanAnswer}</span
              >
              {#if entry.isAi && entry.terminationReason && entry.terminationReason !== 'normal'}
                <span class="muted">· {entry.terminationReason}</span>
              {/if}
            {/if}
          </td>
          <td class="num-col">{formatNumberRu(entry.roundScore)}</td>
          <td class="act-col">
            {#if entry.isAi}{@render whyButton()}{/if}
          </td>
        </tr>

        {#if cardOpen}
          <tr class="bot-card-row">
            <td colspan={5}>
              <BotCard {entry} {roundNumber} {onClose} />
            </td>
          </tr>
        {/if}
      {/each}
      {#each view.damage ?? [] as seat (seat.id)}
        {#if !entries.some((entry) => entry.id === seat.id)}
          <tr class="absent">
            <td>—</td>
            <td colspan={4}>
              {view.players.find((player) => player.id === seat.id)?.name ?? 'Выбывший участник'}
              <DamageResult {seat} maximum={view.startingHealth} />
            </td>
          </tr>
        {/if}
      {/each}
    </tbody>
  </table>
</div>

<style>
  .p-name {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .select-player {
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
  .results-table td.num-col {
    font-weight: 700;
    font-size: var(--text-lg);
    white-space: nowrap;
  }
  .leader .num-col {
    color: var(--paint);
  }
  .results-table tbody tr:not(.bot-card-row, .absent) {
    cursor: pointer;
  }
  .results-table tbody tr:not(.bot-card-row, .absent):hover {
    background: var(--asphalt-700);
  }
  .muted {
    margin: 0.25rem 0 0;
    color: var(--paper-dim);
    font-size: 0.9rem;
  }

  .table-scroll {
    container-type: inline-size;
    flex: 1;
    overflow: auto;
    min-height: 0;
  }

  .results-table {
    width: 100%;
    border-collapse: collapse;
  }

  .results-table th {
    position: sticky;
    top: 0;
    z-index: 1;
    background-color: var(--asphalt-800);
    text-align: left;
    font-size: 0.78rem;
    color: var(--paper-dim);
    padding: 0.45rem 0.5rem;
    border-bottom: 1px solid var(--line);
  }

  .results-table td {
    padding: 0.55rem 0.5rem;
    border-bottom: 1px solid var(--line);
    vertical-align: middle;
  }

  /* Keep two HP rows, including a knockout, in view on short desktops. */
  @media (min-width: 900px) and (max-height: 800px) {
    .damage th,
    .damage td {
      padding-block: 2px;
    }
    .damage th {
      line-height: 1.25;
    }
  }

  .selected-row {
    background-color: var(--asphalt-700);
  }

  .ready-row td:first-child {
    box-shadow: inset 3px 0 0 var(--ok);
  }

  .player-cell {
    overflow-wrap: anywhere;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .num-col,
  .act-col {
    text-align: right;
  }

  .why-btn {
    min-height: 44px;
    padding: 0 0.65rem;
    font-size: 0.85rem;
  }

  .why-inline {
    display: none;
    margin-top: var(--sp-1);
  }

  @container (max-width: 450px) {
    .results-table td.num-col {
      font-size: var(--text-base);
    }
    .player-cell {
      flex-wrap: wrap;
      gap: var(--sp-1);
    }

    .why-inline {
      display: block;
    }

    .results-table .act-col {
      display: none;
    }

    .results-table th,
    .results-table td {
      padding-inline: 0.3rem;
    }
  }

  .bot-card-row td {
    max-width: 0;
    padding: var(--sp-2) 0;
  }
</style>
