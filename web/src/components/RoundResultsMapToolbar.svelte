<script lang="ts">
  import type { Snippet } from 'svelte';
  import ResultsHeader from './ResultsHeader.svelte';
  import RoundGrowthTag from './RoundGrowthTag.svelte';
  import CountryBonus from './CountryBonus.svelte';
  import PinFeedback from './PinFeedback.svelte';
  import { formatDistanceRu, formatPointsRu } from '../i18n/format';
  import CountryName from './CountryName.svelte';
  import type { ClientViewState } from '$shared/protocol';
  import { RU } from '../i18n/ru';
  import ReplayLocationLinks from './ReplayLocationLinks.svelte';

  let {
    roomActions,
    view,
    result,
    onEditProfile,
    onEndMatch,
    showLocation = true,
  }: {
    roomActions?: Snippet;
    view: ClientViewState;
    result: NonNullable<ClientViewState['results']>;
    onEditProfile: (event: MouseEvent) => void;
    onEndMatch: () => void;
    showLocation?: boolean;
  } = $props();
  const mine = $derived(result.entries.find((e) => e.id === view.viewerId));
</script>

<div class="round-header">
  <ResultsHeader {roomActions} {view} {onEditProfile} {onEndMatch} />
  {#if showLocation}
    <div class="summary">
      <div>
        <h1>
          {RU.round.roundTitle(view.roundNumber, view.totalRounds)}
          <RoundGrowthTag roundNumber={view.roundNumber} settings={view} />
        </h1>
        <div class="location">
          <span class="sr-only">{RU.results.correctCountry}</span>
          <CountryName name={result.countryNameRu} />
        </div>
      </div>
      {#if mine}
        <div class="personal">
          <div class="score">
            Ваш результат
            <strong>{formatPointsRu(mine.roundScore)}</strong>
            {#if mine.distanceKm !== null}
              <span>{formatDistanceRu(mine.distanceKm)} до цели</span>
            {:else}
              <span>{RU.results.noHumanAnswer}</span>
            {/if}
          </div>
          <CountryBonus points={mine.countryBonusPoints} />
          {#if result.myPinFeedback && result.myPinFeedback.bestEarlierGain > 0}
            <PinFeedback gain={result.myPinFeedback.bestEarlierGain} />
          {/if}
        </div>
      {/if}
    </div>
    <ReplayLocationLinks lat={result.targetLat} lng={result.targetLng} />
  {/if}
</div>

<style>
  .round-header {
    position: relative;
    z-index: 20;
    grid-column: 1/-1;
    grid-row: 1;
    min-width: 0;
  }
  .summary,
  .score {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    flex-wrap: wrap;
    justify-content: space-between;
  }
  .summary {
    justify-content: flex-start;
    column-gap: clamp(24px, 5vw, 84px);
    min-height: 72px;
    padding-top: var(--sp-4);
  }
  h1 {
    margin: 0 0 var(--sp-1);
    font: 700 var(--text-xs)/1.4 var(--font-ui);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--paint);
  }
  .location {
    font: 650 clamp(21px, 2.4vw, 32px)/1.3 var(--font-display);
    overflow-wrap: anywhere;
    letter-spacing: -0.035em;
  }
  .personal {
    display: grid;
    gap: var(--sp-1);
    justify-items: start;
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  .personal :global(p) {
    margin: 0;
  }
  .score {
    justify-content: start;
    column-gap: var(--sp-3);
  }
  .score strong {
    font: 650 clamp(17px, 1.8vw, 24px)/1.3 var(--font-display);
    color: var(--paint);
  }
  .score span {
    color: var(--paper);
  }
  @media (max-width: 899px) {
    .personal {
      justify-items: start;
    }
    .summary {
      padding-top: var(--sp-2);
    }
  }
</style>
