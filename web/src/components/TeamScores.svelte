<script lang="ts">
  import { Bot, Users } from '@lucide/svelte';
  import { formatNumberRu } from '../i18n/format';
  let {
    humans,
    ai,
    maximum,
  }: {
    humans: number;
    ai: number;
    maximum?: { humans: number; ai: number };
  } = $props();
</script>

<section aria-label="Счёт люди против ИИ">
  <div>
    <span><Users size={18} aria-hidden="true" /> Люди <b>{formatNumberRu(humans)}</b></span>
    <small>{maximum ? 'В среднем за раунд' : 'За партию'}</small>
    <span><b>{formatNumberRu(ai)}</b> ИИ <Bot size={18} aria-hidden="true" /></span>
  </div>
  {#if maximum}
    <div class="limits">
      <div class="track" title={`Люди · максимум ${formatNumberRu(maximum.humans)}`}>
        <i style:width={`${(100 * humans) / maximum.humans}%`}></i>
      </div>
      <div class="track bots" title={`ИИ · максимум ${formatNumberRu(maximum.ai)}`}>
        <i style:width={`${(100 * ai) / maximum.ai}%`}></i>
      </div>
    </div>
    <span class="sr-only"
      >Максимум за раунд: люди {formatNumberRu(maximum.humans)}, ИИ {formatNumberRu(
        maximum.ai,
      )}</span
    >
  {:else if humans + ai > 0}
    <div class="bar" aria-hidden="true">
      <i style:width={`${(100 * humans) / (humans + ai)}%`}></i>
    </div>
  {/if}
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
  .bar {
    background: var(--p-5);
    border-radius: var(--radius-sm);
    overflow: hidden;
    height: 7px;
    margin-top: var(--sp-3);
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
