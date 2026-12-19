<script lang="ts">
  import { Bot, Users } from '@lucide/svelte';
  import { formatNumberRu } from '../i18n/format';
  let { humans, ai, round = false }: { humans: number; ai: number; round?: boolean } = $props();
</script>

<section aria-label="Счёт люди против ИИ">
  <div>
    <span><Users size={18} aria-hidden="true" /> Люди <b>{formatNumberRu(humans)}</b></span>
    <small>{round ? 'В среднем за раунд' : 'За партию'}</small>
    <span><b>{formatNumberRu(ai)}</b> ИИ <Bot size={18} aria-hidden="true" /></span>
  </div>
  {#if humans + ai > 0}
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
    div {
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
