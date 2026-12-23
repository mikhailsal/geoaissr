<script lang="ts">
  import type { ParticipantColorId } from '$shared/colors';
  import HeaderProfile from '../accounts/HeaderProfile.svelte';
  import StatisticsWins from '../components/StatisticsWins.svelte';
  import StatisticsHistory from '../components/StatisticsHistory.svelte';
  import SegmentedControl from '../components/SegmentedControl.svelte';
  import { ArrowLeft } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import type {
    PinHighlight,
    StatisticsMatchDetail,
    StatisticsOverview as Overview,
  } from '$shared/statistics';
  import AppHeader from '../components/AppHeader.svelte';
  import StatisticsPlayers from '../components/StatisticsPlayers.svelte';
  import InlineState from '../components/InlineState.svelte';
  import StatisticsMatches from '../components/StatisticsMatches.svelte';
  import StatisticsOverview from '../components/StatisticsOverview.svelte';
  import StatisticsReplay from '../components/StatisticsReplay.svelte';
  import { fetchStatisticsMatch, fetchStatisticsOverview } from '../lib/statistics';

  let {
    profileToken,
    player: headerPlayer,
    editable = true,
    onEditProfile,
    onClose,
    backLabel = 'В лобби',
  }: {
    profileToken: string;
    player?: { name: string; color: ParticipantColorId };
    editable?: boolean;
    onEditProfile?: (event: MouseEvent) => void;
    onClose: () => void;
    backLabel?: string;
  } = $props();

  const titleId = $props.id();
  let dialog: HTMLDialogElement;
  let body: HTMLDivElement;
  type Tab = 'overview' | 'history' | 'wins';
  let previousTab: Tab = 'overview';
  $effect(() => {
    if (previousTab !== tab) body.scrollTop = 0;
    previousTab = tab;
  });
  let replayFocus: HTMLDivElement | undefined = $state();
  let playerId = $state('self');
  let tab = $state<Tab>('overview');
  let winsByModel = $state(false);
  let winsWithOthers = $state(false);
  let overview = $state<Overview | null>(null);
  const sections = $derived.by(() => {
    const options: { label: string; value: Tab }[] = [{ label: 'Обзор', value: 'overview' }];
    if (overview?.selectedPlayer.games) options.push({ label: 'Прошлые игры', value: 'history' });
    if (overview?.winTable) options.push({ label: 'Таблица побед', value: 'wins' });
    return options;
  });
  const me = $derived(overview?.players.find((p) => p.id === 'self'));
  let overviewError = $state(false);
  let loading = $state(true);
  let loadingMore = $state(false);
  const pageSize = 12;
  let chartLimit = $state(pageSize);
  let moreError = $state(false);
  let activeMatch = $state<string | null>(null);
  let matchDetail = $state<StatisticsMatchDetail | null>(null);
  let matchError = $state(false);
  let highlightRound = $state<number | undefined>();

  let overviewRequest: AbortController | undefined;
  let matchRequest: AbortController | undefined;

  onMount(() => {
    dialog.showModal();
    void loadOverview();
    return () => {
      overviewRequest?.abort();
      matchRequest?.abort();
    };
  });

  function selectRange(count: number) {
    chartLimit = count;
    moreError = false;
    if (overview && count > overview.matches.length) void loadOverview(count);
  }

  async function loadOverview(limit?: number): Promise<void> {
    overviewRequest?.abort();
    const request = new AbortController();
    overviewRequest = request;
    // Reload the entire window so a new match cannot shift a game onto two pages.
    const extending = limit !== undefined;
    loading = !extending;
    loadingMore = extending;
    overviewError = false;
    moreError = false;
    try {
      const next = await fetchStatisticsOverview(playerId, 0, profileToken, request.signal, limit);
      if (request.signal.aborted) return;
      overview = next;
    } catch {
      if (request.signal.aborted) return;
      if (extending) moreError = true;
      else overviewError = true;
    } finally {
      if (!request.signal.aborted) {
        loading = false;
        loadingMore = false;
      }
    }
  }

  function closeMatch(): void {
    matchRequest?.abort();
    matchRequest = undefined;
    activeMatch = null;
    highlightRound = undefined;
    matchDetail = null;
    matchError = false;
    body.scrollTop = 0;
  }

  function selectPlayer(next: string): void {
    if (next === playerId) return;
    playerId = next;
    chartLimit = pageSize;
    closeMatch();
    void loadOverview();
  }

  async function openMatch(id: string, round?: number): Promise<void> {
    highlightRound = round;
    matchRequest?.abort();
    const request = new AbortController();
    matchRequest = request;
    activeMatch = id;
    matchDetail = null;
    matchError = false;
    try {
      const detail = await fetchStatisticsMatch(id, profileToken, request.signal);
      if (request.signal.aborted) return;
      matchDetail = detail;
    } catch {
      if (request.signal.aborted) return;
      matchError = true;
    }
    await tick();
    focusReplay(request);
  }

  function focusReplay(request: AbortController): void {
    if (!request.signal.aborted && matchRequest === request && tab === 'history' && dialog.open) {
      replayFocus?.focus({ preventScroll: true });
      const target =
        highlightRound === undefined ? undefined : replayFocus?.querySelector('.replay');
      body.scrollTop = target
        ? body.scrollTop + target.getBoundingClientRect().top - body.getBoundingClientRect().top
        : 0;
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby={titleId} onclose={onClose}>
  <AppHeader>
    <button
      class="btn back"
      onclick={() => {
        dialog.close();
      }}><ArrowLeft size={17} aria-hidden="true" />{backLabel}</button
    >
    <HeaderProfile
      player={headerPlayer ?? (onEditProfile ? me : undefined)}
      {editable}
      onEditProfile={onEditProfile
        ? (e: MouseEvent) => {
            dialog.close();
            onEditProfile(e);
          }
        : undefined}
    />
  </AppHeader>

  <div class="section-bar">
    <h1 class="display-title" id={titleId}>Статистика</h1>
    {#if sections.length > 1}
      <SegmentedControl label="Раздел статистики" options={sections} bind:value={tab} />
    {/if}
    {#if tab === 'history' && activeMatch}
      <button class="btn list-back" onclick={closeMatch}
        ><ArrowLeft size={16} aria-hidden="true" />К списку игр</button
      >
    {/if}
  </div>
  <div class="layout" class:list={tab === 'history' && !activeMatch}>
    {#if tab !== 'wins' && overview?.players.length}
      <aside class="sidebar" aria-label={tab === 'history' ? 'Выбор партии' : 'Выбор игрока'}>
        <h2 class="sr-only" id={`${titleId}-players`}>Чьи результаты</h2>
        <select
          class="player-select"
          aria-labelledby={`${titleId}-players`}
          value={playerId}
          onchange={(event) => {
            selectPlayer(event.currentTarget.value);
          }}
        >
          {#each overview.players as player (player.id)}
            <option value={player.id}>
              {player.name} · {player.id === 'self' ? 'Вы' : player.isAi ? 'ИИ' : 'Игрок'}
            </option>
          {/each}
        </select>
        {#if tab === 'history' && !loading && !overviewError}<div class="match-list">
            <StatisticsMatches
              matches={overview.matches}
              selectedId={activeMatch}
              hasMore={overview.nextOffset !== null}
              {loadingMore}
              {moreError}
              onOpen={(id: string) => {
                void openMatch(id);
              }}
              onMore={() => {
                if (overview)
                  void loadOverview(Math.max(chartLimit, overview.matches.length + pageSize));
              }}
            />
          </div>{:else}
          <StatisticsPlayers players={overview.players} {playerId} {selectPlayer} />
        {/if}
      </aside>
    {/if}

    <div class="body" bind:this={body}>
      {#if tab === 'wins' && overview?.winTable}
        <StatisticsWins
          models={overview.winTable}
          breakdown={overview.winBreakdown}
          bind:byModel={winsByModel}
          bind:withOthers={winsWithOthers}
        />
      {:else if loading}
        <InlineState variant="loading" message="Загружаем статистику…" />
      {:else if overviewError}
        <InlineState
          variant="error"
          message="Не удалось загрузить статистику."
          actionLabel="Повторить"
          onAction={() => {
            void loadOverview();
          }}
        />
      {:else if overview}
        {#if !overview.selectedPlayer.games}
          <InlineState
            message="Сыграйте первую партию, чтобы увидеть статистику и разобрать раунды."
            actionLabel={backLabel}
            onAction={() => {
              dialog.close();
            }}
          />
        {:else}
          {#if tab === 'history'}<h2 class="history-name">{overview.selectedPlayer.name}</h2>{/if}
          {#if tab === 'overview'}
            <StatisticsOverview
              {overview}
              range={{
                limit: chartLimit,
                loading: loadingMore,
                error: moreError,
                select: selectRange,
              }}
              onOpen={(id: string) => {
                tab = 'history';
                void openMatch(id);
              }}
              onReplay={({ matchId, roundNumber }: PinHighlight) => {
                tab = 'history';
                void openMatch(matchId, roundNumber);
              }}
            />
          {:else}
            <div class="history">
              {#if activeMatch}
                <div class="replay-slot" bind:this={replayFocus} tabindex="-1">
                  {#if matchDetail}
                    {#key matchDetail.id}
                      <StatisticsReplay
                        match={matchDetail}
                        {profileToken}
                        initialRound={highlightRound}
                      />
                    {/key}
                  {:else if matchError && activeMatch}
                    {@const id = activeMatch}
                    <InlineState
                      variant="error"
                      message="Не удалось загрузить партию."
                      actionLabel="Повторить"
                      onAction={() => {
                        void openMatch(id, highlightRound);
                      }}
                    />
                  {:else}
                    <InlineState variant="loading" message="Загружаем партию…" />
                  {/if}
                </div>
              {:else}
                <StatisticsHistory
                  matches={overview.matches}
                  onOpen={(id: string) => {
                    void openMatch(id);
                  }}
                />
              {/if}
            </div>
          {/if}
        {/if}
      {/if}
    </div>
  </div>
</dialog>

<style>
  dialog {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    background: var(--asphalt-900);
    color: var(--paper);
    border: 0;
    overflow: clip;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
  }
  .layout,
  .section-bar {
    width: min(1640px, 96%, 100% - 32px);
    margin-inline: auto;
  }
  .section-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    flex-shrink: 0;
    padding-block: var(--sp-6);
    gap: var(--sp-3);
  }
  .section-bar h1 {
    margin: 0 var(--sp-3) 0 0;
    font-size: clamp(1.45rem, 3.3vw, 32px);
  }
  .back {
    white-space: nowrap;
  }
  .list-back {
    margin-left: auto;
    padding-inline: var(--sp-2);
  }
  .layout {
    display: grid;
    grid-template-columns: clamp(244px, 17vw, 272px) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    gap: clamp(16px, 2vw, 32px);
    flex: 1;
    min-height: 0;
  }
  .sidebar,
  .body {
    min-height: 0;
    min-width: 0;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    padding: 2px var(--sp-2) var(--sp-6) 2px;
  }
  .player-select {
    display: none;
  }
  .body:only-child {
    grid-column: 1/-1;
  }
  .replay-slot {
    min-width: 0;
  }
  .history-name {
    margin: 0 0 var(--sp-3);
    font: 650 var(--text-lg)/1.3 var(--font-display);
    overflow-wrap: anywhere;
  }
  @media (max-width: 999px) {
    .layout {
      display: flex;
      flex-direction: column;
      gap: var(--sp-2);
    }
    .body {
      flex: 1;
    }
    .sidebar {
      flex: none;
      padding: 2px;
    }

    .player-select {
      display: block;
      width: 100%;
      padding-inline: var(--sp-2);
      border: 1px solid var(--line);
      border-radius: var(--radius-sm);
      background: var(--asphalt-700);
    }
    .list .sidebar {
      flex: 1;
    }
    .list .body {
      flex: none;
      order: -1;
      padding: 0;
    }
    .list .history-name {
      margin: 0;
    }
    .list .player-select {
      margin-bottom: var(--sp-3);
    }
    .section-bar {
      padding-block: var(--sp-3);
    }
  }
  @media (max-width: 740px), (max-height: 500px) {
    .section-bar h1 {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .section-bar {
      gap: var(--sp-1);
      padding-block: var(--sp-2);
    }
    .list-back {
      font-size: var(--text-xs);
    }
    .body {
      padding-inline: 0;
    }
  }
  @media (max-width: 380px) {
    .section-bar :global(.segmented > button) {
      padding-inline: var(--sp-1);
    }
    .list-back :global(svg) {
      display: none;
    }
    .list-back {
      padding-inline: var(--sp-1);
    }
  }
</style>
