<script lang="ts">
  import { preventReadyRepeat } from '../lib/stage-focus';
  import type { ClientViewState, PlayerView } from '$shared/protocol';
  import { UI } from '../i18n/messages';
  import ForceAdvanceDialog from './ForceAdvanceDialog.svelte';

  /** Readiness and confirmation for a screen the host leaves for everyone. */
  interface Props {
    view: ClientViewState;
    /** Humans who pressed Ready on this screen. */
    readyIds: readonly string[];
    /** Shown to guests: what the host's button will do. */
    waitText: string;
    goLabel: string;
    goPendingLabel: string;
    actionState: 'idle' | 'pending' | 'failed';
    connected: boolean;
    /** The question's button that leaves without those who are not ready. */
    goAnywayLabel: string;
    question: (players: PlayerView[]) => string;
    /** `force`: the host has seen the question. The server refuses an unforced leave while it waits. */
    onGo: (force: boolean, notReadyIds: string[]) => void;
    /** The lobby's large primary action, placed by its parent's grid; final readers count too. */
    lobby?: boolean;
    /** Lobby only: draw attention to a guest the whole room waits for. */
    prompted?: boolean;
    onReady: () => void;
  }

  let {
    view,
    readyIds,
    waitText,
    goLabel,
    goPendingLabel,
    actionState,
    connected,
    goAnywayLabel,
    question,
    onGo,
    onReady,
    lobby = false,
    prompted = false,
  }: Props = $props();

  let confirmOpen = $state(false);

  // Only the starting roster can ready up between Déjà Vu rounds. Lobby readers still count.
  const rosterOnly = $derived(view.phase === 'ROUND_RESULTS' && view.map === 'dejavu');
  // The host never marks themselves ready, and nobody waits for a player who has dropped off.
  const others = $derived(
    view.players.filter(
      (p) =>
        p.connected && (!rosterOnly || !p.isSpectator) && (!p.isHost || (lobby && p.viewingFinal)),
    ),
  );
  const notReady = $derived(others.filter((p) => !readyIds.includes(p.id)));
  const iAmReady = $derived(readyIds.includes(view.viewerId));
  const pending = $derived(actionState === 'pending' && (lobby || !iAmReady));
  const pendingLabel = $derived(view.viewerIsHost ? goPendingLabel : UI.results.readyPending);

  $effect(() => {
    // The question is about the people named in it: once all of them are ready, it is moot.
    if (notReady.length === 0) confirmOpen = false;
  });

  function go(force: boolean): void {
    confirmOpen = false;
    onGo(force, force ? notReady.map((p) => p.id) : []);
  }
</script>

<div class="ready-footer" class:lobby class:prompted>
  <span class="muted" role="status">
    {#if !view.viewerIsHost && !(lobby && actionState === 'failed')}
      <span class="wait">{waitText}</span>
    {/if}
    {#if others.length > 0}
      <span class="count"
        >{UI.results.readyCount(others.length - notReady.length, others.length)}</span
      >
    {/if}
    {#if pending}<span class="sr-only">{pendingLabel}</span>{/if}
    {#if actionState === 'failed'}
      <span class="failure">{lobby ? UI.lobby.actionFailed : UI.results.actionFailed}</span>
    {/if}
  </span>
  {#if view.viewerIsHost}
    <button
      type="button"
      class="btn btn-primary"
      disabled={!connected || pending}
      aria-busy={pending}
      onclick={() => {
        if (notReady.length > 0) confirmOpen = true;
        else go(false);
      }}
    >
      {pending ? pendingLabel : goLabel}
    </button>
  {:else if !rosterOnly || !view.viewerIsSpectator}
    <button
      type="button"
      class="btn btn-primary"
      class:confirm={lobby}
      class:confirmed={lobby && iAmReady}
      aria-label={lobby && !iAmReady && !pending ? UI.lobby.readyBtn : undefined}
      disabled={!connected || (!lobby && iAmReady) || pending}
      aria-busy={pending}
      onkeydown={lobby ? preventReadyRepeat : undefined}
      onclick={onReady}
    >
      {#if pending}{pendingLabel}
      {:else if iAmReady}{lobby ? UI.lobby.cancelReady : UI.results.readyDone}
      {:else}{lobby ? UI.lobby.readyAction : UI.results.readyBtn}{/if}
    </button>
  {/if}
</div>

{#if confirmOpen && notReady.length > 0}
  <ForceAdvanceDialog
    waiting={notReady}
    cancellation={view.lobbyCancellation}
    {connected}
    {question}
    goLabel={goAnywayLabel}
    onCancel={() => (confirmOpen = false)}
    onContinue={() => {
      go(true);
    }}
  />
{/if}

<style>
  .ready-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
  }

  .ready-footer button[aria-busy='true'] {
    cursor: progress;
    opacity: 1;
  }

  .count {
    display: block;
  }

  .failure {
    display: block;
    color: var(--signal);
  }

  .lobby {
    display: contents;
    font-size: var(--text-xs);
  }

  .lobby .muted {
    grid-area: status;
    align-self: center;
    min-width: 0;
    line-height: 1.25;
    text-align: end;
  }

  .lobby .wait {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow-wrap: anywhere;
  }

  .prompted .wait {
    color: var(--paint);
    font-weight: 700;
  }

  .lobby .btn {
    grid-area: action;
    width: 100%;
    height: 100%;
    min-width: 0;
    padding: 0 var(--sp-2);
    font-size: var(--text-lg);
    font-weight: 800;
    line-height: 1.1;
  }

  .confirm:not(.confirmed, [aria-busy='true']) {
    text-transform: uppercase;
  }

  .lobby .confirmed,
  .lobby .confirmed:hover:not(:disabled) {
    border-color: var(--ok);
    background: var(--ok);
    opacity: 1;
  }

  .prompted .btn {
    box-shadow: 0 0 14px 1px var(--paint);
  }

  @media (prefers-reduced-motion: no-preference) {
    .prompted .btn {
      animation: pulse 2s ease-in-out infinite;
    }
  }

  @keyframes pulse {
    50% {
      box-shadow: 0 0 26px 6px var(--paint);
    }
  }

  @media (max-width: 700px), (orientation: landscape) and (max-height: 480px) {
    .lobby .btn {
      font-size: var(--text-base);
      padding-inline: var(--sp-1);
    }
    .lobby .confirmed,
    .lobby .confirm[aria-busy='true'] {
      font-size: var(--text-xs);
    }
  }
</style>
