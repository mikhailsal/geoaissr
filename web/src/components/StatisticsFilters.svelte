<script lang="ts">
  import { formatNumber } from '../i18n/format';
  import { stats } from '../i18n/statistics';

  import { EyeOff } from '@lucide/svelte';
  import type { StatisticsFilter, StatisticsUpdate } from '$shared/statistics';

  let {
    filter,
    disabled,
    excluded,
    count,
    onToggle,
    onUpdate,
  }: {
    filter: StatisticsFilter;
    disabled: boolean;
    excluded: boolean;
    count: number;
    onToggle: () => void;
    onUpdate: (update: StatisticsUpdate) => void;
  } = $props();

  const options = [
    { value: 'all', label: stats.allGames },
    { value: 'completed', label: stats.completed },
    { value: 'unfinished', label: stats.unfinished },
  ] as const;

  function select(value: StatisticsFilter) {
    if (value !== filter) onUpdate({ filter: value });
  }
</script>

<div class="filters">
  {#if excluded}
    <span class="hint">{stats.allExcluded}</span>
  {:else}
    <div class="segmented" role="group" aria-label={stats.include}>
      {#each options as option (option.value)}
        <button
          type="button"
          {disabled}
          aria-pressed={filter === option.value}
          onclick={() => {
            select(option.value);
          }}>{option.label}</button
        >
      {/each}
    </div>
    <select
      aria-label={stats.include}
      {disabled}
      value={filter}
      onchange={(event) => {
        const input = event.currentTarget;
        const option = options[input.selectedIndex];
        input.value = filter;
        if (option) select(option.value);
      }}
    >
      {#each options as option (option.value)}
        <option value={option.value}>{option.label}</option>
      {/each}
    </select>
  {/if}
  <button
    class="btn"
    type="button"
    aria-pressed={excluded}
    aria-label={stats.excluded}
    onclick={onToggle}
  >
    <EyeOff size={16} aria-hidden="true" />{stats.excluded}{#if count}<b>{formatNumber(count)}</b
      >{/if}
  </button>
</div>

<style>
  .filters {
    margin-inline-start: auto;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    font-size: var(--text-xs);
    min-width: 0;
  }
  .segmented {
    flex-wrap: nowrap;
    white-space: nowrap;
  }
  select,
  .btn {
    border: 1px solid var(--line);
    padding-inline: var(--sp-2);
    border-radius: var(--radius-sm);
    background: var(--asphalt-800);
    font-size: inherit;
  }
  select {
    display: none;
    min-width: 0;
  }
  .hint {
    color: var(--paper-dim);
  }
  .btn[aria-pressed='true'] {
    border-color: var(--paint);
  }
  b {
    color: var(--paint);
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 1199px) {
    .segmented {
      display: none;
    }
    select {
      display: block;
    }
  }
  @media (max-width: 740px) {
    .filters {
      width: 100%;
    }
    select,
    .hint {
      flex: 1;
    }
    .btn {
      gap: var(--sp-1);
    }
  }
  @media (max-width: 400px) {
    .btn :global(svg) {
      display: none;
    }
    select,
    .btn {
      padding-inline: var(--sp-1);
    }
  }
</style>
