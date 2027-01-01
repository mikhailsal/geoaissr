<script lang="ts">
  import Avatar from './Avatar.svelte';
  import BotJournal from './BotJournal.svelte';
  import BotAccounting from './BotAccounting.svelte';
  import {
    formatDistanceRu,
    formatPointsRu,
    formatSecondsOnly,
    formatTurnsRu,
  } from '../i18n/format';
  import { RU } from '../i18n/ru';
  import type { LoadArchivedFrame } from '../lib/statistics';
  import type { CardEntry } from '../lib/journal-reader';

  interface Props {
    entry: CardEntry;
    legacy: boolean;
    recovered?: boolean;
    expanded: boolean;
    diagnostics: boolean;
    loadArchivedFrame?: LoadArchivedFrame;
  }

  let {
    entry,
    legacy,
    recovered,
    expanded = $bindable(),
    diagnostics = $bindable(),
    loadArchivedFrame,
  }: Props = $props();
</script>

<div class="content">
  <div class="identity">
    <Avatar
      wins6h={entry.wins6h}
      name={entry.name}
      colorId={entry.color}
      isAi={entry.isAi}
      size="sm"
    />
    <h3 class="bot-name">
      {legacy ? `Объяснение · ${entry.name}` : entry.name}
      {#if entry.journal?.style === 'detective'}
        <span class="style-tag">{RU.playStyle.detective}</span>
      {/if}
    </h3>
    <p class="metrics">
      {formatPointsRu(entry.roundScore)}
      {#if entry.distanceKm !== null}
        · {formatDistanceRu(entry.distanceKm)}
      {/if}
      {#if entry.turnsUsed !== undefined}
        · {formatTurnsRu(entry.turnsUsed)}
      {/if}
      {#if entry.elapsedMs !== undefined}
        · {formatSecondsOnly(entry.elapsedMs / 1000)}
      {/if}
    </p>
  </div>

  {#if recovered}
    <p class="muted">Журнал восстановлен из записей этой партии. Снимки не сохранились.</p>
  {/if}
  <BotJournal {entry} {legacy} {loadArchivedFrame} bind:open={expanded} />
  {#if entry.lat !== null && entry.lng !== null}
    <p class="coordinates">{entry.lat.toFixed(5)}, {entry.lng.toFixed(5)}</p>
  {:else if entry.lat === null && entry.distanceKm !== null && (legacy || loadArchivedFrame)}
    <p class="muted">Отметка не сохранилась</p>
  {:else if !legacy}
    <p class="muted">{RU.results.noBotGuess}</p>
  {/if}
  {#if entry.quip}<blockquote dir="auto">«{entry.quip}»</blockquote>{/if}
  {#if entry.turnsUsed === 0 && entry.lat !== null && entry.lng !== null}
    <p class="muted">{RU.results.noMovesMade}</p>
  {/if}
  {#if entry.terminationReason && entry.terminationReason !== 'normal'}
    <p class="muted">Статус: {entry.terminationReason}</p>
  {/if}
  {#if entry.diagnosticsTail && entry.terminationReason !== 'normal'}
    <details class="diag" bind:open={diagnostics}>
      <summary>Диагностика</summary>
      <pre>{entry.diagnosticsTail}</pre>
    </details>
  {/if}
  {#if !legacy}
    <BotAccounting {entry} />
  {/if}
</div>

<style>
  .content {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
  }
  .identity {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sp-1) var(--sp-3);
  }
  .bot-name {
    margin: 0;
    font-size: 1rem;
  }
  .style-tag {
    margin-left: var(--sp-1);
    padding: 0 var(--sp-1);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    color: var(--paper-dim);
    font-size: var(--text-xs);
    font-weight: 400;
    white-space: nowrap;
  }
  .metrics,
  .coordinates,
  .muted {
    margin: 0;
    color: var(--paper-dim);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  blockquote {
    margin: 0;
    padding-left: var(--sp-3);
    border-left: 3px solid var(--paint);
    color: var(--paint);
    font-style: italic;
  }
  .diag pre {
    margin: var(--sp-2) 0 0;
    padding: var(--sp-2);
    white-space: pre-wrap;
    border-radius: var(--radius-sm);
    background-color: var(--asphalt-800);
    font-size: var(--text-xs);
  }
</style>
