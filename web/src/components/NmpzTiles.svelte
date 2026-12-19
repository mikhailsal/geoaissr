<script lang="ts">
  import { onMount } from 'svelte';
  import { devicePixelRatio } from 'svelte/reactivity/window';
  import type { NmpzTilePlan } from '$shared/nmpz-tiles';
  import { PANO_LOAD_TIMEOUT_MS } from '$shared/round-timing';
  import { RU } from '../i18n/ru';
  import { renderNmpzTiles } from '../lib/nmpz-tiles';
  import { nmpzDisplayWidth } from '../lib/nmpz-viewport';

  let {
    plan,
    frameUrl,
    onReady,
    onFailure,
  }: {
    plan: NmpzTilePlan;
    frameUrl: string;
    onReady: (countedLoad: boolean) => void;
    onFailure: () => void;
  } = $props();
  let canvas: HTMLCanvasElement;
  let painted = $state(false);

  // Round keys the viewer by frame URL. State broadcasts and resizes never restart a render.
  onMount(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const fail = () => {
      if (signal.aborted) return;
      controller.abort();
      onFailure();
    };
    const timeout = window.setTimeout(fail, PANO_LOAD_TIMEOUT_MS);
    void renderNmpzTiles(canvas, plan, frameUrl, signal).then(() => {
      window.clearTimeout(timeout);
      if (signal.aborted) return;
      painted = true;
      onReady(false);
    }, fail);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  });
</script>

<canvas
  bind:this={canvas}
  class:pending={!painted}
  data-testid="nmpz-tiles"
  role="img"
  aria-label={RU.round.nmpzFrame}
  width={plan.width}
  height={plan.height}
  style:width={nmpzDisplayWidth(plan, devicePixelRatio.current || 1)}
></canvas>

<style>
  .pending {
    visibility: hidden;
  }
  canvas {
    display: block;
    height: auto;
    pointer-events: none;
    user-select: none;
  }
</style>
