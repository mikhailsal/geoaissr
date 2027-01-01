<script lang="ts">
  import { roomText } from '../i18n/shell';
  import type { Snippet } from 'svelte';
  import { UI } from '../i18n/messages';
  import InlineState from './InlineState.svelte';

  interface Props {
    roomBack?: Snippet;
    failed: boolean;
    onRetry: () => void;
  }

  let { roomBack, failed, onRetry }: Props = $props();
  let delayed = $state(false);
  let stalled = $state(false);

  // An open room socket can stall before hello or state without starting the reconnect timer.
  $effect(() => {
    if (!roomBack || failed || stalled) return;
    const backTimer = window.setTimeout(() => {
      delayed = true;
    }, 3000);
    const stallTimer = window.setTimeout(() => {
      stalled = true;
    }, 30_000);
    return () => {
      window.clearTimeout(backTimer);
      window.clearTimeout(stallTimer);
    };
  });

  function retry() {
    delayed = false;
    stalled = false;
    onRetry();
  }
</script>

<main class="room-pending">
  {#if failed || stalled}
    <InlineState
      variant="error"
      message={failed ? UI.connection.reconnectFailed : roomText.notResponding}
      actionLabel={UI.join.retry}
      onAction={retry}
    />
  {:else}
    <InlineState variant="loading" message={roomText.connecting} />
  {/if}
  {#if delayed || failed || stalled}
    {@render roomBack?.()}
  {/if}
</main>

<style>
  .room-pending {
    display: grid;
    place-items: center;
    align-content: center;
    gap: var(--sp-3);
    min-height: 100dvh;
    max-width: 560px;
    margin: 0 auto;
    padding: var(--sp-4);
  }
</style>
