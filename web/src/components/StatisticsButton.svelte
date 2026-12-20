<script lang="ts">
  import { ChartNoAxesColumn } from '@lucide/svelte';
  let { onclick, iconOnly = false }: { onclick: () => void; iconOnly?: boolean } = $props();
</script>

<button
  type="button"
  class="btn"
  class:icon={iconOnly}
  aria-haspopup="dialog"
  aria-label="Статистика"
  title="Статистика"
  {onclick}
>
  <ChartNoAxesColumn size={20} aria-hidden="true" />
  {#if !iconOnly}<span>Статистика</span>{/if}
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
