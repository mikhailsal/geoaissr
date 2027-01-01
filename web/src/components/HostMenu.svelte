<script lang="ts">
  import { menuText, shellText } from '../i18n/shell';
  import type { Snippet } from 'svelte';
  import { Check, Copy, Menu, MoreVertical } from '@lucide/svelte';
  import type { MatchGoalSettings } from '$shared/storage-schemas';
  import { endMatchPrompt } from '../lib/match-goal';
  import type { GamePhase } from '$shared/protocol';
  import { UI } from '../i18n/messages';
  import SoundControls from './SoundControls.svelte';
  import VersionMeter from './VersionMeter.svelte';
  import { audioPlayer } from '../lib/audio-settings.svelte';
  import { dismissOnBackdrop } from '../lib/dialog';
  import { frameMeter } from '../lib/orbit/frame-meter.svelte';

  interface Props {
    roomActions?: Snippet<[dismiss?: () => void]>;
    fakeMode: boolean;
    viewerIsHost: boolean;
    phase: GamePhase;
    inviteUrl: string | null;
    roundNumber: number;
    totalRounds: number;
    goal?: MatchGoalSettings & { goalReached?: boolean };
    onEndMatch?: () => void;
    /** The results of a round are on their way: ending the match now would drop that round. */
    endLocked?: boolean;
    onOpenProfile?: (event: MouseEvent) => void;
    /** One button that opens every control: a round keeps the panorama clear. */
    collapsed?: boolean;
  }

  let {
    roomActions,
    fakeMode,
    viewerIsHost,
    phase,
    inviteUrl,
    roundNumber,
    totalRounds,
    goal = {},
    onEndMatch,
    endLocked = false,
    onOpenProfile,
    collapsed = false,
  }: Props = $props();

  let copied = $state(false);
  let menuOpen = $state(false);
  let confirmEnd = $state(false);
  let inviteButton = $state<HTMLButtonElement>();
  let inviteDialog = $state<HTMLDialogElement>();
  let inviteField = $state<HTMLInputElement>();
  let root = $state<HTMLDivElement>();

  const canEndEarly = $derived(
    viewerIsHost && !endLocked && phase !== 'LOBBY' && phase !== 'FINAL' && Boolean(onEndMatch),
  );
  const playedBeforeEnd = $derived(
    phase === 'ROUND_RESULTS' ? roundNumber : Math.max(0, roundNumber - 1),
  );

  async function copyInvite(): Promise<void> {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      copied = true;
      window.setTimeout(() => {
        copied = false;
      }, 2_000);
    } catch {
      copied = false;
      inviteDialog?.showModal();
      inviteField?.select();
    }
    // Keep the collapsed menu open to show copy confirmation on the button.
    if (!collapsed) menuOpen = false;
  }

  function closeOnOutsidePointer(event: PointerEvent): void {
    if (!menuOpen || !(event.target instanceof Element)) return;
    // A dialog or a volume panel opened from the menu belongs to it.
    if (root?.contains(event.target) || event.target.closest('dialog[open], [popover]')) return;
    menuOpen = false;
    confirmEnd = false;
  }

  /** Whether something lies over the menu button, as the full-screen map of a narrow round does. */
  function covered(): boolean {
    const trigger = root?.querySelector('.menu-trigger');
    if (!root || !trigger) return false;
    const box = trigger.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return top !== null && !root.contains(top);
  }

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (event.code !== 'Escape' || !menuOpen) return;
    // A dialog opened from the menu closes first and hands the focus back to its button here.
    if (event.target instanceof Element && event.target.closest('dialog[open]')) return;
    // What lies over the menu closes first, with its own Escape.
    if (covered()) return;
    // One Escape closes one thing: the screen's own shortcuts skip a key that is already taken.
    event.preventDefault();
    dismissMenu();
  }

  function dismissMenu(): void {
    menuOpen = false;
    confirmEnd = false;
    if (collapsed) root?.querySelector<HTMLButtonElement>('.menu-trigger')?.focus();
  }

  /** On a short screen the confirmation opens below the edge of the round menu, which scrolls to it. */
  function reveal(node: HTMLElement): void {
    if (collapsed) node.scrollIntoView({ block: 'nearest' });
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />
<svelte:document onpointerdown={closeOnOutsidePointer} />

{#snippet invite()}
  {#if inviteUrl}
    <button
      type="button"
      class="btn copy-btn"
      aria-label={UI.lobby.copyInvite}
      title={copied ? UI.lobby.copiedInvite : UI.lobby.copyInvite}
      bind:this={inviteButton}
      onclick={() => void copyInvite()}
    >
      {#if copied}
        <Check size={16} />
        <span role="status">{UI.lobby.copiedInvite}</span>
      {:else}
        <Copy size={16} />
        <span>{phase === 'LOBBY' ? menuText.invite : UI.lobby.copyInvite}</span>
      {/if}
    </button>
    <dialog
      use:dismissOnBackdrop
      class="panel invite-dialog"
      bind:this={inviteDialog}
      aria-labelledby="invite-title"
      aria-describedby="invite-help"
      onkeydown={(event) => {
        event.stopPropagation();
      }}
      onclose={() => {
        inviteButton?.focus();
      }}
    >
      <h2 id="invite-title">{menuText.invitation}</h2>
      <p id="invite-help">
        {menuText.copyFailed}
      </p>
      <label>
        {menuText.guestLink}
        <input
          class="field-input"
          bind:this={inviteField}
          readonly
          value={inviteUrl}
          onclick={(event) => {
            event.currentTarget.select();
          }}
        />
      </label>
      <button
        type="button"
        class="btn"
        onclick={() => {
          inviteDialog?.close();
        }}>{shellText.close}</button
      >
    </dialog>
  {/if}
{/snippet}

{#snippet endMatch()}
  {#if !confirmEnd}
    <button
      type="button"
      class="menu-item danger-item"
      role="menuitem"
      onclick={() => {
        confirmEnd = true;
      }}
    >
      {UI.lobby.endMatchMenu}
    </button>
  {:else}
    <div class="confirm-box" use:reveal>
      <p class="confirm-text">
        {endMatchPrompt(goal, playedBeforeEnd, totalRounds)}
      </p>
      <div class="confirm-actions">
        <button
          type="button"
          class="btn btn-danger"
          onclick={() => {
            menuOpen = false;
            confirmEnd = false;
            onEndMatch?.();
          }}
        >
          {UI.lobby.confirmEndBtn}
        </button>
        <button
          type="button"
          class="btn"
          onclick={() => {
            confirmEnd = false;
          }}
        >
          {UI.lobby.cancelBtn}
        </button>
      </div>
    </div>
  {/if}
{/snippet}

{#snippet trigger(label: string)}
  <button
    type="button"
    class="btn menu-trigger"
    aria-label={label}
    title={collapsed ? label : undefined}
    aria-expanded={menuOpen}
    onclick={() => {
      audioPlayer.cue('click');
      menuOpen = !menuOpen;
      confirmEnd = false;
    }}
  >
    {#if collapsed}<Menu size={18} />{:else}<MoreVertical size={18} />{/if}
  </button>
{/snippet}

<div
  class="host-menu-bar"
  class:lobby={phase === 'LOBBY'}
  class:results={phase === 'ROUND_RESULTS'}
  class:collapsed
  bind:this={root}
>
  {#if collapsed}
    {#if fakeMode}<span class="fake-pill">{UI.fakeModeBadge}</span>{/if}
    <div class="dropdown-wrap">
      {@render trigger(viewerIsHost ? menuText.hostMenu : menuText.menu)}
      {#if menuOpen}
        <div class="menu-popover panel sheet">
          <div class="sheet-row">
            <span class="sheet-label">{menuText.sound}</span>
            <SoundControls />
          </div>
          {#if onOpenProfile}<button type="button" class="btn" onclick={onOpenProfile}
              >{shellText.profile}</button
            >{/if}
          {@render invite()}
          {@render roomActions?.(dismissMenu)}
          <!-- Once switched on, the meter shows on the screen itself and is switched off there. -->
          {#if !frameMeter.enabled}
            <div class="sheet-row">
              <span class="sheet-label">{menuText.versionMeter}</span>
              <VersionMeter />
            </div>
          {/if}
          {#if canEndEarly}
            <div class="host-actions" role="menu" aria-label={menuText.hostActions}>
              {@render endMatch()}
            </div>
          {/if}
        </div>
      {/if}
    </div>
  {:else}
    <SoundControls modal={phase === 'LOBBY'} />
    {#if onOpenProfile}<button type="button" class="btn" onclick={onOpenProfile}
        >{shellText.profile}</button
      >{/if}
    {#if fakeMode && phase !== 'LOBBY'}
      <span class="fake-pill">{UI.fakeModeBadge}</span>
    {/if}
    {@render invite()}
    {#if canEndEarly}
      <div class="dropdown-wrap">
        {@render trigger(menuText.hostMenu)}
        {#if menuOpen}
          <div class="menu-popover panel" role="menu">
            {@render endMatch()}
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .host-menu-bar {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    position: relative;
    flex-wrap: wrap;
  }

  .fake-pill {
    display: inline-flex;
    align-items: center;
    min-height: 32px;
    padding: 0 0.65rem;
    border-radius: 999px;
    border: 1px solid var(--paint);
    color: var(--paint);
    background-color: var(--asphalt-900);
    font-size: 0.78rem;
    font-weight: 700;
  }

  .copy-btn {
    padding: 0 0.85rem;
  }

  @media (max-width: 600px) {
    .lobby .copy-btn {
      width: var(--control-h);
      padding: 0;
    }
    .lobby .copy-btn span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  }

  .invite-dialog {
    width: min(26rem, calc(100% - 2rem));
    padding: var(--sp-4);
    color: var(--paper);
  }

  .invite-dialog::backdrop {
    background-color: var(--asphalt-900);
    opacity: 0.8;
  }

  .invite-dialog h2 {
    font-size: 1.25rem;
    margin: 0;
  }

  .invite-dialog label {
    display: grid;
    gap: var(--sp-1);
    margin-bottom: var(--sp-3);
  }

  .menu-trigger {
    min-width: var(--control-h);
    padding: 0;
  }

  .dropdown-wrap {
    position: relative;
  }

  .menu-popover {
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    min-width: 240px;
    padding: var(--sp-2);
    display: flex;
    flex-direction: column;
    gap: 4px;
    z-index: 60;
  }

  .results .menu-popover {
    width: min(18rem, calc(100vw - 2 * var(--sp-3)));
    min-width: 0;
  }
  .results .menu-item {
    min-height: var(--control-h);
  }
  .results .confirm-actions {
    flex-wrap: wrap;
  }
  @media (max-width: 740px) {
    .results {
      gap: 0;
      justify-content: flex-end;
    }
    .results .menu-popover {
      right: calc(-1 * var(--control-h));
    }
  }

  .menu-item {
    width: 100%;
    text-align: left;
    padding: 0 var(--sp-3);
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    cursor: pointer;
    color: var(--paper);
  }

  .menu-item:hover {
    background-color: var(--asphalt-700);
  }

  .danger-item {
    color: var(--signal);
  }

  .collapsed {
    flex-wrap: nowrap;
  }

  /* The sheet hangs under its button in the top corner of the round. On a phone held sideways it
     is taller than the screen, and it scrolls instead of running past the lower edge. */
  .sheet {
    width: min(18rem, calc(100vw - 2 * var(--sp-3)));
    gap: var(--sp-2);
    max-height: calc(100dvh - var(--control-h) - 2 * var(--sp-3) - 6px);
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .sheet > :global(.btn) {
    justify-content: flex-start;
  }

  .sheet-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
    min-height: var(--control-h);
    padding-left: var(--sp-1);
  }

  .sheet-label {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }

  .host-actions {
    border-top: 1px solid var(--line);
    padding-top: var(--sp-2);
  }

  .confirm-box {
    padding: var(--sp-2);
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
  }

  .confirm-text {
    margin: 0;
    font-size: 0.9rem;
  }

  .confirm-actions {
    display: flex;
    gap: var(--sp-2);
  }
</style>
