<script lang="ts">
  import { stats } from '../i18n/statistics';

  import { ChartNoAxesColumn } from '@lucide/svelte';
  let { onclick, iconOnly = false }: { onclick: () => void; iconOnly?: boolean } = $props();
</script>

<button
  type="button"
  class="btn"
  class:icon={iconOnly}
  aria-haspopup="dialog"
  aria-label={stats.title}
  title={stats.title}
  {onclick}
>
  <ChartNoAxesColumn size={20} aria-hidden="true" />
  {#if !iconOnly}<span>{stats.title}</span>{/if}
</button>

<style>
  .icon {
    width: var(--control-h);
    padding-inline: 0;
  }
  @media (max-width: 740px) {
    button.btn {
      width: var(--control-h);
      padding-inline: 0;
    }
    span {
      display: none;
    }
  }
</style>
