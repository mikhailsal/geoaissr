<script lang="ts">
  import { getParticipantColor } from '$shared/colors';
  import type { FinalRoundEntryView } from '$shared/final-results';
  import { haversineDistanceKm } from '$shared/score';
  import { formatDistanceRu } from '../i18n/format';
  import ResultsMap from './ResultsMap.svelte';

  type Entry = Pick<
    FinalRoundEntryView,
    'id' | 'name' | 'color' | 'isAi' | 'lat' | 'lng' | 'guessTrail'
  >;

  let {
    roundNumber,
    targetLat,
    targetLng,
    countryNameRu,
    entries,
    selectedEntryId,
    onSelectEntry,
  }: {
    roundNumber: number;
    targetLat: number;
    targetLng: number;
    countryNameRu: string;
    entries: readonly Entry[];
    selectedEntryId: string | null;
    onSelectEntry: (id: string) => void;
  } = $props();

  let showTrails = $state(false);
  const availableTrails = $derived(
    entries.flatMap(({ id, name, isAi, color, guessTrail }) => {
      const first = guessTrail?.[0];
      const last = guessTrail?.at(-1);
      if (!guessTrail || guessTrail.length < 2 || !first || !last) return [];
      const target = { lat: targetLat, lng: targetLng };
      return [
        {
          id,
          name: isAi ? name : 'Вы',
          points: guessTrail,
          colorHex: getParticipantColor(color).hex,
          firstDistance: formatDistanceRu(haversineDistanceKm(first, target)),
          lastDistance: formatDistanceRu(haversineDistanceKm(last, target)),
        },
      ];
    }),
  );
</script>

{#if availableTrails.length > 0}
  <div class="trail-controls">
    <button
      type="button"
      class="btn"
      aria-pressed={showTrails}
      onclick={() => (showTrails = !showTrails)}
    >
      Показать ход догадок
    </button>
    {#if showTrails}
      <div class="legend">
        <p>Расстояние до ответа: от первой метки (кружок) до итоговой.</p>
        <ul aria-label="Ход догадок">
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
{/if}
<div class="map">
  <!-- Replays draw local country outlines without spending map quota. -->
  <ResultsMap
    offline
    {roundNumber}
    {targetLat}
    {targetLng}
    {countryNameRu}
    {entries}
    {selectedEntryId}
    {onSelectEntry}
    revealNowCount={entries.length}
    trails={showTrails ? availableTrails : []}
  />
</div>

<style>
  .map {
    border-block: 1px solid var(--line);
    height: clamp(285px, 45dvh, 480px);
  }
  .trail-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--sp-2) var(--sp-4);
    padding: var(--sp-2) var(--sp-4);
  }
  [aria-pressed='true'] {
    border-color: var(--paper-dim);
    background: var(--asphalt-700);
  }
  .legend {
    font-size: var(--text-xs);
  }
  p {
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
