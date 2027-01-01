<script lang="ts">
  import { lobby } from '../i18n/lobby';
  import { ArrowLeftRight } from '@lucide/svelte';
  import type { AvatarGesture } from '$shared/avatar';
  import { gestureLabels } from '../lib/lobby-avatars.svelte';
  import GestureIcon from './GestureIcon.svelte';

  let { disabled, onGesture }: { disabled: boolean; onGesture: (gesture: AvatarGesture) => void } =
    $props();
  // Two sets of nine: what the character feels, and what its whole body does. A phone shows
  // one set at a time.
  const sets: { id: string; label: string; gestures: readonly AvatarGesture[] }[] = [
    {
      id: 'emotes',
      label: lobby.showEmotes,
      gestures: ['gg', 'laugh', 'cheer', 'wave', 'think', 'joy', 'cool', 'clap', 'box'],
    },
    {
      id: 'stunts',
      label: lobby.showStunts,
      gestures: ['spin', 'jump', 'flip', 'kick', 'split', 'dance', 'squat', 'jacks', 'prisyadka'],
    },
  ];
  let page = $state(0);
  const other = $derived(sets[1 - page]?.label ?? '');
</script>

<div class="gestures" role="group" aria-label={lobby.gestures} data-page={sets[page]?.id}>
  {#each sets as set (set.id)}
    <div class="set" data-set={set.id}>
      {#each set.gestures as g (g)}
        <button
          class="gesture"
          type="button"
          {disabled}
          aria-label={gestureLabels[g]}
          title={gestureLabels[g]}
          onclick={() => {
            onGesture(g);
          }}
        >
          <GestureIcon kind={g} size={23} />
        </button>
      {/each}
    </div>
  {/each}
  <button
    class="gesture more"
    type="button"
    aria-label={other}
    title={other}
    onclick={() => {
      page = 1 - page;
    }}
  >
    <ArrowLeftRight size={22} aria-hidden="true" />
  </button>
</div>

<style>
  /* Two rows of nine: emotes above, stunts below. */
  .gestures {
    display: grid;
    grid-template-columns: repeat(9, minmax(var(--control-h), 1fr));
    gap: var(--sp-1);
  }
  .set {
    display: contents;
  }
  .gesture {
    display: grid;
    place-items: center;
    padding: 0;
    cursor: pointer;
    border: 1px solid var(--orbit-edge);
    border-radius: var(--radius-md);
    color: var(--paper);
    background: var(--orbit-plate);
    transition:
      transform var(--dur-fast) var(--ease),
      background var(--dur-fast);
  }
  .gesture:hover:enabled {
    transform: translateY(-2px);
    background: var(--orbit-hover);
  }
  .gesture:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .more {
    display: none;
  }
  /* A phone has room for ten buttons: one set, and the button that swaps the sets. */
  @media (orientation: portrait) and (max-width: 480px),
    (orientation: landscape) and (max-height: 480px) {
    .gestures {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
    .gestures[data-page='emotes'] .set[data-set='stunts'],
    .gestures[data-page='stunts'] .set[data-set='emotes'] {
      display: none;
    }
    .more {
      display: grid;
      grid-area: 2 / 5;
    }
  }
</style>
