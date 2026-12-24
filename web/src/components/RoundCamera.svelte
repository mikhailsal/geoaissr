<script lang="ts">
  import { getContext, untrack } from 'svelte';
  import type { ClientViewState } from '$shared/protocol';
  import {
    lockedMountKey,
    type LockedMount,
    requestedOpening,
    type Opening,
  } from '../lib/opening-view';
  import { requiresLockedViewer } from '../lib/camera-geometry';
  import { watchFrame, type ReadyFrame } from '../lib/visible-frame';
  import NmpzView from './NmpzView.svelte';
  import PanoView from './PanoView.svelte';

  let {
    view,
    browserMapsKey,
    covered,
    preloadAllowed,
    onPanoLoaded,
    onViewRendered,
    onClientError,
    heading = $bindable(),
  }: {
    view: ClientViewState;
    browserMapsKey: string | null;
    covered: boolean;
    preloadAllowed: boolean;
    onPanoLoaded: (roundNumber: number, countedLoad: boolean) => void;
    onViewRendered?: (opening: Opening) => void;
    onClientError: (source: 'maps_js' | 'pano' | 'map', code: string, message: string) => void;
    heading: number | null;
  } = $props();

  // Round keys this instance by request. A delayed provider callback cannot
  // borrow a new round's identity or the player's subsequently rotated POV.
  const opening = untrack(() => requestedOpening(view));
  const mounts = getContext<LockedMount | undefined>(lockedMountKey);
  const scene = $derived(view.active ?? view.loading);
  const locked = requiresLockedViewer(opening.fields) ? opening.fields : undefined;
  const reserve = locked
    ? (signal: AbortSignal) => mounts?.reserve(opening, signal) ?? Promise.resolve(false)
    : undefined;
  const fixedFake = $derived(!!scene?.nmpzFrame && !!locked && view.fakeMode);
  let ready = $state.raw<ReadyFrame | null>(null);
  let reported = $state(false);

  function onFrame(frame: ReadyFrame | null): void {
    ready = frame;
  }

  function onNmpzReady(
    countedLoad: boolean,
    element: HTMLElement,
    current?: () => boolean,
    imagery?: ReadyFrame['imagery'],
  ): void {
    onPanoLoaded(opening.fields.roundNumber, countedLoad);
    onFrame({ element, current, imagery });
  }

  $effect(() => {
    const report = onViewRendered;
    if (reported || !ready || covered || !report) return;
    return watchFrame(ready, () => {
      reported = true;
      report(opening);
    });
  });
</script>

{#if scene?.nmpzFrame && !fixedFake}
  <div
    style="position:absolute; inset:0"
    data-controls="nmpz"
    data-heading={opening.fields.heading}
    data-pitch={opening.fields.pitch}
    data-horizontal-fov={opening.fields.horizontalFov}
  >
    <NmpzView
      {locked}
      {reserve}
      panoId={scene.panoId}
      frame={scene.nmpzFrame}
      {browserMapsKey}
      {covered}
      {onClientError}
      onReady={onNmpzReady}
    />
  </div>
{:else if scene?.panoId && (!view.nmpz || fixedFake)}
  <PanoView
    opening={scene.opening ? opening.fields : undefined}
    locked={fixedFake}
    fakeMode={view.fakeMode}
    {browserMapsKey}
    panoId={scene.panoId}
    fakeSceneIndex={scene.fakeSceneIndex ?? view.roundNumber - 1}
    roundNumber={view.roundNumber}
    moveEnabled={view.moveEnabled}
    {covered}
    {preloadAllowed}
    blink={view.blinkSeconds !== undefined}
    {onPanoLoaded}
    {onFrame}
    bind:heading
    {onClientError}
  />
{/if}
