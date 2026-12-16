<script lang="ts">
  import BlockResults from '../components/BlockResults.svelte';
  import PinFeedback from '../components/PinFeedback.svelte';
  import { untrack } from 'svelte';
  import type { ClientViewState, PlayerView, RoundResultEntryView } from '$shared/protocol';
  import Avatar from '../components/Avatar.svelte';
  import BotCard from '../components/BotCard.svelte';
  import CountryBonus from '../components/CountryBonus.svelte';
  import ResultsTabs from '../components/ResultsTabs.svelte';
  import MatchStandings from '../components/MatchStandings.svelte';
  import ReadyFooter from '../components/ReadyFooter.svelte';
  import ReadyMark from '../components/ReadyMark.svelte';
  import ResultsMap from '../components/ResultsMap.svelte';
  import RoundGrowthTag from '../components/RoundGrowthTag.svelte';
  import RoundResultsMapToolbar from '../components/RoundResultsMapToolbar.svelte';
  import VersionMeter from '../components/VersionMeter.svelte';
  import { formatDistanceRu, formatNumberRu } from '../i18n/format';
  import { attachGlobalKeys, prefersReducedMotion } from '../lib/keys';
  import { RU } from '../i18n/ru';

  interface Props {
    onEditProfile: (event: MouseEvent) => void;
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
  const myEntry = $derived(res?.entries.find((e) => e.id === view.viewerId));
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
      onEscape: () => {
        if (activeBotCard) closeAndRestoreFocus();
      },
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

{#if res?.block}
  <RoundResultsMapToolbar {view} result={res} {onEditProfile} {onEndMatch} showLocation={false} />
  <BlockResults block={res.block} growth={view} {readyIds} footer={readyFooter} {loadBotCard} />
{:else if res}
  <main class="results-layout">
    <section class="map-pane" aria-label="Карта результатов">
      <RoundResultsMapToolbar {view} result={res} {onEditProfile} {onEndMatch} />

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
    </section>

    <section class="panel table-pane" aria-label="Результаты раунда">
      <header class="summary-head">
        <div>
          <h1 class="display-title round-title">
            {RU.round.roundTitle(view.roundNumber, view.totalRounds)}
          </h1>
          <RoundGrowthTag roundNumber={view.roundNumber} settings={view} />
          {#if myEntry}
            <p class="personal-line">
              Ваш результат: {formatNumberRu(myEntry.roundScore)} очков
              {#if myEntry.distanceKm !== null}
                · {formatDistanceRu(myEntry.distanceKm)}
              {/if}
            </p>
          {/if}
          {#if res.myPinFeedback && res.myPinFeedback.bestEarlierGain > 0}
            <PinFeedback gain={res.myPinFeedback.bestEarlierGain} />
          {/if}
          <VersionMeter />
        </div>

        {#if res.humanVsAi.visible}
          <div class="hva-box" aria-label="Счёт люди против ИИ">
            <span class="hva-label">Люди · ИИ (среднее)</span>
            <strong class="hva-score">
              {formatNumberRu(res.humanVsAi.humansRound)} : {formatNumberRu(res.humanVsAi.aiRound)}
            </strong>
          </div>
        {/if}
      </header>

      {#if matchStandings.length}
        <ResultsTabs {activeTab} {selectTab} />
      {/if}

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

          <div class="table-scroll">
            <table class="results-table">
              <thead>
                <tr>
                  <th aria-label="Место в раунде">#</th>
                  <th>Участник</th>
                  <th>Дистанция</th>
                  <th class="num-col">За раунд</th>
                  <th class="act-col"></th>
                </tr>
              </thead>
              <tbody>
                {#each res.entries as entry (entry.id)}
                  {@const cardOpen = activeBotCard?.entry.id === entry.id}
                  {#snippet whyButton()}
                    <button
                      type="button"
                      class="btn why-btn"
                      aria-expanded={cardOpen}
                      onclick={(e) => {
                        e.stopPropagation();
                        selectedId = entry.id;
                        if (cardOpen) {
                          closeAndRestoreFocus();
                        } else {
                          lastTriggerBtn = e.currentTarget;
                          onSelectBotCard(view.roundNumber, entry);
                        }
                      }}
                    >
                      {cardOpen ? RU.results.hideWhyBtn : RU.results.whyBtn}
                    </button>
                  {/snippet}
                  <tr
                    class:selected-row={selectedId === entry.id}
                    class:ready-row={readyIds.includes(entry.id)}
                    onclick={() => (selectedId = entry.id)}
                  >
                    <td class="rank-cell">{entry.rank}</td>
                    <td>
                      <div class="player-cell">
                        <Avatar
                          wins6h={entry.wins6h}
                          name={entry.name}
                          colorId={entry.color}
                          isAi={entry.isAi}
                          size="sm"
                        />
                        <span class="p-name">
                          {entry.name}
                          <CountryBonus points={entry.countryBonusPoints} />
                        </span>
                        {#if readyIds.includes(entry.id)}<ReadyMark />{/if}
                      </div>
                      {#if entry.isAi}<div class="why-inline">{@render whyButton()}</div>{/if}
                    </td>
                    <td>
                      {#if entry.distanceKm !== null}
                        {formatDistanceRu(entry.distanceKm)}
                      {:else}
                        <span class="muted"
                          >{entry.isAi ? RU.results.noBotGuess : RU.results.noHumanAnswer}</span
                        >
                        {#if entry.isAi && entry.terminationReason && entry.terminationReason !== 'normal'}
                          <span class="muted">· {entry.terminationReason}</span>
                        {/if}
                      {/if}
                    </td>
                    <td class="num-col">{formatNumberRu(entry.roundScore)}</td>
                    <td class="act-col">
                      {#if entry.isAi}{@render whyButton()}{/if}
                    </td>
                  </tr>

                  {#if cardOpen && activeBotCard}
                    <tr class="bot-card-row">
                      <td colspan={5}>
                        <BotCard
                          {entry}
                          roundNumber={view.roundNumber}
                          onClose={closeAndRestoreFocus}
                        />
                      </td>
                    </tr>
                  {/if}
                {/each}
              </tbody>
            </table>
          </div>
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

      {#if res.awaitingPlayers}
        <p class="muted" role="status">Ждём возвращения игроков</p>
      {:else if res.autoAdvance}
        <p class="muted" role="status">
          {isFinalRound ? 'Скоро — итоги партии' : 'Скоро начнётся следующий раунд'}
        </p>
      {:else}
        {@render readyFooter()}
      {/if}
    </section>
  </main>
{/if}

<style>
  .results-layout {
    display: grid;
    grid-template-columns: 1.15fr 0.85fr;
    height: 100dvh;
    overflow: hidden;
  }

  .map-pane {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    min-width: 0;
    min-height: 0;
  }

  .table-pane {
    min-width: 0;
    border-radius: 0;
    border-top: 0;
    border-bottom: 0;
    border-right: 0;
    padding: var(--sp-4);
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    min-height: 0;
  }

  .summary-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--sp-3);
    flex-wrap: wrap;
  }

  .round-title {
    font-size: 1.25rem;
    color: var(--paint);
  }

  .p-name {
    overflow-wrap: anywhere;
  }

  .hva-box {
    padding: 0.45rem 0.75rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background-color: var(--asphalt-900);
    display: flex;
    flex-direction: column;
    align-items: flex-end;
  }

  .hva-label {
    font-size: 0.75rem;
    color: var(--paper-dim);
  }

  .hva-score {
    font-family: var(--font-display);
  }

  .personal-line,
  .muted {
    margin: 0.25rem 0 0;
    color: var(--paper-dim);
    font-size: 0.9rem;
  }

  .table-scroll {
    container-type: inline-size;
    flex: 1;
    overflow: auto;
    min-height: 0;
  }

  .tab-panel {
    min-height: 0;
    display: flex;
    flex-direction: column;
    flex: 1;
  }

  .results-table {
    width: 100%;
    border-collapse: collapse;
  }

  .results-table th {
    text-align: left;
    font-size: 0.78rem;
    color: var(--paper-dim);
    padding: 0.45rem 0.5rem;
    border-bottom: 1px solid var(--line);
  }

  .results-table td {
    padding: 0.55rem 0.5rem;
    border-bottom: 1px solid var(--line);
    vertical-align: middle;
  }

  .selected-row {
    background-color: var(--asphalt-700);
  }

  .ready-row td:first-child {
    box-shadow: inset 3px 0 0 var(--ok);
  }

  .player-cell {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .num-col,
  .act-col {
    text-align: right;
  }

  .why-btn {
    min-height: 44px;
    padding: 0 0.65rem;
    font-size: 0.85rem;
  }

  .why-inline {
    display: none;
    margin-top: var(--sp-1);
  }

  @container (max-width: 420px) {
    .why-inline {
      display: block;
    }

    .results-table .act-col {
      display: none;
    }

    .results-table th,
    .results-table td {
      padding-inline: 0.3rem;
    }
  }

  .bot-card-row td {
    max-width: 0;
    padding: var(--sp-2) 0;
  }

  @media (max-height: 480px) {
    .map-pane {
      align-self: start;
      grid-template-rows: auto max(160px, 55dvh);
    }
  }

  @media (max-width: 899px), (max-height: 480px) {
    .results-layout {
      height: auto;
      min-height: 100dvh;
      overflow: visible;
    }
  }

  @media (max-width: 899px) {
    .results-layout {
      grid-template-columns: minmax(0, 1fr);
    }

    .map-pane {
      grid-template-rows: auto max(160px, 42dvh);
    }
  }
</style>
