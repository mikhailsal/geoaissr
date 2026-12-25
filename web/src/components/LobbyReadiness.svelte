<script lang="ts">
  import { RU } from '../i18n/ru';
  import type { LobbyReadiness } from '../lib/lobby-readiness';

  let { state, onReady }: { state: LobbyReadiness; onReady?: () => void } = $props();
</script>

<!-- The nameplate describes the same status to screen readers. -->
{#if onReady && state === 'unready'}
  <button type="button" class="ready-prompt" aria-label={RU.lobby.promptAction} onclick={onReady}
    >{RU.lobby.prompt}</button
  >
{:else if state === 'ready'}
  <span class="status ready-mark" aria-hidden="true">✓ {RU.lobby.ready}</span>
{:else}
  <span class="status unready" aria-hidden="true">{RU.lobby.unready}</span>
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
    position: relative;
    min-height: var(--control-h);
    padding-inline: var(--sp-3);
    border-color: var(--signal);
    border-radius: var(--radius-md);
    color: var(--paint-ink);
    background: var(--signal);
    box-shadow: 0 0 10px 1px var(--signal);
    font-size: var(--text-base);
    pointer-events: auto;
    cursor: pointer;
  }
  /* A tail points the bubble at its character. */
  .ready-prompt::after {
    content: '';
    position: absolute;
    top: 100%;
    left: 50%;
    border: 6px solid transparent;
    border-top-color: var(--signal);
    border-bottom: 0;
    transform: translateX(-50%);
  }
  .ready-prompt:hover {
    border-color: var(--paper);
  }
  @media (prefers-reduced-motion: no-preference) {
    .ready-prompt {
      animation: glow 2s ease-in-out infinite;
    }
  }
  @keyframes glow {
    50% {
      box-shadow: 0 0 18px 2px var(--signal);
    }
  }
  @container (max-width: 559px) or (max-height: 420px) {
    .status {
      padding-inline: var(--sp-1);
      font-size: 0.78rem;
    }
    .ready-prompt {
      min-height: 24px;
      padding-inline: var(--sp-2);
      font-size: var(--text-xs);
    }
    .ready-prompt::after {
      content: none;
    }
  }
  @container (max-height: 269px) {
    .status {
      min-height: 17px;
    }
  }
</style>
