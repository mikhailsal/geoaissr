<script lang="ts">
  import { resultText } from '../i18n/results';
  import { countryLabel } from '../i18n/geography';

  import { ghostName } from '../lib/ghost';
  import { getParticipantColor } from '$shared/colors';
  import type { RoundResultEntryView } from '$shared/protocol';
  import type { FakeMapArc, FakeMapMarker, FakeMapTrail } from '../lib/fake-canvas';
  import { prefersReducedMotion } from '../lib/keys';
  import {
    buildStreetViewUrl,
    mountReusableResultsMap,
    type GoogleResultsMapController,
    type PinOverlaySpec,
  } from '../lib/maps-loader';
  import FakeMap from './FakeMap.svelte';
  import GhostPins from './GhostPins.svelte';
  import PreviousPins from './PreviousPins.svelte';
  import { previousAnswer } from '../lib/previous-answer';
  import type { PreviousPin, Project } from '../lib/previous-pins';
  import { UI } from '../i18n/messages';

  type MapEntry = Pick<
    RoundResultEntryView,
    'id' | 'name' | 'color' | 'isAi' | 'isGhost' | 'lat' | 'lng' | 'previous'
  >;

  interface Props {
    offline: boolean;
    browserMapsKey?: string | null;
    roundNumber: number;
    targetLat: number;
    targetLng: number;
    countryName: string;
    entries: readonly MapEntry[];
    selectedEntryId: string | null;
    revealNowCount: number;
    trails?: readonly FakeMapTrail[];
    showPrevious: boolean;
    onSelectEntry: (id: string) => void;
    onMapLoaded?: () => void;
    onClientError?: (source: 'maps_js' | 'map', code: string, message: string) => void;
  }

  let {
    offline,
    browserMapsKey,
    roundNumber,
    targetLat,
    targetLng,
    countryName,
    entries,
    selectedEntryId,
    revealNowCount,
    trails = [],
    showPrevious,
    onSelectEntry,
    onMapLoaded,
    onClientError,
  }: Props = $props();

  let googleHost = $state<HTMLDivElement | null>(null);
  let controller = $state<GoogleResultsMapController | null>(null);
  let mapErr = $state<string | null>(null);
  let hadMapError = false;
  // WebSocket snapshots replace the view object even when the map inputs stay the same.
  const googleKey = $derived(offline ? null : (browserMapsKey ?? ''));

  const withCoordsWorstFirst = $derived(
    [...entries]
      .filter((e): e is MapEntry & { lat: number; lng: number } => e.lat !== null && e.lng !== null)
      .reverse(),
  );

  const visibleCount = $derived(
    prefersReducedMotion()
      ? withCoordsWorstFirst.length
      : Math.min(revealNowCount, withCoordsWorstFirst.length),
  );
  const visibleEntries = $derived(withCoordsWorstFirst.slice(0, visibleCount));
  const fitKey = $derived(`res-${roundNumber}-${targetLat}-${targetLng}-${trails.length > 0}`);

  const previousPins = $derived.by<PreviousPin[]>(() =>
    entries.flatMap((entry) => {
      const previous = entry.previous;
      if (!previous?.pin) return [];
      const color = getParticipantColor(entry.color);
      const details = previousAnswer(previous, null);
      return [
        {
          ...previous.pin,
          id: entry.id,
          name: entry.name,
          fill: color.hex,
          ink: color.inkHex,
          result: `${details.date} · ${details.then}`,
          context: details.context,
          current: visibleEntries.find(({ id }) => id === entry.id),
        },
      ];
    }),
  );

  const hasGhosts = $derived(visibleEntries.some((entry) => entry.isGhost));
  const watchPins = $derived(!offline && (hasGhosts || (showPrevious && previousPins.length > 0)));
  let project = $state.raw<Project>();
  $effect(() => {
    if (!controller || !watchPins) return;
    const stop = controller.watchProjection((next) => {
      project = next;
    });
    return () => {
      stop();
      project = undefined;
    };
  });

  const fakeMarkers = $derived.by<FakeMapMarker[]>(() => {
    const out: FakeMapMarker[] = visibleEntries.map((entry) => {
      const c = getParticipantColor(entry.color);
      return {
        id: entry.id,
        label: ghostName(entry),
        isGhost: entry.isGhost,
        lat: entry.lat,
        lng: entry.lng,
        fillHex: c.hex,
        inkHex: c.inkHex,
        selected: selectedEntryId === entry.id,
      };
    });
    out.push({
      id: '__target__',
      label: countryLabel(countryName),
      lat: targetLat,
      lng: targetLng,
      fillHex: '',
      inkHex: '',
      isTarget: true,
    });
    return out;
  });

  const fakeArcs = $derived.by<FakeMapArc[]>(() =>
    visibleEntries.map((entry) => {
      const c = getParticipantColor(entry.color);
      return {
        id: entry.id,
        fromLat: entry.lat,
        fromLng: entry.lng,
        toLat: targetLat,
        toLng: targetLng,
        colorHex: c.hex,
        highlighted: selectedEntryId === entry.id,
      };
    }),
  );

  $effect(() => {
    if (googleKey === null || !googleHost) return;
    if (!googleKey) {
      mapErr = UI.round.mapsBlocked;
      return;
    }
    let cancelled = false;
    void mountReusableResultsMap(googleKey, googleHost)
      .then((ctrl) => {
        if (cancelled) return;
        controller = ctrl;
        mapErr = null;
        if (hadMapError) {
          hadMapError = false;
          onClientError?.('map', 'OK', '');
        }
        onMapLoaded?.();
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : UI.round.mapLoadError;
        mapErr = UI.round.mapLoadError;
        hadMapError = true;
        onClientError?.('maps_js', 'results_map_load', msg);
      });
    return () => {
      cancelled = true;
    };
  });

  let drawn: { on: GoogleResultsMapController; fitKey: string; overlayKey: string } | null = null;

  $effect(() => {
    if (offline || !controller) return;
    const sameMap = drawn?.on === controller && drawn.fitKey === fitKey;
    const overlayKey = JSON.stringify([
      countryName,
      selectedEntryId,
      visibleEntries.map((e) => [e.id, e.lat, e.lng, e.color, e.name, e.isGhost]),
    ]);
    if (sameMap && drawn?.overlayKey === overlayKey) return;
    drawn = { on: controller, fitKey, overlayKey };
    const pins: PinOverlaySpec[] = visibleEntries.map((entry) => {
      const color = getParticipantColor(entry.color);
      return {
        id: entry.id,
        lat: entry.lat,
        lng: entry.lng,
        fillHex: color.hex,
        inkHex: color.inkHex,
        label: ghostName(entry),
        isGhost: entry.isGhost,
        isAi: entry.isAi,
        selected: selectedEntryId === entry.id,
        onClick: () => {
          onSelectEntry(entry.id);
        },
      };
    });
    controller.render(
      { lat: targetLat, lng: targetLng, label: countryLabel(countryName) },
      pins,
      selectedEntryId,
      sameMap ? undefined : [...withCoordsWorstFirst, ...previousPins],
    );
  });
</script>

<div class="results-map-box" data-testid="results-map">
  {#if offline}
    <FakeMap
      interactive={true}
      markers={fakeMarkers}
      {previousPins}
      {showPrevious}
      selectedId={selectedEntryId}
      arcs={fakeArcs}
      {trails}
      {fitKey}
      testId="offline-results-map"
      ariaLabel={resultText.roundMap}
      onMarkerClick={(id: string) => {
        if (id === '__target__') {
          window.open(buildStreetViewUrl(targetLat, targetLng), '_blank', 'noopener,noreferrer');
          return;
        }
        onSelectEntry(id);
      }}
      onMapReady={onMapLoaded}
    />
  {:else}
    <div class="google-host" bind:this={googleHost} data-map-surface></div>
    {#if hasGhosts && project}
      <GhostPins markers={fakeMarkers} {project} onSelect={onSelectEntry} />
    {/if}
    {#if showPrevious && project && previousPins.length}
      {#key fitKey}
        <PreviousPins
          pins={previousPins}
          markers={fakeMarkers}
          selectedId={selectedEntryId}
          {project}
        />
      {/key}
    {/if}
    {#if mapErr}
      <div class="map-err" role="alert">{mapErr}</div>
    {/if}
  {/if}
</div>

<style>
  .results-map-box,
  .google-host {
    width: 100%;
    height: 100%;
    position: relative;
    overflow: hidden;
  }

  .map-err {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: var(--asphalt-900);
    color: var(--signal);
  }
</style>
