<script lang="ts">
  import type { Snippet } from 'svelte';
  import { RU } from '../i18n/ru';
  import InlineState from './InlineState.svelte';

  interface Props {
    roomActions?: Snippet;
    failed: boolean;
    onRetry: () => void;
  }

  let { roomActions, failed, onRetry }: Props = $props();
  let stalled = $state(false);

  // An open room socket can stall before hello or state without starting the reconnect timer.
  $effect(() => {
    if (!roomActions || failed || stalled) return;
    const timer = window.setTimeout(() => {
      stalled = true;
    }, 30_000);
    return () => {
      window.clearTimeout(timer);
    };
  });

  function retry() {
    stalled = false;
    onRetry();
  }
</script>

<main class="room-pending">
  {#if failed || stalled}
    <InlineState
      variant="error"
      message={RU.connection.reconnectFailed}
      actionLabel={RU.join.retry}
      onAction={retry}
    />
    {@render roomActions?.()}
  {:else}
    <InlineState variant="loading" message="Подключаемся к комнате…" />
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
