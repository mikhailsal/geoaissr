<script lang="ts">
  import { roomText } from '../i18n/shell';
  import type { ClientViewState } from '$shared/protocol';
  import { healthAtStake } from './leave-warning';

  let { phase, view }: { phase: string; view?: ClientViewState } = $props();
</script>

<!-- The directory reports the phase but not the win condition or remaining health. -->
{#if phase !== 'LOBBY' && phase !== 'FINAL' && (!view || healthAtStake(view))}
  <small>
    {roomText.leaveWarning}
    {#if view}{roomText.keepSeat}{/if}
  </small>
{/if}

<style>
  small {
    display: block;
    font-size: var(--text-xs);
    line-height: 1.35;
  }
</style>
