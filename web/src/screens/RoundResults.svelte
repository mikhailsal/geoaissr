<script lang="ts">
  import ResultsHeader from '../components/ResultsHeader.svelte';
  import RoundScoreBars from '../components/RoundScoreBars.svelte';
  import RoundEntries from '../components/RoundEntries.svelte';
  import BlockResults from '../components/BlockResults.svelte';
  import { untrack, type Snippet } from 'svelte';
  import type { ClientViewState, PlayerView, RoundResultEntryView } from '$shared/protocol';
  import ResultsTabs from '../components/ResultsTabs.svelte';
  import MatchStandings from '../components/MatchStandings.svelte';
  import ReadyFooter from '../components/ReadyFooter.svelte';
  import ResultsMap from '../components/ResultsMap.svelte';
  import TeamScores from '../components/TeamScores.svelte';
  import RoundResultsMapToolbar from '../components/RoundResultsMapToolbar.svelte';
  import ResultsActions from '../components/ResultsActions.svelte';
  import { attachGlobalKeys, prefersReducedMotion } from '../lib/keys';
  import { RU } from '../i18n/ru';

  interface Props {
    onEditProfile: (event: MouseEvent) => void;
    roomActions?: Snippet;
    profileToken?: string;
    view: ClientViewState;
    connected: boolean;
    actionState: 'idle' | 'pending' | 'failed';
    browserMapsKey: string | null;
    activeBotCard: { roundNumber: number; entry: RoundResultEntryView } | null;
    onSelectBotCard: (roundNumber: number, entry: RoundResultEntryView) => void;
    onCloseBotCard: () => void;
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
    activeBotCard,
    onSelectBotCard,
    onCloseBotCard,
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
  let lastTriggerBtn = $state<HTMLButtonElement | null>(null);
  const res = $derived(view.results);
  const roundKey = $derived(res ? `${view.matchId}:${view.roundNumber}` : '');
  const anyoneAnswered = $derived(res?.entries.some((e) => e.lat !== null) ?? false);
  const isFinalRound = $derived(view.roundNumber >= view.totalRounds);
  const matchStandings = $derived(res?.matchStandings ?? []);
  const readyIds = $derived(res?.readyIds ?? []);
  $effect(() => {
    if (!roundKey) return;
    const count = untrack(() => res?.entries.length ?? 0);
    selectedId = null;
    activeTab = 'round';
    if (count === 0 || prefersReducedMotion()) {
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

  function closeAndRestoreFocus(): void {
    onCloseBotCard();
    lastTriggerBtn?.focus();
    lastTriggerBtn = null;
  }

  function selectTab(tab: typeof activeTab): void {
    activeTab = tab;
    if (tab === 'standings') onCloseBotCard();
  }
  $effect(() => {
    return attachGlobalKeys(() => ({
      onSpace: () => {
        if (res) revealCount = res.entries.length;
      },
      onEscape: activeBotCard ? closeAndRestoreFocus : undefined,
    }));
  });
</script>

{#snippet readyFooter()}
  <ReadyFooter
    {view}
    {readyIds}
    waitText={isFinalRound ? RU.results.waitHostFinal : RU.results.waitHostNext}
    goLabel={isFinalRound ? RU.results.finalBtn : RU.results.nextBtn}
    goPendingLabel={isFinalRound ? RU.results.finalPending : RU.results.nextPending}
    {connected}
    {actionState}
    goAnywayLabel={RU.results.notReadyGo}
    question={(players: PlayerView[]) => RU.results.notReadyBody(players.map(({ name }) => name))}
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
    aria-label={res.block ? 'Результаты блока' : 'Карта результатов'}
  >
    <ResultsHeader {profileToken} {roomActions} {view} {onEditProfile} {onEndMatch} />
    {#if res.block}
      <BlockResults block={res.block} growth={view} {readyIds} footer={readyFooter} {loadBotCard} />
    {:else}
      <div
        class="results-layout"
        class:solo={res.entries.length === 1 && matchStandings.length <= 1 && !res.entries[0]?.isAi}
      >
        <div class="map-pane">
          <RoundResultsMapToolbar {view} result={res} />

          <div class="map-frame">
            <ResultsMap
              offline={view.fakeMode}
              {browserMapsKey}
              roundNumber={view.roundNumber}
              targetLat={res.targetLat}
              targetLng={res.targetLng}
              countryNameRu={res.countryNameRu}
              entries={res.entries}
              selectedEntryId={selectedId}
              revealNowCount={revealCount}
              onSelectEntry={(id: string) => {
                const entry = res.entries.find((e) => e.id === id);
                if (!entry) return;
                selectedId = id;
                activeTab = 'round';
                if (entry.isAi) onSelectBotCard(view.roundNumber, entry);
              }}
              {onMapLoaded}
              {onClientError}
            />
          </div>
        </div>

        <section class="panel table-pane" aria-label="Результаты раунда">
          <header class="summary-head">
            <h2 class="display-title">Результаты</h2>
            {#if matchStandings.length}
              <ResultsTabs {activeTab} {selectTab} />
            {/if}
          </header>
          {#if activeTab === 'round'}
            <div
              id="round-results-panel"
              role={matchStandings.length ? 'tabpanel' : 'region'}
              aria-labelledby={matchStandings.length ? 'round-results-tab' : undefined}
              aria-label={matchStandings.length ? undefined : 'Результаты раунда'}
              class="tab-panel"
            >
              {#if !anyoneAnswered}
                <p class="muted" role="status">{RU.results.noAnswersAtAll}</p>
              {/if}

              <RoundEntries
                entries={res.entries}
                {readyIds}
                roundNumber={view.roundNumber}
                bind:selectedId
                activeId={activeBotCard?.entry.id}
                onClose={closeAndRestoreFocus}
                onInspect={(button: HTMLButtonElement, entry: RoundResultEntryView) => {
                  lastTriggerBtn = button;
                  onSelectBotCard(view.roundNumber, entry);
                }}
              />
            </div>
          {:else}
            <div
              id="match-standings-panel"
              role="tabpanel"
              aria-labelledby="match-standings-tab"
              class="tab-panel"
            >
              <MatchStandings standings={matchStandings} {readyIds} />
            </div>
          {/if}

          {#if activeTab === 'round' && view.countryBonusEnabled && res.entries.some((entry) => entry.isAi)}
            <small class="muted">{RU.results.countryBonusRule}</small>
          {/if}
          {#if activeTab === 'round' || !res.humanVsAi.visible}
            <RoundScoreBars {view} {revealCount} />
          {:else}
            <TeamScores humans={res.humanVsAi.humansTotal} ai={res.humanVsAi.aiTotal} />
          {/if}
        </section>
        <ResultsActions>
          {#if res.awaitingPlayers}
            <p class="muted" role="status">Ждём возвращения игроков</p>
          {:else if res.autoAdvance}
            <p class="muted" role="status">
              {isFinalRound ? 'Скоро — итоги партии' : 'Скоро начнётся следующий раунд'}
            </p>
          {:else}
            {@render readyFooter()}
          {/if}
        </ResultsActions>
      </div>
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
      max-height: 886px;
    }
    .results-layout {
      flex: 1;
      min-height: 0;
    }
    .solo {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(140px, 1fr) auto auto;
    }
    .solo .table-pane {
      grid-row: 3;
      grid-column: 1;
      padding: var(--sp-2) var(--sp-4);
      flex-direction: row;
      align-items: center;
      gap: var(--sp-6);
    }
    .solo .table-pane :global(section[aria-label='Очки за раунд']) {
      width: min(275px, 25%);
    }
    .solo .summary-head {
      flex-direction: column;
      align-items: start;
    }
    .solo .tab-panel {
      min-width: 0;
    }
  }
  .summary-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--sp-2);
    flex-wrap: wrap;
  }
  h2 {
    font-size: var(--text-lg);
  }
  .tab-panel {
    min-height: 0;
    display: flex;
    flex-direction: column;
    flex: 1;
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
    .map-pane {
      grid-template-rows: auto max(160px, 55dvh);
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
