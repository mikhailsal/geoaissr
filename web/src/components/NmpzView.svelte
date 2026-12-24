<script lang="ts">
  import { devicePixelRatio } from 'svelte/reactivity/window';
  import { nmpzDisplayWidth } from '../lib/nmpz-viewport';
  import type { Opening } from '$shared/dejavu';
  import { NMPZ_FOV, NMPZ_PITCH, type NmpzFrameView } from '$shared/nmpz';
  import { PANO_LOAD_TIMEOUT_MS } from '$shared/round-timing';
  import { RU } from '../i18n/ru';
  import { subscribeMapsAuthFailure } from '../lib/maps-loader';
  import { mountNmpzPanorama } from '../lib/nmpz-panorama';
  import { streetViewImagery } from '../lib/street-view-imagery';
  import NmpzStill from './NmpzStill.svelte';
  import NmpzTiles from './NmpzTiles.svelte';

  let {
    frame,
    locked,
    panoId,
    browserMapsKey,
    covered,
    onReady,
  }: {
    frame: NmpzFrameView;
    locked?: Opening;
    panoId?: string;
    browserMapsKey: string | null;
    covered: boolean;
    onReady: (
      countedLoad: boolean,
      element: HTMLElement,
      current?: () => boolean,
      imagery?: () => boolean,
    ) => void;
  } = $props();
  let host = $state<HTMLDivElement>();
  let failed = $state(false);
  const panoramaId = $derived(locked ? panoId : frame.panoramaId);
  const showPanorama = $derived(Boolean(panoramaId && browserMapsKey && !failed));
  const heading = $derived(frame.heading);
  $effect(() => {
    const element = host;
    if (!panoramaId || !browserMapsKey || !element || failed) return;
    const controller = new AbortController();
    const fallback = (): void => {
      if (!controller.signal.aborted) failed = true;
    };
    let reported = false;
    const timeout = window.setTimeout(fallback, PANO_LOAD_TIMEOUT_MS);
    const unsubscribe = subscribeMapsAuthFailure(fallback);
    void mountNmpzPanorama(
      browserMapsKey,
      element,
      { panoramaId, opening: locked ?? { heading, pitch: NMPZ_PITCH, horizontalFov: NMPZ_FOV } },
      controller.signal,
      (ok, current) => {
        if (!ok) {
          fallback();
          return;
        }
        window.clearTimeout(timeout);
        if (reported || failed || !current()) return;
        reported = true;
        onReady(true, element, () => !failed && current(), streetViewImagery(element));
      },
    ).catch(fallback);
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
      unsubscribe();
    };
  });
</script>

{#if locked && !showPanorama}
  <!-- The bot JPEG is narrower. Never substitute it or acknowledge a failed load. -->
  <div class="frame" class:covered>
    <p class="panel" role="alert">{browserMapsKey ? RU.round.panoError : RU.round.mapsBlocked}</p>
  </div>
{:else if !locked && frame.tilePlan && !failed}
  <div class="frame" class:covered>
    <NmpzTiles
      plan={frame.tilePlan}
      frameUrl={frame.url}
      {onReady}
      onFailure={() => {
        failed = true;
      }}
    />
  </div>
{:else if showPanorama}
  <div class="frame" class:covered>
    <div
      class="panorama"
      data-testid="nmpz-panorama"
      style:--ratio={frame.width / frame.height}
      style:width={nmpzDisplayWidth(frame, devicePixelRatio.current || 1)}
      bind:this={host}
    ></div>
  </div>
{:else}
  <NmpzStill
    {frame}
    {covered}
    onload={(element: HTMLImageElement) => {
      onReady(false, element);
    }}
  />
  {#if (frame.panoramaId || frame.tilePlan || frame.hdUnavailable) && !covered}
    <p class="quality-note panel" role="status">{RU.round.nmpzHdFallback}</p>
  {/if}
{/if}

<style>
  .frame {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .covered {
    visibility: hidden;
  }
  .panorama {
    aspect-ratio: var(--ratio);
  }
  .quality-note {
    position: absolute;
    bottom: var(--sp-4);
    left: var(--sp-4);
    margin: 0;
    padding: var(--sp-2) var(--sp-3);
    max-width: calc(100% - 2 * var(--sp-4));
    pointer-events: none;
  }
</style>
