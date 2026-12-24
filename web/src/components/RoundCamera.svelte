<script lang="ts">
  import { untrack } from 'svelte';
  import type { ClientViewState } from '$shared/protocol';
  import { requestedOpening, type Opening } from '../lib/opening-view';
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
  const scene = $derived(view.active ?? view.loading);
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

{#if scene?.nmpzFrame}
  <NmpzView frame={scene.nmpzFrame} {browserMapsKey} {covered} onReady={onNmpzReady} />
{:else if scene?.panoId && !view.nmpz}
  <PanoView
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
