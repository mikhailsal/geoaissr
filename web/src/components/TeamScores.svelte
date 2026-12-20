<script lang="ts">
  import { Bot, Users } from '@lucide/svelte';
  import { formatNumberRu } from '../i18n/format';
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
      ? `Шкала до ${formatNumberRu(maximum)} очков. Для каждого раунда берём большее из двух значений — максимум за расстояние с учётом роста или лучший результат. В этой партии лимит бонуса за страну не записан.`
      : `Максимум за ${scope === 'round' ? 'раунд' : 'партию'} для каждой команды — ${formatNumberRu(maximum)}`,
  );
</script>

<section aria-label="Счёт люди против ИИ">
  <div>
    <span><Users size={18} aria-hidden="true" /> Люди <b>{formatNumberRu(humans)}</b></span>
    <small title={description}>{scope === 'round' ? 'В среднем за раунд' : 'За партию'}</small>
    <span><b>{formatNumberRu(ai)}</b> ИИ <Bot size={18} aria-hidden="true" /></span>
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
