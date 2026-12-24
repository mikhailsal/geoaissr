<script lang="ts">
  import type { ClientViewState } from '$shared/protocol';

  let { phase, view }: { phase: string; view?: ClientViewState } = $props();
  const viewerId = $derived(view?.viewerId);
  const atStake = $derived(
    !view ||
      (view.winCondition === 'damage' &&
        !view.goalReached &&
        !view.viewerIsSpectator &&
        view.damage?.some((seat) => seat.id === viewerId && seat.health > 0)),
  );
</script>

<!-- The directory reports the phase but not the win condition or remaining health. -->
{#if phase !== 'LOBBY' && phase !== 'FINAL' && atStake}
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
