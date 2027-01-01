<script lang="ts">
  import googleMaps from '../assets/google-maps-white.svg';
  import { UI } from '../i18n/messages';
  import { onMount } from 'svelte';
  import type { NmpzTilePlan } from '$shared/nmpz-tiles';
  import { PANO_LOAD_TIMEOUT_MS } from '$shared/round-timing';
  import { renderNmpzTiles } from '../lib/nmpz-tiles';
  import { fitNmpzWidth } from '../lib/nmpz-viewport';

  let {
    plan,
    frameUrl,
    onReady,
    onFailure,
  }: {
    plan: NmpzTilePlan;
    frameUrl: string;
    onReady: (countedLoad: boolean, element: HTMLElement) => void;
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
      onReady(false, canvas);
    }, fail);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  });
</script>

<div class="picture" class:pending={!painted} style:width={fitNmpzWidth(plan)}>
  <div role="img" aria-label={UI.round.nmpzFrame}>
    <canvas
      bind:this={canvas}
      data-testid="nmpz-tiles"
      aria-hidden="true"
      width={plan.width}
      height={plan.height}
    ></canvas>
  </div>
  {#if plan.credits}
    <div class="attribution">
      <img src={googleMaps} alt="Google Maps" />
      <span>{plan.credits.copyright}</span>
      <a href={plan.credits.reportProblemLink} target="_blank" rel="noopener noreferrer"
        >{UI.round.nmpzReport}</a
      >
    </div>
  {/if}
</div>

<style>
  .pending {
    visibility: hidden;
  }
  .picture {
    position: relative;
    min-width: 0;
  }
  .attribution {
    position: absolute;
    bottom: 0;
    inset-inline: 0;
    z-index: 24;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    flex-wrap: wrap;
    color: var(--paper);
    font-size: 12px;
    pointer-events: none;
  }
  .attribution :is(img, span, a) {
    background: var(--asphalt-900);
    padding: 4px 6px;
  }
  .attribution img {
    height: 18px;
    box-sizing: content-box;
  }
  .attribution a {
    pointer-events: auto;
    color: inherit;
    margin-left: auto;
  }
  canvas {
    width: 100%;
    display: block;
    height: auto;
    pointer-events: none;
    user-select: none;
  }
</style>
