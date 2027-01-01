<script lang="ts">
  import { resultText } from '../i18n/results';

  import { Bot, Users } from '@lucide/svelte';
  import { formatNumber } from '../i18n/format';
  let {
    humans,
    ai,
    maximum,
    scope = 'round',
  }: {
    humans: number;
    ai: number;
    maximum: number;
    scope?: 'round' | 'match' | 'archive';
  } = $props();
  const description = $derived(
    scope === 'archive'
      ? resultText.archiveScale(formatNumber(maximum))
      : resultText.teamLimit(scope === 'round', formatNumber(maximum)),
  );
</script>

<section aria-label={resultText.teamScore}>
  <div>
    <span
      ><Users size={18} aria-hidden="true" />
      {resultText.humans} <b>{formatNumber(humans)}</b></span
    >
    <small title={description}
      >{scope === 'round' ? resultText.roundAverage : resultText.matchTotal}</small
    >
    <span><b>{formatNumber(ai)}</b> {resultText.ai} <Bot size={18} aria-hidden="true" /></span>
  </div>
  <div class="limits" title={description}>
    <div class="track">
      <i style:width={`${(100 * humans) / maximum}%`}></i>
    </div>
    <div class="track bots">
      <i style:width={`${(100 * ai) / maximum}%`}></i>
    </div>
  </div>
  <span class="sr-only">{description}</span>
</section>

<style>
  section {
    container-type: inline-size;
    font-variant-numeric: tabular-nums;
  }
  div,
  span {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
  }
  small {
    text-align: center;
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  span {
    white-space: nowrap;
  }
  span:first-child :global(svg) {
    color: var(--ok);
  }
  span:last-child :global(svg) {
    color: var(--p-5);
  }
  .limits {
    margin-top: var(--sp-3);
    gap: var(--sp-1);
  }
  .track {
    flex: 1;
    background: var(--line);
    height: 7px;
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .bots {
    justify-content: flex-end;
  }
  .bots i {
    background: var(--p-5);
  }
  i {
    height: 100%;
    background: var(--ok);
  }
  @container (max-width:390px) {
    section > div:first-child {
      flex-wrap: wrap;
      font-size: var(--text-xs);
    }
    small {
      order: 1;
      width: 100%;
    }
    span {
      gap: var(--sp-1);
    }
  }
</style>
