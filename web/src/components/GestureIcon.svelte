<script lang="ts">
  import {
    ArrowBigDownDash,
    ArrowBigUpDash,
    Footprints,
    IterationCcw,
    MoveHorizontal,
    Music,
    Rotate3d,
    Star,
    Tornado,
  } from '@lucide/svelte';
  import type { AvatarGesture } from '$shared/avatar';

  let { kind, size = 24 }: { kind: AvatarGesture; size?: number } = $props();
  // Emotes show their emoji. Gestures that move the whole figure are drawn as line icons.
  const drawn: Partial<Record<AvatarGesture, typeof Rotate3d>> = {
    spin: Rotate3d,
    jump: ArrowBigUpDash,
    flip: IterationCcw,
    kick: Tornado,
    split: MoveHorizontal,
    dance: Music,
    squat: ArrowBigDownDash,
    jacks: Star,
    prisyadka: Footprints,
  };
  const Icon = $derived(drawn[kind]);
</script>

{#if Icon}
  <Icon {size} aria-hidden="true" />
{:else}
  <img alt="" src={'/orbit-stage/emote-' + kind + '.png'} />
{/if}

<style>
  img {
    width: 28px;
    height: 28px;
    object-fit: contain;
  }
</style>
