<script lang="ts">
  import { preventReadyRepeat } from '../lib/stage-focus';
  import { UI } from '../i18n/messages';
  import type { LobbyReadiness } from '../lib/lobby-readiness';

  let {
    state,
    onReady,
    prompted,
    connected,
    pending,
  }: {
    state: LobbyReadiness;
    onReady?: () => void;
    prompted: boolean;
    connected: boolean;
    pending: boolean;
  } = $props();
</script>

{#if onReady}
  <button
    type="button"
    class="ready-prompt"
    class:prompted
    class:confirmed={state === 'ready'}
    disabled={!connected || pending}
    aria-busy={pending}
    onkeydown={preventReadyRepeat}
    onclick={onReady}
  >
    {#if pending}{UI.results.readyPending}
    {:else if state === 'ready'}{UI.lobby.cancelReady}
    {:else}{UI.lobby.readyAction}{/if}
  </button>
{:else if state === 'ready'}
  <!-- The nameplate describes the same status to screen readers. -->
  <span class="status ready-mark" aria-hidden="true">✓ {UI.lobby.ready}</span>
{:else}
  <span class="status unready" aria-hidden="true">{UI.lobby.unready}</span>
{/if}

<style>
  .status,
  .ready-prompt {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid;
    border-radius: var(--radius-sm);
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
  }
  .status {
    min-height: 22px;
    padding-inline: var(--sp-2);
    color: var(--ok);
    background: var(--orbit-plate);
    font-size: var(--text-xs);
  }
  .unready {
    color: var(--signal);
  }
  .ready-prompt {
    width: clamp(160px, 14cqw, 260px);
    height: var(--button-h);
    min-height: 0;
    padding: 0 var(--sp-1);
    border-color: transparent;
    border-radius: var(--radius-md);
    color: var(--paint-ink);
    background: var(--paint);
    font-size: var(--text-lg);
    font-weight: 800;
    pointer-events: auto;
    cursor: pointer;
    touch-action: manipulation;
  }
  .ready-prompt:not(.confirmed, [aria-busy='true']) {
    text-transform: uppercase;
  }
  .confirmed {
    background: var(--ok);
  }
  .confirmed,
  .ready-prompt[aria-busy='true'] {
    font-size: clamp(0.875rem, 1.1cqw, 1.125rem);
    white-space: normal;
  }
  .ready-prompt:disabled {
    cursor: not-allowed;
  }
  .ready-prompt:hover:enabled {
    border-color: var(--paper);
  }
  .prompted {
    box-shadow: 0 0 10px 1px var(--paint);
  }
  @media (prefers-reduced-motion: no-preference) {
    .prompted {
      animation: glow 2s ease-in-out infinite;
    }
  }
  @keyframes glow {
    50% {
      box-shadow: 0 0 18px 2px var(--paint);
    }
  }
  @container (max-width: 559px) or (max-height: 420px) {
    .status {
      padding-inline: var(--sp-1);
      font-size: 0.78rem;
    }
  }
  @container (max-width: 559px) or ((max-width: 1080px) and (max-height: 420px)) {
    .ready-prompt {
      width: clamp(110px, 30cqw, 154px);
      font-size: var(--text-xs);
      white-space: normal;
      line-height: 1.05;
    }
    .ready-prompt[aria-busy='true'] {
      font-size: 0.78rem;
    }
  }
  @container (max-height: 269px) {
    .status {
      min-height: 17px;
    }
  }
</style>
