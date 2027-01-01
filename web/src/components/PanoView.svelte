<script lang="ts">
  import { roundCopy } from '../i18n/round';
  import { Navigation } from '@lucide/svelte';
  import { onDestroy } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import type { Opening } from '$shared/dejavu';
  import { atOpening, restoreOpening, sdkCamera } from '../lib/camera-geometry';
  import { renderFakePanoCanvas } from '../lib/fake-canvas';
  import { mountReusableStreetView } from '../lib/maps-loader';
  import { FAKE_OPENING, INTERACTIVE_OPENING } from '../lib/opening-view';
  import { matchesCamera, streetViewImagery } from '../lib/street-view-imagery';
  import type { ReadyFrame } from '../lib/visible-frame';
  import { UI } from '../i18n/messages';

  type StreetView = NonNullable<Awaited<ReturnType<typeof mountReusableStreetView>>>;

  interface Props {
    opening?: Opening;
    locked?: boolean;
    fakeMode: boolean;
    browserMapsKey: string | null;
    panoId: string;
    fakeSceneIndex: number;
    roundNumber: number;
    moveEnabled: boolean;
    covered: boolean;
    preloadAllowed: boolean;
    blink?: boolean;
    onFrame?: (frame: ReadyFrame | null) => void;
    onPanoLoaded: (roundNumber: number, countedLoad: boolean) => void;
    onClientError: (source: 'maps_js' | 'pano', code: string, message: string) => void;
    /** Camera heading in degrees, for the compass tape. */
    heading?: number | null;
  }

  let {
    opening,
    locked = false,
    fakeMode,
    browserMapsKey,
    panoId,
    fakeSceneIndex,
    roundNumber,
    moveEnabled,
    covered,
    preloadAllowed,
    blink = false,
    onFrame,
    onPanoLoaded,
    onClientError,
    heading = $bindable(0),
  }: Props = $props();

  let googleHost = $state<HTMLDivElement | null>(null);
  let fakeCanvas = $state<HTMLCanvasElement | null>(null);
  let fakeWrap = $state<HTMLDivElement | null>(null);
  const initial = $derived(opening ?? (fakeMode ? FAKE_OPENING : INTERACTIVE_OPENING));
  let fakeHeading = $state(FAKE_OPENING.heading);
  let fakeFov = $state(FAKE_OPENING.horizontalFov);
  let fakeStep = $state(0);
  let canvasW = $state(1280);
  let canvasH = $state(720);
  let panoErr = $state<string | null>(null);
  let resetForRound = -1;
  let hadPanoError = false;
  let imagery: ReadyFrame['imagery'];
  let shownPanoKey = '';
  let pendingBlinkRound: number | null = null;
  let preloadedKey = '';
  let stopPreload: (() => void) | undefined;

  const loadedRounds = new SvelteSet<string>();
  let dragging = false;
  let lastX = 0;

  // Switching from loading to active can reattach the listeners for the same panorama.
  // Only count an outstanding request when the camera itself goes away.
  onDestroy(() => {
    imagery?.stop();
    if (pendingBlinkRound !== null) onPanoLoaded(pendingBlinkRound, true);
  });

  function resetCamera(pano: StreetView): void {
    restoreOpening(pano, initial);
    heading = pano.getPov().heading;
  }

  function canPreload(): boolean {
    return covered && preloadAllowed;
  }

  function preload(pano: StreetView, id: string, key: string): void {
    if (!canPreload() || preloadedKey === key || pano.getPano() !== id) return;
    preloadedKey = key;
    const headings = [60, 120, 180, 240, 300];
    const pauseMs = 300;
    let index = 0;
    let timer: number;
    const stop = (): void => {
      window.clearTimeout(timer);
      stopPreload = undefined;
      if (index !== 0 && pano.getPano() === id) resetCamera(pano);
    };
    stopPreload = stop;
    const advance = (): void => {
      const next = headings[index];
      if (!canPreload() || pano.getPano() !== id || next === undefined) {
        stop();
        return;
      }
      index += 1;
      pano.setPov({ heading: next, pitch: initial.pitch });
      timer = window.setTimeout(advance, pauseMs);
    };
    // Street View has no tile-ready event. Give each view, including the initial one, time to load.
    timer = window.setTimeout(advance, pauseMs);
  }

  $effect.pre(() => {
    // Restore the compass and camera before the update that gives control to the player.
    if (!canPreload()) stopPreload?.();
  });

  $effect(() => {
    if (resetForRound !== roundNumber) {
      resetForRound = roundNumber;
      fakeHeading = initial.heading;
      fakeFov = initial.horizontalFov;
      fakeStep = 0;
      panoErr = null;
    }
  });

  $effect(() => {
    const el = fakeWrap;
    if (!fakeMode || !el) return;
    const update = (): void => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        canvasW = Math.round(rect.width);
        canvasH = Math.round(rect.height);
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  });

  $effect(() => {
    if (!fakeMode || !fakeCanvas) return;
    const dpr = window.devicePixelRatio || 1;
    fakeCanvas.width = Math.round(canvasW * dpr);
    fakeCanvas.height = Math.round(canvasH * dpr);
    const ctx = fakeCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderFakePanoCanvas(
      ctx,
      canvasW,
      canvasH,
      fakeSceneIndex,
      {
        heading: fakeHeading,
        pitch: initial.pitch,
        horizontalFov: fakeFov,
      },
      fakeStep,
    );
    if (!loadedRounds.has(`fake:${roundNumber}`)) {
      loadedRounds.add(`fake:${roundNumber}`);
      onPanoLoaded(roundNumber, true);
      onFrame?.({
        element: fakeCanvas,
        current: () =>
          fakeHeading === initial.heading && fakeFov === initial.horizontalFov && fakeStep === 0,
      });
    }
  });

  function handleStatus(
    pano: StreetView,
    element: HTMLElement,
    id: string,
    loadKey: string,
    requestedRound: number,
    current: () => boolean,
  ): void {
    const status = pano.getStatus();
    pendingBlinkRound = null;
    if (status !== 'OK') {
      imagery?.stop();
      onFrame?.(null);
      stopPreload?.();
      panoErr = UI.round.panoError;
      hadPanoError = true;
      onClientError('pano', status, `StreetView status: ${status}`);
      return;
    }
    panoErr = null;
    if (hadPanoError) {
      hadPanoError = false;
      onClientError('pano', 'OK', '');
    }
    if (!current()) return;
    if (!loadedRounds.has(loadKey)) {
      if (opening && !atOpening(pano, opening)) resetCamera(pano);
      loadedRounds.add(loadKey);
      onPanoLoaded(requestedRound, true);
    }
    imagery?.sampleAfterStatus(current);
    onFrame?.({
      element,
      current: () => current() && (!opening || atOpening(pano, opening)),
      imagery,
    });
    preload(pano, id, loadKey);
  }

  function loadFailed(err: unknown): void {
    pendingBlinkRound = null;
    imagery?.stop();
    onFrame?.(null);
    const msg = err instanceof Error ? err.message : UI.round.panoError;
    panoErr = UI.round.panoError;
    hadPanoError = true;
    onClientError('maps_js', 'street_view_load', msg);
  }

  $effect(() => {
    const element = googleHost;
    if (fakeMode || locked || !element || !panoId) return;
    if (!browserMapsKey) {
      panoErr = UI.round.mapsBlocked;
      hadPanoError = true;
      onClientError('maps_js', 'missing_key', 'Missing browser Maps key');
      return;
    }
    let cancelled = false;
    let statusListener: { remove: () => void } | null = null;
    let povListener: { remove: () => void } | null = null;
    const id = panoId;
    const requestedRound = roundNumber;
    const loadKey = `${requestedRound}:${id}`;
    void mountReusableStreetView(browserMapsKey, element, moveEnabled, () => !cancelled)
      .then((pano) => {
        if (cancelled || !pano) return;
        const current = () => !cancelled && pano.getPano() === id && pano.getStatus() === 'OK';
        const notifyStatus = (): void => {
          if (cancelled) return;
          handleStatus(pano, element, id, loadKey, requestedRound, current);
        };
        const alreadyLoaded = current();
        statusListener = pano.addListener('status_changed', notifyStatus);
        povListener = pano.addListener('pov_changed', () => {
          if (!cancelled) heading = pano.getPov().heading;
        });
        // Keep the player's camera when options change within the same round.
        if (shownPanoKey !== loadKey) {
          shownPanoKey = loadKey;
          pendingBlinkRound = blink ? requestedRound : null;
          imagery?.stop();
          const { pov, zoom } = sdkCamera(initial);
          const atStart = () => pano.getPano() === id && matchesCamera(pano, pov, zoom);
          imagery = onFrame ? streetViewImagery(element, atStart, !alreadyLoaded) : undefined;
          pano.setPano(id);
          resetCamera(pano);
        }
        heading = pano.getPov().heading;
        if (alreadyLoaded) {
          notifyStatus();
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) loadFailed(err);
      });
    return () => {
      cancelled = true;
      stopPreload?.();
      statusListener?.remove();
      povListener?.remove();
    };
  });

  function rotateBy(delta: number): void {
    if (!locked && !covered) fakeHeading = (fakeHeading + delta + 360) % 360;
  }

  function zoomBy(direction: number): void {
    if (!locked && !covered) fakeFov = Math.max(10, Math.min(180, fakeFov * 2 ** direction));
  }

  $effect(() => {
    if (fakeMode) heading = fakeHeading;
  });

  function handlePointerDown(event: PointerEvent): void {
    if (locked || covered) return;
    dragging = true;
    lastX = event.clientX;
    fakeCanvas?.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!dragging) return;
    const dx = event.clientX - lastX;
    lastX = event.clientX;
    rotateBy(-dx * 0.28);
  }

  function handlePointerUp(event: PointerEvent): void {
    if (!dragging) return;
    dragging = false;
    try {
      fakeCanvas?.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore
    }
  }
</script>

<div
  class="pano-root"
  data-fake-pano={fakeMode ? 'true' : 'false'}
  data-controls={locked ? 'nmpz' : moveEnabled ? 'moving' : 'stationary'}
  data-heading={fakeMode ? fakeHeading : heading}
  data-pitch={initial.pitch}
  data-horizontal-fov={fakeMode ? fakeFov : initial.horizontalFov}
>
  {#if fakeMode}
    <div class="fake-pano-wrap" bind:this={fakeWrap} inert={covered || locked}>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div
        class="pano-focus-layer"
        tabindex="0"
        role="application"
        aria-label={roundCopy.panorama}
        onkeydown={(e) => {
          if (e.key === 'ArrowLeft') rotateBy(-15);
          if (e.key === 'ArrowRight') rotateBy(15);
          if (e.key === '+' || e.key === '=') zoomBy(-1);
          if (e.key === '-') zoomBy(1);
        }}
      >
        <canvas
          bind:this={fakeCanvas}
          class="fake-pano-canvas"
          aria-hidden="true"
          onwheel={(event) => {
            zoomBy(Math.sign(event.deltaY));
          }}
          onpointerdown={handlePointerDown}
          onpointermove={handlePointerMove}
          onpointerup={handlePointerUp}
          onpointercancel={handlePointerUp}
        ></canvas>
      </div>

      {#if moveEnabled && !locked}
        <div class="fake-move-controls">
          <button type="button" class="btn" onclick={() => (fakeStep += 1)}>
            <Navigation size={16} />
            <span>{roundCopy.step}</span>
          </button>
          <button
            type="button"
            class="btn"
            onclick={() => {
              rotateBy(-45);
            }}
          >
            {roundCopy.turn}
          </button>
        </div>
      {/if}
    </div>
  {:else}
    <div class="google-pano-host" bind:this={googleHost} inert={covered} data-map-surface></div>
  {/if}

  {#if panoErr}
    <div class="pano-error panel" role="alert">{panoErr}</div>
  {/if}
</div>

<style>
  .pano-root,
  .fake-pano-wrap,
  .pano-focus-layer,
  .google-pano-host {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }

  .fake-pano-canvas {
    width: 100%;
    height: 100%;
    display: block;
    cursor: grab;
    touch-action: none;
  }

  .fake-pano-canvas:active {
    cursor: grabbing;
  }

  .fake-move-controls {
    position: absolute;
    left: 50%;
    bottom: 1rem;
    transform: translateX(-50%);
    display: flex;
    gap: var(--sp-2);
  }

  .pano-error {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    padding: var(--sp-4);
    border-color: var(--signal);
  }
</style>
