<script lang="ts">
  import { stats } from '../i18n/statistics';
  import { countryLabel } from '../i18n/geography';

  import PreviousToggle from './PreviousToggle.svelte';
  import type { Snippet } from 'svelte';
  import CountryName from './CountryName.svelte';
  import PinFeedback from './PinFeedback.svelte';
  import { getParticipantColor } from '$shared/colors';
  import type { FinalRoundEntryView } from '$shared/final-results';
  import { haversineDistanceKm, roundGrowthFactor } from '$shared/score';
  import type { RoundGrowthSettings } from '$shared/storage-schemas';
  import { formatDistance } from '../i18n/format';
  import { formatRoundCamera, UI } from '../i18n/messages';
  import type { RoundLabel } from '../lib/match-results';
  import ReplayLocationLinks from './ReplayLocationLinks.svelte';
  import ResultsMap from './ResultsMap.svelte';
  import RoundGrowthTag from './RoundGrowthTag.svelte';

  type Entry = Pick<
    FinalRoundEntryView,
    | 'id'
    | 'name'
    | 'color'
    | 'isAi'
    | 'isGhost'
    | 'lat'
    | 'lng'
    | 'guessTrail'
    | 'pinFeedback'
    | 'previous'
  >;
  type RoundLocation = RoundLabel & { targetLat: number; targetLng: number };

  let {
    children,
    titleId,
    title = stats.replay,
    subtitle,
    rounds,
    round,
    growth,
    entries,
    selectedEntryId,
    onSelectRound,
    onSelectEntry,
  }: {
    children?: Snippet;
    titleId: string;
    title?: string;
    subtitle?: string;
    rounds: readonly RoundLabel[];
    round: RoundLocation | undefined;
    growth?: RoundGrowthSettings;
    entries: readonly Entry[];
    selectedEntryId: string | null;
    onSelectRound: (roundNumber: number) => void;
    onSelectEntry: (id: string) => void;
  } = $props();

  const bestEarlierGain = $derived(
    entries.find((entry) => entry.pinFeedback)?.pinFeedback?.bestEarlierGain ?? 0,
  );
  const countries = $derived([...new Set(rounds.map((item) => item.countryName))]);
  const cameras = $derived([
    ...new Set(rounds.flatMap(({ camera }) => (camera ? [formatRoundCamera(camera)] : []))),
  ]);
  const selectedCamera = $derived(round?.camera && formatRoundCamera(round.camera));
  const maxGrowth = $derived(
    growth ? roundGrowthFactor(Math.max(1, ...rounds.map((item) => item.roundNumber)), growth) : 1,
  );
  let showPrevious = $state(true);
  let showTrails = $state(false);
  const availableTrails = $derived.by(() => {
    if (!round) return [];
    const target = { lat: round.targetLat, lng: round.targetLng };
    return entries.flatMap(({ id, name, isAi, color, guessTrail }) => {
      const first = guessTrail?.[0];
      const last = guessTrail?.at(-1);
      if (!guessTrail || guessTrail.length < 2 || !first || !last) return [];
      return [
        {
          id,
          name: isAi ? name : stats.you,
          points: guessTrail,
          colorHex: getParticipantColor(color).hex,
          firstDistance: formatDistance(haversineDistanceKm(first, target)),
          lastDistance: formatDistance(haversineDistanceKm(last, target)),
        },
      ];
    });
  });
  const hasTrails = $derived(availableTrails.length > 0);
  const trailsVisible = $derived(hasTrails && showTrails);
</script>

<div class:split={!!children}>
  <header class="replay-header">
    <div class="heading-row">
      <div class="heading">
        <h2 id={titleId}>{title}</h2>
        {#if subtitle}<p>{subtitle}</p>{/if}
      </div>
      {#if round}
        <div class="controls">
          <div class="rounds" role="group" aria-label={stats.round}>
            {#each rounds as item (item.roundNumber)}
              <button
                type="button"
                class="btn"
                aria-label={`${stats.round} ${item.roundNumber} · ${countryLabel(item.countryName)}`}
                aria-pressed={round.roundNumber === item.roundNumber}
                onclick={() => {
                  onSelectRound(item.roundNumber);
                }}>{item.roundNumber}</button
              >
            {/each}
          </div>
          {#if entries.some((entry) => entry.previous)}
            <PreviousToggle bind:checked={showPrevious} />
          {/if}
          <button
            type="button"
            class="btn trail-toggle"
            disabled={!hasTrails}
            aria-label={stats.showTrails}
            aria-pressed={trailsVisible}
            title={hasTrails ? undefined : stats.noTrailData}
            onclick={() => (showTrails = !showTrails)}
          >
            <span class:hidden={!hasTrails}>{stats.showTrails}</span>
            <span class:hidden={hasTrails}>{stats.noTrails}</span>
          </button>
        </div>
      {/if}
    </div>
    {#if round}
      <div class="location">
        <div class="answer-location">
          <div class="countries">
            {#each countries as name (name)}
              <strong class:hidden={name !== round.countryName}><CountryName {name} /></strong>
            {/each}
          </div>
          {#if cameras.length}
            <div class="cameras">
              {#each cameras as camera (camera)}
                <span class:hidden={camera !== selectedCamera}>{camera}</span>
              {/each}
            </div>
          {/if}
          {#if maxGrowth > 1}
            <div class="bonus">
              <span class="hidden">{UI.round.growthTag(maxGrowth)}</span>
              <RoundGrowthTag roundNumber={round.roundNumber} settings={growth} />
            </div>
          {/if}
        </div>
        <ReplayLocationLinks lat={round.targetLat} lng={round.targetLng} />
      </div>
    {/if}
  </header>
  {#if round}
    <div class="map">
      <!-- Replays draw local country outlines without spending map quota. -->
      <ResultsMap
        offline
        roundNumber={round.roundNumber}
        targetLat={round.targetLat}
        targetLng={round.targetLng}
        countryName={round.countryName}
        {entries}
        {showPrevious}
        {selectedEntryId}
        {onSelectEntry}
        revealNowCount={entries.length}
        trails={trailsVisible ? availableTrails : []}
      />
    </div>
    <div class="notes">
      {#if bestEarlierGain > 0}
        <div class="legend"><PinFeedback gain={bestEarlierGain} /></div>
      {/if}
      {#if trailsVisible}
        <div class="legend">
          <p>{stats.trailNote}</p>
          <ul aria-label={stats.trails}>
            {#each availableTrails as trail (trail.id)}
              <li>
                <span class="swatch" aria-hidden="true" style:background-color={trail.colorHex}
                ></span>
                {trail.name}: {trail.firstDistance} → {trail.lastDistance}
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
    {#if children}
      <div class="answers">
        <h3>{stats.scoreAfter}</h3>
        {@render children()}
      </div>
    {/if}
  {/if}
</div>

<style>
  .answers {
    min-width: 0;
    padding: var(--sp-3);
  }
  .answers h3 {
    margin: 0 var(--sp-2) var(--sp-1);
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  .split .legend :global(.muted) {
    margin: 0;
  }
  @container (min-width: 760px) {
    .split {
      display: grid;
      grid-template-columns: minmax(0, 1fr) clamp(340px, 36cqi, 510px);
    }
    .split .replay-header {
      grid-column: 1 / -1;
    }
    .split .map,
    .split .notes {
      grid-column: 1;
      min-width: 0;
    }
    .split .map {
      height: clamp(260px, 44dvh, 510px);
    }
    .answers {
      grid-column: 2;
      grid-row: 2 / 4;
      border-top: 1px solid var(--line);
      border-left: 1px solid var(--line);
      min-height: 0;
      contain: size;
      overflow-y: auto;
      scrollbar-width: thin;
    }
  }
  .replay-header {
    display: grid;
    gap: var(--sp-2);
    padding: var(--sp-2) var(--sp-4);
  }
  .heading-row,
  .location {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0 var(--sp-3);
    min-width: 0;
  }
  .heading-row {
    row-gap: var(--sp-2);
  }
  .heading {
    flex: 1 1 12rem;
    min-width: 0;
  }
  h2 {
    font: 650 var(--text-lg) / 1.3 var(--font-display);
    margin: 0;
  }
  .heading p {
    color: var(--paper-dim);
    font-size: var(--text-xs);
    margin: var(--sp-1) 0 0;
  }
  .controls,
  .rounds {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
    min-width: 0;
  }
  .rounds .btn {
    min-width: var(--control-h);
    padding-inline: var(--sp-2);
  }
  .trail-toggle {
    display: inline-grid;
    padding-inline: var(--sp-3);
    font-size: var(--text-xs);
  }
  /* Both labels size the same grid cell, even when the controls wrap. */
  .trail-toggle span {
    grid-area: 1 / 1;
  }
  .hidden {
    visibility: hidden;
  }
  .replay-header .btn[aria-pressed='true'] {
    background-color: var(--paper);
    border-color: var(--paper);
    color: var(--asphalt-900);
  }
  .location {
    column-gap: var(--sp-1);
    --location-link-gap: var(--sp-2);
  }
  /* Size the row for the whole match so changing countries cannot wrap the links. */
  .countries,
  .cameras,
  .bonus {
    display: grid;
    min-width: 0;
  }
  .countries strong,
  .cameras span,
  .bonus :global(span) {
    grid-area: 1 / 1;
  }
  .cameras {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  .bonus {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .answer-location {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--sp-2);
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .answer-location strong {
    font-size: var(--text-lg);
  }
  .map {
    border-block: 1px solid var(--line);
    height: clamp(285px, 45dvh, 480px);
  }
  .legend {
    padding: var(--sp-2) var(--sp-4);
    border-bottom: 1px solid var(--line);
    font-size: var(--text-xs);
    overflow-wrap: anywhere;
  }
  .legend p {
    margin: 0;
    color: var(--paper-dim);
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-1) var(--sp-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .swatch {
    display: inline-block;
    width: var(--sp-2);
    height: var(--sp-2);
    border-radius: 50%;
  }
</style>
