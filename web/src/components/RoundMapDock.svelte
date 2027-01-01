<script lang="ts">
  import { roundCopy } from '../i18n/round';
  import { ArrowDownRight, ArrowUpLeft, Map as MapIcon, Pin, PinOff, X } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import { UI } from '../i18n/messages';
  import { audioPlayer } from '../lib/audio-settings.svelte';
  import { attachGlobalKeys, type GlobalKeyHandlers } from '../lib/keys';
  import { MAP_SIZES, type MapSize } from '../lib/round-map-size';

  interface Props {
    pinnedSize: MapSize | null;
    mobileMapOpen: boolean;
    onSubmitGuess: () => void;
    /** The round shutter still hides the map: it is mounted, and no key or focus reaches it. */
    covered?: boolean;
    children: Snippet;
    answer: Snippet;
  }

  let {
    pinnedSize = $bindable(),
    mobileMapOpen = $bindable(),
    onSubmitGuess,
    covered = false,
    children,
    answer,
  }: Props = $props();
  let mapHovered = $state(false);
  let hoverSize = $state<MapSize>('medium');
  let previewSize = $state<MapSize | null>(null);
  let returnFocus: HTMLElement | null = null;
  let mapButton: HTMLButtonElement;
  let dock: HTMLElement;
  const desktopSize = $derived(pinnedSize ?? previewSize ?? (mapHovered ? hoverSize : 'small'));

  function changeSize(step: -1 | 1): void {
    const nextSize = MAP_SIZES[MAP_SIZES.indexOf(desktopSize) + step];
    if (!nextSize) return;
    audioPlayer.cue('click');
    if (pinnedSize) {
      pinnedSize = nextSize;
      return;
    }
    previewSize = nextSize;
    if (nextSize !== 'small') hoverSize = nextSize;
  }

  function togglePin(size: MapSize): void {
    audioPlayer.cue('click');
    if (pinnedSize) hoverSize = pinnedSize === 'large' ? 'large' : 'medium';
    pinnedSize = pinnedSize ? null : size;
    previewSize = null;
  }

  function clearPreviewOnMouseMove(event: MouseEvent): void {
    // A resize can move the toolbar out from under the pointer without a mouse move.
    if (previewSize && event.target instanceof Node && !dock.contains(event.target)) {
      previewSize = null;
    }
  }

  function toggleMobileMap(opener: Element | null = document.activeElement): void {
    audioPlayer.cue('click');
    // Capture focus before the round controls become inert.
    if (!mobileMapOpen) {
      returnFocus = opener instanceof HTMLElement && opener !== document.body ? opener : mapButton;
    }
    mobileMapOpen = !mobileMapOpen;
  }

  $effect(() => {
    if (mobileMapOpen) {
      dock.focus({ preventScroll: true });
    } else if (returnFocus) {
      // A pointer press on the map may have dismissed the menu that opened it.
      const target = returnFocus.isConnected ? returnFocus : mapButton;
      target.focus({ preventScroll: true });
      returnFocus = null;
    }
  });

  $effect(() => {
    const narrowScreen = matchMedia('(max-width: 899px)');
    const detach = attachGlobalKeys(() => (covered ? {} : mapKeys(narrowScreen)));
    // A key can open the map before the browser delivers the change to a narrow viewport.
    const closeOnDesktop = (): void => {
      if (!narrowScreen.matches) mobileMapOpen = false;
    };
    narrowScreen.addEventListener('change', closeOnDesktop);
    return () => {
      narrowScreen.removeEventListener('change', closeOnDesktop);
      detach();
      mobileMapOpen = false;
    };
  });

  function mapKeys(narrowScreen: MediaQueryList): GlobalKeyHandlers {
    return {
      onEnter: onSubmitGuess,
      onToggleMap: () => {
        if (narrowScreen.matches) {
          toggleMobileMap();
        } else {
          togglePin(desktopSize === 'small' ? hoverSize : desktopSize);
        }
      },
      onEscape: () => {
        mobileMapOpen = false;
        if (narrowScreen.matches) return;
        pinnedSize = null;
        previewSize = null;
        mapHovered = false;
      },
    };
  }
</script>

<svelte:window
  onmousemove={clearPreviewOnMouseMove}
  onmouseout={(event: MouseEvent) => {
    if (event.relatedTarget === null) previewSize = null;
  }}
/>

<button
  type="button"
  class="btn btn-primary mobile-map-fab"
  bind:this={mapButton}
  inert={covered || mobileMapOpen}
  onclick={(event) => {
    toggleMobileMap(event.currentTarget);
  }}
>
  <MapIcon size={18} />
  <span>{UI.round.openMapBtn}</span>
</button>

<section
  class="map-dock"
  class:expanded={desktopSize !== 'small'}
  class:large={desktopSize === 'large'}
  class:mobile-open={mobileMapOpen}
  inert={covered}
  aria-label={roundCopy.guessMap}
  tabindex="-1"
  bind:this={dock}
  onmouseleave={() => (mapHovered = false)}
>
  <div
    class="size-controls"
    role="group"
    aria-label={UI.round.mapSize}
    onfocusout={(event) => {
      const next = event.relatedTarget;
      if (!mapHovered && !(next instanceof Node && event.currentTarget.contains(next))) {
        previewSize = null;
      }
    }}
  >
    <button
      type="button"
      class="size-button"
      aria-label={UI.round.enlargeMap}
      aria-disabled={desktopSize === 'large'}
      title={UI.round.enlargeMap}
      onclick={() => {
        changeSize(1);
      }}
    >
      <span class="size-icon"><ArrowUpLeft size={15} /></span>
    </button>
    <button
      type="button"
      class="size-button"
      aria-label={UI.round.shrinkMap}
      aria-disabled={desktopSize === 'small'}
      title={UI.round.shrinkMap}
      onclick={() => {
        changeSize(-1);
      }}
    >
      <span class="size-icon"><ArrowDownRight size={15} /></span>
    </button>
    <button
      type="button"
      class="size-button"
      aria-label={UI.round.pinMapSize}
      aria-pressed={pinnedSize !== null}
      title={pinnedSize ? UI.round.unpinMapSize : UI.round.pinMapSize}
      onclick={() => {
        togglePin(desktopSize);
      }}
    >
      <span class="size-icon">
        {#if pinnedSize}
          <PinOff size={15} />
        {:else}
          <Pin size={15} />
        {/if}
      </span>
    </button>
  </div>

  <div class="map-panel panel" role="group" onmouseenter={() => (mapHovered = true)}>
    <div class="mobile-sheet-head">
      <span>{roundCopy.mapShortcut}</span>
      <button
        type="button"
        class="btn"
        onclick={() => {
          toggleMobileMap();
        }}
      >
        <X size={16} />
        <span>{UI.round.closeMapBtn}</span>
      </button>
    </div>

    <div class="map-frame">
      {@render children()}
    </div>
    {@render answer()}
  </div>
</section>

<style>
  .map-dock {
    position: absolute;
    right: var(--sp-3);
    bottom: 2.2rem;
    width: 340px;
    height: min(290px, 55dvh);
    /* Leave the full toolbar below the measured HUD, including its top inset and timer pulse. */
    max-height: calc(100dvh - 2.2rem - var(--control-h) - var(--hud-height) - var(--sp-4));
    /* Under the round shutter (24) and timer (23). */
    z-index: 22;
    opacity: 0.8;
    transition:
      opacity var(--dur-fast) var(--ease),
      width var(--dur-fast) var(--ease),
      height var(--dur-fast) var(--ease);
  }
  .map-dock:hover,
  .map-dock:focus-within,
  .map-dock.expanded,
  .map-dock.mobile-open {
    opacity: 1;
  }
  .map-dock.expanded {
    width: min(560px, 52vw);
    height: min(440px, 65dvh);
  }
  .map-dock.large {
    width: min(760px, 68vw);
    height: min(570px, 76dvh);
  }
  .map-panel {
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background-color: var(--asphalt-900);
  }
  .map-frame {
    flex: 1;
    min-height: 0;
  }
  /* Fade out only: a hit target must never appear before its icon. */
  .size-controls {
    position: absolute;
    left: 0;
    bottom: 100%;
    display: flex;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--dur-fast) var(--ease);
  }
  .map-dock:hover .size-controls,
  .map-dock:focus-within .size-controls,
  .map-dock.expanded .size-controls {
    opacity: 1;
    pointer-events: auto;
    transition: none;
  }
  @media (hover: none), (any-pointer: coarse) {
    .size-controls {
      opacity: 1;
      pointer-events: auto;
      transition: none;
    }
  }
  .size-button {
    display: grid;
    place-items: end center;
    width: var(--control-h);
    min-height: var(--control-h);
    padding: 0 0 var(--sp-1);
    border: 0;
    background: transparent;
    color: var(--paper);
  }
  .size-icon {
    display: grid;
    place-items: center;
    width: var(--sp-6);
    height: var(--sp-6);
    border: 1px solid var(--line);
    border-radius: 50%;
    background-color: var(--asphalt-900);
  }
  .size-button:hover:not([aria-disabled='true']) .size-icon {
    border-color: var(--paper-dim);
  }
  .size-button:focus-visible {
    outline: none;
  }
  .size-button:focus-visible .size-icon {
    outline: 2px solid var(--paint);
    outline-offset: 2px;
  }
  .size-button[aria-pressed='true'] .size-icon {
    border-color: var(--paper);
    background-color: var(--paper);
    color: var(--asphalt-900);
  }
  .size-button[aria-disabled='true'] {
    color: var(--paper-dim);
    cursor: not-allowed;
  }
  .mobile-sheet-head,
  .mobile-map-fab {
    display: none;
  }
  @media (max-width: 899px) {
    .mobile-map-fab {
      display: inline-flex;
      position: absolute;
      right: var(--sp-3);
      bottom: 2.2rem;
      z-index: 23;
    }

    .map-dock,
    .size-controls {
      display: none;
    }

    .map-dock.mobile-open {
      display: block;
      inset: 0;
      width: 100%;
      height: 100%;
      max-height: none;
      z-index: 45;
    }

    .map-panel {
      border-radius: 0;
    }

    .mobile-sheet-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--sp-2) var(--sp-3);
      border-bottom: 1px solid var(--line);
    }
  }
</style>
