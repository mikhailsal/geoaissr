<script lang="ts">
  import { resultText } from '../i18n/results';

  import { liveRound } from '../lib/country-bonus';
  import { isDynamicGoal } from '$shared/match-goals';
  import GoalOutcome from '../components/GoalOutcome.svelte';
  import ResultsHeader from '../components/ResultsHeader.svelte';
  import RoundScoreBars from '../components/RoundScoreBars.svelte';
  import RoundEntries from '../components/RoundEntries.svelte';
  import JournalReader from '../components/JournalReader.svelte';
  import { roundJournalOrigin } from '../lib/round-journal';
  import BlockResults from '../components/BlockResults.svelte';
  import { untrack, type Snippet } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import type { ClientViewState, PlayerView, RoundResultEntryView } from '$shared/protocol';
  import ResultsTabs from '../components/ResultsTabs.svelte';
  import MatchStandings from '../components/MatchStandings.svelte';
  import ReadyFooter from '../components/ReadyFooter.svelte';
  import ResultsMap from '../components/ResultsMap.svelte';
  import RoundResultsMapToolbar from '../components/RoundResultsMapToolbar.svelte';
  import ResultsActions from '../components/ResultsActions.svelte';
  import { attachGlobalKeys, prefersReducedMotion } from '../lib/keys';
  import { UI } from '../i18n/messages';

  interface Props {
    onEditProfile: (event: MouseEvent) => void;
    roomActions?: Snippet;
    profileToken?: string;
    view: ClientViewState;
    connected: boolean;
    actionState: 'idle' | 'pending' | 'failed';
    browserMapsKey: string | null;
    onJournalToggle: () => void;
    loadBotCard: (roundNumber: number, botId: string) => Promise<RoundResultEntryView | null>;
    onNextRound: (roundNumber: number, force: boolean) => void;
    onReady: (roundNumber: number, matchId: string) => void;
    onEndMatch: () => void;
    onMapLoaded: () => void;
    onClientError: (source: 'maps_js' | 'map', code: string, message: string) => void;
  }

  let {
    onEditProfile,
    roomActions,
    profileToken,
    view,
    connected,
    actionState,
    browserMapsKey,
    onJournalToggle,
    loadBotCard,
    onNextRound,
    onReady,
    onEndMatch,
    onMapLoaded,
    onClientError,
  }: Props = $props();

  let selectedId = $state<string | null>(null);
  let activeTab = $state<'round' | 'standings'>('round');
  let revealCount = $state(0);
  let showPrevious = $state(true);
  let journal = $state.raw<ReturnType<typeof roundJournalOrigin> | null>(null);
  const res = $derived.by(() => {
    const result = view.results;
    if (!result) return result;
    const block = result.block;
    return {
      ...liveRound(result, view),
      block: block && { ...block, rounds: block.rounds.map((round) => liveRound(round, view)) },
    };
  });
  const roundKey = $derived(res ? `${view.matchId}:${view.roundNumber}` : '');
  // Keep hit playback state when the standings tab unmounts the round list.
  const played = $derived(roundKey ? new SvelteSet<string>() : undefined);
  const anyoneAnswered = $derived(res?.entries.some((e) => e.lat !== null) ?? false);
  const isFinalRound = $derived(
    isDynamicGoal(view)
      ? view.goalReached || Boolean(view.settingsNotice)
      : view.roundNumber >= view.totalRounds,
  );
  const quotaBlocked = $derived(
    isDynamicGoal(view) &&
      !isFinalRound &&
      (!view.quota.sufficient || view.quota.needsResetConfirm),
  );
  const matchStandings = $derived(res?.matchStandings ?? []);
  const readyIds = $derived(res?.readyIds ?? []);
  $effect(() => {
    if (!roundKey) return;
    const count = untrack(() => res?.entries.length ?? 0);
    journal = null;
    selectedId = null;
    showPrevious = true;
    activeTab = 'round';
    if (count === 0 || untrack(() => view.winCondition === 'damage') || prefersReducedMotion()) {
      revealCount = count;
      return;
    }
    revealCount = 1;
    const timer = window.setInterval(() => {
      if (revealCount >= count) {
        window.clearInterval(timer);
        return;
      }
      revealCount += 1;
    }, 250);
    return () => {
      window.clearInterval(timer);
    };
  });

  function inspect(entry: RoundResultEntryView, button?: HTMLButtonElement): void {
    journal = roundJournalOrigin(entry, button);
    onJournalToggle();
  }

  function closeJournal(): void {
    journal = null;
    onJournalToggle();
  }

  function selectTab(tab: typeof activeTab): void {
    activeTab = tab;
    if (tab === 'standings') journal = null;
  }
  $effect(() => {
    return attachGlobalKeys(() => ({
      onSpace: () => {
        if (res) revealCount = res.entries.length;
      },
    }));
  });
</script>

{#snippet readyFooter()}
  {#if quotaBlocked}
    <p class="quota-warning" role="alert">
      {view.quotaWarning ?? resultText.quota}
      {#if view.viewerIsHost}{resultText.retryHint}{/if}
    </p>
  {/if}
  <ReadyFooter
    {view}
    {readyIds}
    waitText={isFinalRound ? UI.results.waitHostFinal : UI.results.waitHostNext}
    goLabel={quotaBlocked
      ? resultText.retry
      : isFinalRound
        ? UI.results.finalBtn
        : UI.results.nextBtn}
    goPendingLabel={isFinalRound ? UI.results.finalPending : UI.results.nextPending}
    {connected}
    {actionState}
    goAnywayLabel={UI.results.notReadyGo}
    question={(players: PlayerView[]) => UI.results.notReadyBody(players.map(({ name }) => name))}
    onGo={(force: boolean) => {
      onNextRound(view.roundNumber, force);
    }}
    onReady={() => {
      onReady(view.roundNumber, view.matchId);
    }}
  />
{/snippet}

{#if res}<section
    class="results-page"
    class:block={!!res.block}
    aria-label={res.block ? resultText.blockResults : resultText.resultsMap}
  >
    <ResultsHeader {profileToken} {roomActions} {view} {onEditProfile} {onEndMatch} />
    {#if res.block}
      {#key roundKey}
        <BlockResults block={res.block} {view} {readyIds} footer={readyFooter} {loadBotCard} />
      {/key}
    {:else}
      <div class="results-layout">
        <div class="map-pane">
          <RoundResultsMapToolbar {view} result={res} bind:showPrevious />

          <div class="map-frame">
            <ResultsMap
              offline={view.fakeMode}
              {browserMapsKey}
              roundNumber={view.roundNumber}
              targetLat={res.targetLat}
              targetLng={res.targetLng}
              countryName={res.countryName}
              entries={res.entries}
              {showPrevious}
              selectedEntryId={selectedId}
              revealNowCount={revealCount}
              onSelectEntry={(id: string) => {
                const entry = res.entries.find((e) => e.id === id);
                if (!entry) return;
                selectedId = id;
                if (entry.isAi) inspect(entry);
                else activeTab = 'round';
              }}
              {onMapLoaded}
              {onClientError}
            />
          </div>
        </div>

        <section class="panel table-pane" aria-label={resultText.roundResults}>
          <header class="summary-head">
            <div class="title">
              <h2 class="display-title">{resultText.results}</h2>
              {#if activeTab === 'round'}<GoalOutcome {view} />{/if}
            </div>
            {#if matchStandings.length}
              <ResultsTabs {activeTab} {selectTab} />
            {/if}
          </header>
          {#if activeTab === 'round'}
            <div
              id="round-results-panel"
              role={matchStandings.length ? 'tabpanel' : 'region'}
              aria-labelledby={matchStandings.length ? 'round-results-tab' : undefined}
              aria-label={matchStandings.length ? undefined : resultText.roundResults}
              class="tab-panel"
            >
              {#if !anyoneAnswered}
                <p class="muted" role="status">{UI.results.noAnswersAtAll}</p>
              {/if}

              <section class="round-scores" aria-label={resultText.roundScore}>
                <RoundEntries
                  {played}
                  entries={res.entries}
                  {view}
                  {readyIds}
                  roundNumber={view.roundNumber}
                  bind:selectedId
                  activeId={journal?.initialId}
                  onInspect={inspect}
                />
                <RoundScoreBars {view} {revealCount} cumulative={false} />
              </section>
            </div>
          {:else}
            <GoalOutcome {view} />
            <div
              id="match-standings-panel"
              role="tabpanel"
              aria-labelledby="match-standings-tab"
              class="tab-panel"
            >
              <MatchStandings standings={matchStandings} {view} {readyIds} />
            </div>
            <RoundScoreBars {view} {revealCount} cumulative />
          {/if}
        </section>
        <ResultsActions>
          {#if res.awaitingPlayers}
            <p class="muted" role="status">{resultText.waiting}</p>
          {:else if res.autoAdvance}
            <p class="muted" role="status">
              {isFinalRound ? resultText.finalSoon : resultText.nextSoon}
            </p>
          {:else}
            {@render readyFooter()}
          {/if}
        </ResultsActions>
      </div>
      {#if journal}
        <JournalReader
          {...journal}
          roundNumber={view.roundNumber}
          country={res.countryName}
          bots={res.entries
            .filter((entry) => entry.isAi)
            .map((entry) => ({ kind: 'ready' as const, entry }))}
          onClose={closeJournal}
        />
      {/if}
    {/if}
  </section>{/if}

<style>
  .results-page:not(.block) {
    display: flex;
    flex-direction: column;
  }
  .results-layout {
    display: grid;
    width: var(--page-width);
    margin: 0 auto;
    grid-template-columns: minmax(0, 1.4fr) minmax(422px, 1fr);
    grid-template-rows: auto minmax(240px, 1fr) auto;
    gap: var(--sp-4) var(--sp-6);
  }
  .map-pane {
    display: grid;
    grid-template-columns: subgrid;
    grid-template-rows: subgrid;
    grid-column: 1/-1;
    grid-row: 1/3;
    min-width: 0;
    min-height: 0;
  }
  .map-frame {
    grid-row: 2;
    grid-column: 1;
    overflow: hidden;
    min-height: 0;
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
  }
  .table-pane {
    grid-row: 2;
    grid-column: 2;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    gap: var(--sp-3);
    padding: var(--sp-4);
    position: relative;
  }
  @media (min-width: 900px) and (min-height: 581px) {
    .results-page:not(.block) {
      height: 100dvh;
    }
    .results-layout {
      flex: 1;
      min-height: 0;
      width: min(1640px, 100% - var(--sp-8));
      grid-template-columns: minmax(0, 1fr) minmax(422px, min(48vw, 700px));
      gap: var(--sp-2) var(--sp-4);
    }
    .table-pane {
      overflow: auto;
      gap: var(--sp-2);
      padding: var(--sp-2) var(--sp-3);
    }
  }
  .title {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: var(--sp-1) var(--sp-2);
  }
  .summary-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--sp-2);
    flex-wrap: wrap;
  }
  @media (min-width: 1200px) and (min-height: 581px) {
    .summary-head,
    .title {
      flex-wrap: nowrap;
    }
    .summary-head :global(.results-tabs) {
      flex: none;
    }
  }
  h2 {
    font-size: var(--text-lg);
  }
  .round-scores {
    gap: var(--sp-2);
  }
  .round-scores,
  .tab-panel {
    min-height: 0;
    display: flex;
    flex-direction: column;
    flex: 1;
  }
  @media (min-width: 900px) and (min-height: 581px) {
    #match-standings-panel {
      min-height: 140px;
    }
    /* Grow with the roster minimum plus the actual (possibly wrapped) summary. */
    #round-results-panel,
    .round-scores {
      min-height: auto;
    }
  }

  .quota-warning {
    margin: 0 0 var(--sp-1);
    color: var(--paint);
    font-size: var(--text-base);
  }
  .muted {
    margin: 0;
    color: var(--paper-dim);
  }
  @media (max-width: 899px), (max-height: 580px) {
    .results-layout {
      height: auto;
      grid-template-rows: auto auto auto;
      gap: var(--sp-3);
    }
  }
  @media (min-width: 900px) and (max-height: 580px) {
    .map-frame {
      height: max(160px, 55dvh);
      align-self: start;
    }
  }
  @media (max-width: 899px) {
    .results-layout {
      display: flex;
      flex-direction: column;
      width: calc(100% - 24px);
    }
    .map-pane {
      width: 100%;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto max(160px, 42dvh);
    }
    .table-pane {
      padding: var(--sp-2);
    }
  }
</style>
