<script lang="ts">
  import { Coins } from '@lucide/svelte';
  import type { BotAccounting } from '$shared/bot-results';
  import { formatNumberRu } from '../i18n/format';
  import { roleTokensLine } from '../lib/detective-format';
  import { formatApiPrice } from '../lib/price';
  import { createPopoverInteraction } from '../lib/popover-interaction.svelte';

  let { entry }: { entry: BotAccounting } = $props();
  const roleLine = $derived(roleTokensLine(entry));
  let root: HTMLDivElement;
  const popover = createPopoverInteraction(() => root);
</script>

<svelte:document onpointerdown={popover.pointerDown} onkeydown={popover.keyDown} />

<div
  class="accounting"
  role="group"
  aria-label="Расход бота"
  bind:this={root}
  onpointerenter={popover.pointerEnter}
  onpointerleave={popover.pointerLeave}
>
  <button
    type="button"
    aria-label="Расход токенов и оценка стоимости"
    aria-expanded={popover.open}
    aria-controls="bot-accounting-details"
    onfocus={popover.focus}
    onblur={popover.blur}
    onclick={popover.toggle}
  >
    <Coins size={16} aria-hidden="true" />
    {entry.tokenUsage ? formatNumberRu(entry.tokenUsage.totalTokens) : 'н/д'} · {formatApiPrice(
      entry.costUsd,
    )}
  </button>
  {#if popover.open}
    <div
      id="bot-accounting-details"
      class="details"
      role="region"
      aria-label="Расход токенов и оценка стоимости"
    >
      <strong>API-цена для справки</strong>
      <span>Input: {entry.tokenUsage ? formatNumberRu(entry.tokenUsage.inputTokens) : 'н/д'}</span>
      <span>Output: {entry.tokenUsage ? formatNumberRu(entry.tokenUsage.outputTokens) : 'н/д'}</span
      >
      <span
        >Cached: {entry.tokenUsage
          ? formatNumberRu(entry.tokenUsage.cachedInputTokens)
          : 'н/д'}</span
      >
      {#if roleLine}
        <span>{roleLine}</span>
      {/if}
      <span
        >Модель: {entry.matchedModelId ?? 'н/д'}{entry.isApproximateMatch
          ? ' (приблизительное совпадение)'
          : ''}</span
      >
    </div>
  {/if}
</div>

<style>
  .accounting {
    position: relative;
    align-self: flex-start;
  }
  button {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    min-height: var(--control-h);
    padding: 0 var(--sp-2);
    background: var(--asphalt-700);
    color: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
  }
  .details {
    position: absolute;
    z-index: 5;
    top: 100%;
    left: 0;
    width: max-content;
    max-width: min(260px, 75vw);
    display: flex;
    flex-direction: column;
    gap: var(--sp-1);
    padding: var(--sp-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--asphalt-800);
    color: var(--paper);
    box-shadow: var(--shadow-panel);
    overflow-wrap: anywhere;
  }
</style>
