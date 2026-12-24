<script lang="ts">
  import type { ClientViewState } from '$shared/protocol';
  import { healthAtStake } from './leave-warning';

  let { phase, view }: { phase: string; view?: ClientViewState } = $props();
</script>

<!-- The directory reports the phase but not the win condition or remaining health. -->
{#if phase !== 'LOBBY' && phase !== 'FINAL' && (!view || healthAtStake(view))}
  <small>
    В режиме «Последний выживший» выход из комнаты до конца матча обнулит здоровье без возможности
    восстановления.
    {#if view}«К комнатам» сохранит ваше место.{/if}
  </small>
{/if}

<style>
  small {
    display: block;
    font-size: var(--text-xs);
    line-height: 1.35;
  }
</style>
