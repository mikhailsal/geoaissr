<script lang="ts">
  import { resultText } from '../i18n/results';

  import PreviousToggle from './PreviousToggle.svelte';
  import type { DisplayRound } from '../lib/country-bonus';
  import { goalLabel, roundTitle } from '../lib/match-goal';
  import RoundGrowthTag from './RoundGrowthTag.svelte';
  import CountryBonus from './CountryBonus.svelte';
  import PinFeedback from './PinFeedback.svelte';
  import { formatDistance, formatPoints } from '../i18n/format';
  import CountryName from './CountryName.svelte';
  import type { ClientViewState } from '$shared/protocol';
  import { UI } from '../i18n/messages';
  import ReplayLocationLinks from './ReplayLocationLinks.svelte';

  let {
    view,
    result,
    showPrevious = $bindable(),
  }: {
    view: ClientViewState;
    showPrevious: boolean;
    result: DisplayRound<NonNullable<ClientViewState['results']>>;
  } = $props();
  const mine = $derived(result.entries.find((e) => e.id === view.viewerId));
</script>

<div class="round-header">
  <div class="summary">
    <div>
      <h1>
        {roundTitle(view)}
        {#if goalLabel(view)}
          · {goalLabel(view)}{/if}
        <RoundGrowthTag roundNumber={view.roundNumber} settings={view} />
      </h1>
      <div class="location">
        <span class="sr-only">{UI.results.correctCountry}</span>
        <CountryName name={result.countryName} />
        {#if result.entries.some((entry) => entry.previous)}
          <PreviousToggle bind:checked={showPrevious} />
        {/if}
      </div>
    </div>
    {#if mine}
      <div class="personal">
        <div class="score">
          {resultText.yourScore}
          <strong>{formatPoints(mine.roundScore)}</strong>
          {#if mine.distanceKm !== null}
            <span>{formatDistance(mine.distanceKm)} {resultText.fromTarget}</span>
          {:else}
            <span>{UI.results.noHumanAnswer}</span>
          {/if}
        </div>
        <CountryBonus entry={mine} />
        {#if result.myPinFeedback && result.myPinFeedback.bestEarlierGain > 0}
          <PinFeedback gain={result.myPinFeedback.bestEarlierGain} />
        {/if}
      </div>
    {/if}
  </div>
  <ReplayLocationLinks lat={result.targetLat} lng={result.targetLng} />
</div>

<style>
  .round-header {
    position: relative;
    z-index: 2;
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
    justify-content: space-between;
    column-gap: clamp(24px, 5vw, 84px);
    min-height: 72px;
    padding-top: var(--sp-6);
    padding-bottom: var(--sp-2);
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
    justify-items: end;
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  .personal :global(p) {
    margin: 0;
  }
  .score {
    justify-content: flex-end;
    column-gap: var(--sp-4);
  }
  .score strong {
    font: 650 clamp(17px, 1.8vw, 24px)/1.3 var(--font-display);
    color: var(--paint);
  }
  .score span {
    color: var(--paper);
  }
  @media (min-width: 1200px) and (min-height: 581px) {
    .round-header {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1.15fr);
      align-items: center;
      gap: var(--sp-3);
    }
    .summary {
      display: contents;
    }
    .personal {
      grid-column: 3;
      grid-row: 1;
    }
  }
  @media (max-width: 899px) {
    .score {
      justify-content: flex-start;
    }
    .personal {
      justify-items: start;
    }
    .summary {
      padding-top: var(--sp-2);
    }
  }
</style>
