<script lang="ts">
  import { Expand, Map as MapIcon, Pin, PinOff, Shrink, X } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import { RU } from '../i18n/ru';
  import { audioPlayer } from '../lib/audio-settings.svelte';
  import { attachGlobalKeys } from '../lib/keys';
  import { MAP_SIZES, type MapSize } from '../lib/round-map-size';

  interface Props {
    pinnedSize: MapSize | null;
    onSubmitGuess: () => void;
    children: Snippet;
    answer: Snippet;
  }

  let { pinnedSize = $bindable(), onSubmitGuess, children, answer }: Props = $props();
  let mapHovered = $state(false);
  let hoverSize = $state<MapSize>('medium');
  let previewSize = $state<MapSize | null>(null);
  let mobileMapOpen = $state(false);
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

  $effect(() => {
    const narrowScreen = matchMedia('(max-width: 899px)');
    return attachGlobalKeys(() => ({
      onEnter: onSubmitGuess,
      onToggleMap: () => {
        if (narrowScreen.matches) {
          audioPlayer.cue('click');
          mobileMapOpen = !mobileMapOpen;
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
    }));
  });
</script>

<button
  type="button"
  class="btn btn-primary mobile-map-fab"
  onclick={() => {
    audioPlayer.cue('click');
    mobileMapOpen = true;
  }}
>
  <MapIcon size={18} />
  <span>{RU.round.openMapBtn}</span>
</button>

<section
  class="map-dock panel"
  class:expanded={desktopSize !== 'small'}
  class:large={desktopSize === 'large'}
  class:mobile-open={mobileMapOpen}
  aria-label="Карта догадки"
  onmouseenter={() => (mapHovered = true)}
  onmouseleave={() => {
    mapHovered = false;
    previewSize = null;
  }}
>
  <div class="mobile-sheet-head">
    <span>Карта (M)</span>
    <button
      type="button"
      class="btn"
      onclick={() => {
        audioPlayer.cue('click');
        mobileMapOpen = false;
      }}
    >
      <X size={16} />
      <span>{RU.round.closeMapBtn}</span>
    </button>
  </div>

  <div class="map-frame">
    <div
      class="size-controls"
      role="group"
      aria-label={RU.round.mapSize}
      onfocusout={(event) => {
        const next = event.relatedTarget;
        if (!mapHovered && !(next instanceof Node && event.currentTarget.contains(next))) {
          previewSize = null;
        }
      }}
    >
      <button
        type="button"
        class="btn"
        aria-label={RU.round.shrinkMap}
        aria-disabled={desktopSize === 'small'}
        title={RU.round.shrinkMap}
        onclick={() => {
          changeSize(-1);
        }}
      >
        <Shrink size={18} />
      </button>
      <button
        type="button"
        class="btn"
        aria-label={RU.round.enlargeMap}
        aria-disabled={desktopSize === 'large'}
        title={RU.round.enlargeMap}
        onclick={() => {
          changeSize(1);
        }}
      >
        <Expand size={18} />
      </button>
      <button
        type="button"
        class="btn"
        class:btn-primary={pinnedSize !== null}
        aria-label={RU.round.pinMapSize}
        aria-pressed={pinnedSize !== null}
        title={pinnedSize ? RU.round.unpinMapSize : RU.round.pinMapSize}
        onclick={() => {
          togglePin(desktopSize);
        }}
      >
        {#if pinnedSize}
          <PinOff size={18} />
        {:else}
          <Pin size={18} />
        {/if}
      </button>
    </div>
    {@render children()}
  </div>

  {@render answer()}
</section>

<style>
  .map-dock {
    position: absolute;
    right: var(--sp-3);
    bottom: 2.2rem;
    width: 340px;
    height: min(290px, 55dvh);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    z-index: 25;
    background-color: var(--asphalt-900);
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
  .map-frame {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  .size-controls {
    position: absolute;
    right: var(--sp-12);
    bottom: var(--sp-6);
    z-index: 6;
    display: flex;
    gap: var(--sp-1);
  }
  .size-controls .btn {
    width: var(--control-h);
    padding: 0;
  }
  .size-controls [aria-disabled='true'] {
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
      z-index: 25;
    }

    .map-dock,
    .size-controls {
      display: none;
    }

    .map-dock.mobile-open {
      display: flex;
      inset: 0;
      width: 100%;
      height: 100%;
      border-radius: 0;
      z-index: 45;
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
