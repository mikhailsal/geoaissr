<script lang="ts">
  import { Navigation } from '@lucide/svelte';
  import { onDestroy } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { renderFakePanoCanvas } from '../lib/fake-canvas';
  import { mountReusableStreetView } from '../lib/maps-loader';
  import { FAKE_OPENING, INTERACTIVE_OPENING } from '../lib/opening-view';
  import { matchesCamera, streetViewImagery } from '../lib/street-view-imagery';
  import type { ReadyFrame } from '../lib/visible-frame';
  import { RU } from '../i18n/ru';

  type StreetView = NonNullable<Awaited<ReturnType<typeof mountReusableStreetView>>>;

  interface Props {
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
  let fakeHeading = $state(FAKE_OPENING.heading);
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
    const { heading: north, pitch } = INTERACTIVE_OPENING;
    pano.setPov({ heading: north, pitch });
    pano.setZoom(0);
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
      pano.setPov({ heading: next, pitch: 0 });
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
      fakeHeading = FAKE_OPENING.heading;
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
    renderFakePanoCanvas(ctx, canvasW, canvasH, fakeSceneIndex, fakeHeading, fakeStep);
    if (!loadedRounds.has(`fake:${roundNumber}`)) {
      loadedRounds.add(`fake:${roundNumber}`);
      onPanoLoaded(roundNumber, true);
      onFrame?.({ element: fakeCanvas });
    }
  });

  function loadFailed(err: unknown): void {
    pendingBlinkRound = null;
    imagery?.stop();
    onFrame?.(null);
    const msg = err instanceof Error ? err.message : RU.round.panoError;
    panoErr = RU.round.panoError;
    hadPanoError = true;
    onClientError('maps_js', 'street_view_load', msg);
  }

  $effect(() => {
    const element = googleHost;
    if (fakeMode || !element || !panoId) return;
    if (!browserMapsKey) {
      panoErr = RU.round.mapsBlocked;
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
        const opening = () => pano.getPano() === id && matchesCamera(pano, INTERACTIVE_OPENING, 0);
        const notifyStatus = (): void => {
          if (cancelled) return;
          const status = pano.getStatus();
          pendingBlinkRound = null;
          if (status === 'OK') {
            panoErr = null;
            if (hadPanoError) {
              hadPanoError = false;
              onClientError('pano', 'OK', '');
            }
            if (!loadedRounds.has(loadKey)) {
              loadedRounds.add(loadKey);
              onPanoLoaded(requestedRound, true);
            }
            if (current()) {
              imagery?.sampleAfterStatus(current);
              onFrame?.({ element, current, imagery });
            }
            preload(pano, id, loadKey);
          } else {
            imagery?.stop();
            onFrame?.(null);
            stopPreload?.();
            panoErr = RU.round.panoError;
            hadPanoError = true;
            onClientError('pano', status, `StreetView status: ${status}`);
          }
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
          imagery = onFrame ? streetViewImagery(element, opening, !alreadyLoaded) : undefined;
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
    fakeHeading = (fakeHeading + delta + 360) % 360;
  }

  $effect(() => {
    if (fakeMode) heading = fakeHeading;
  });

  function handlePointerDown(event: PointerEvent): void {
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

<div class="pano-root" data-fake-pano={fakeMode ? 'true' : 'false'}>
  {#if fakeMode}
    <div class="fake-pano-wrap" bind:this={fakeWrap} inert={covered}>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div
        class="pano-focus-layer"
        tabindex="0"
        role="application"
        aria-label="Уличная панорама"
        onkeydown={(e) => {
          if (e.key === 'ArrowLeft') rotateBy(-15);
          if (e.key === 'ArrowRight') rotateBy(15);
        }}
      >
        <canvas
          bind:this={fakeCanvas}
          class="fake-pano-canvas"
          aria-hidden="true"
          onpointerdown={handlePointerDown}
          onpointermove={handlePointerMove}
          onpointerup={handlePointerUp}
          onpointercancel={handlePointerUp}
        ></canvas>
      </div>

      {#if moveEnabled}
        <div class="fake-move-controls">
          <button type="button" class="btn" onclick={() => (fakeStep += 1)}>
            <Navigation size={16} />
            <span>Шаг вперёд</span>
          </button>
          <button
            type="button"
            class="btn"
            onclick={() => {
              rotateBy(-45);
            }}
          >
            Повернуть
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
