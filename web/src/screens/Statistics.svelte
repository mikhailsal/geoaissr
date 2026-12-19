<script lang="ts">
  import { ArrowLeft } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import type {
    PinHighlight,
    StatisticsMatchDetail,
    StatisticsOverview as Overview,
  } from '$shared/statistics';
  import type { AvatarAppearance } from '$shared/avatar';
  import ResultsBrand from '../components/ResultsBrand.svelte';
  import Avatar from '../components/Avatar.svelte';
  import InlineState from '../components/InlineState.svelte';
  import StatisticsMatches from '../components/StatisticsMatches.svelte';
  import StatisticsOverview from '../components/StatisticsOverview.svelte';
  import StatisticsReplay from '../components/StatisticsReplay.svelte';
  import { fetchStatisticsMatch, fetchStatisticsOverview } from '../lib/statistics';

  let {
    profileToken,
    ownAvatar,
    onClose,
    backLabel = 'В лобби',
  }: {
    profileToken: string;
    ownAvatar?: AvatarAppearance;
    onClose: () => void;
    backLabel?: string;
  } = $props();

  const titleId = $props.id();
  let dialog: HTMLDialogElement;
  let replayFocus: HTMLDivElement | undefined = $state();
  let playerId = $state('self');
  let tab = $state<'overview' | 'history'>('overview');
  let overview = $state<Overview | null>(null);
  let overviewError = $state(false);
  let loading = $state(true);
  let loadingMore = $state(false);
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

  async function loadOverview(more = false): Promise<void> {
    const offset = more ? overview?.nextOffset : 0;
    if (offset === null || offset === undefined) return;
    overviewRequest?.abort();
    const request = new AbortController();
    overviewRequest = request;
    loading = !more;
    loadingMore = more;
    overviewError = false;
    moreError = false;
    try {
      const next = await fetchStatisticsOverview(playerId, offset, profileToken, request.signal);
      if (request.signal.aborted) return;
      overview =
        more && overview ? { ...next, matches: [...overview.matches, ...next.matches] } : next;
    } catch {
      if (request.signal.aborted) return;
      if (more) moreError = true;
      else overviewError = true;
    } finally {
      if (!request.signal.aborted) {
        loading = false;
        loadingMore = false;
      }
    }
  }

  function selectPlayer(next: string): void {
    if (next === playerId) return;
    playerId = next;
    matchRequest?.abort();
    matchRequest = undefined;
    activeMatch = null;
    highlightRound = undefined;
    matchDetail = null;
    matchError = false;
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
    focusReplay(request, round);
  }

  function focusReplay(request: AbortController, round?: number): void {
    if (!request.signal.aborted && matchRequest === request && tab === 'history' && dialog.open) {
      replayFocus?.focus();
      if (round !== undefined) replayFocus?.scrollIntoView({ block: 'start' });
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby={titleId} onclose={onClose}>
  <header class="top">
    <div class="top-inner">
      <ResultsBrand diagnostic={false} />
      <button
        class="btn"
        onclick={() => {
          dialog.close();
        }}><ArrowLeft size={17} aria-hidden="true" />{backLabel}</button
      >
    </div>
  </header>

  <div class="body">
    <div class="layout">
      <div class="section-bar">
        <h1 class="display-title" id={titleId}>Статистика</h1>
        {#if overview?.selectedPlayer.games}
          <div class="sections" role="group" aria-label="Раздел статистики">
            <button
              class="btn"
              aria-pressed={tab === 'overview'}
              onclick={() => {
                tab = 'overview';
              }}>Обзор</button
            >
            <button
              class="btn"
              aria-pressed={tab === 'history'}
              onclick={() => {
                tab = 'history';
              }}>Прошлые игры</button
            >
          </div>
        {/if}
      </div>
      {#if overview?.players.length}
        <aside class="players" aria-labelledby={`${titleId}-players`}>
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
          <div class="player-list">
            {#each overview.players as player, index (player.id)}
              {#if index === 1}<span class="rule" aria-hidden="true"></span>{/if}
              <button
                class="player"
                aria-pressed={playerId === player.id}
                onclick={() => {
                  selectPlayer(player.id);
                }}
              >
                <Avatar name={player.name} colorId={player.color} isAi={player.isAi} size="sm" />
                <span
                  >{player.name}<small
                    >{player.id === 'self' ? 'Вы' : player.isAi ? 'ИИ' : 'Игрок'}</small
                  ></span
                >
                <span class="games" aria-label={`Партий: ${player.games}`}>{player.games}</span>
              </button>
            {/each}
          </div>
        </aside>
      {/if}

      <div class="content">
        {#if loading}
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
                {ownAvatar}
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
              <div class="history" class:highlight={highlightRound !== undefined}>
                {#snippet list(data: Overview)}
                  <StatisticsMatches
                    matches={data.matches}
                    selectedId={activeMatch}
                    hasMore={data.nextOffset !== null}
                    {loadingMore}
                    {moreError}
                    onOpen={(id: string) => {
                      void openMatch(id);
                    }}
                    onMore={() => {
                      void loadOverview(true);
                    }}
                  />
                {/snippet}
                {#if highlightRound === undefined}{@render list(overview)}{/if}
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
                  {:else if activeMatch}
                    <InlineState variant="loading" message="Загружаем партию…" />
                  {:else}
                    <InlineState message="Выберите партию, чтобы открыть карту и ответы." />
                  {/if}
                </div>
                {#if highlightRound !== undefined}{@render list(overview)}{/if}
              </div>
            {/if}
          {/if}
        {/if}
      </div>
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
    overflow: hidden;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
  }
  .top {
    border-bottom: 1px solid var(--line);
    background: var(--asphalt-800);
  }
  .top-inner,
  .layout {
    width: min(100%, 1440px);
    margin-inline: auto;
    padding: var(--sp-4) clamp(var(--sp-3), 3vw, var(--sp-8));
  }
  .top-inner {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    justify-content: space-between;
    flex-wrap: wrap;
  }
  h1 {
    font-size: clamp(1.45rem, 3.3vw, 32px);
  }
  .top .btn {
    white-space: nowrap;
  }
  .body {
    min-height: 0;
    flex: 1;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .players {
    margin-bottom: var(--sp-4);
    min-width: 0;
  }
  .player-select {
    display: none;
  }
  .player-list {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    overflow: auto;
    padding: var(--sp-1);
  }
  .rule {
    height: 32px;
    border-left: 1px solid var(--line);
    margin: 0 var(--sp-1);
  }
  .player {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    gap: var(--sp-2);
    background: var(--asphalt-800);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    padding: var(--sp-1) var(--sp-3);
    text-align: left;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .player:hover,
  [aria-pressed='true'] {
    background: var(--asphalt-700);
  }
  .player[aria-pressed='true'],
  .sections [aria-pressed='true'] {
    border-color: var(--paper-dim);
  }
  small,
  .games {
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  small {
    display: block;
  }
  .games {
    margin-inline-start: auto;
  }
  .content,
  .replay-slot {
    min-width: 0;
  }
  .section-bar,
  .sections {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  .section-bar {
    gap: var(--sp-4);
    margin-bottom: var(--sp-4);
  }
  .history-name {
    margin: 0 0 var(--sp-3);
    font: 650 var(--text-lg) / 1.3 var(--font-display);
    overflow-wrap: anywhere;
  }
  .history {
    display: grid;
    grid-template-columns: minmax(220px, 0.85fr) minmax(0, 1.35fr);
    gap: var(--sp-4);
    align-items: start;
  }
  .highlight {
    grid-template-columns: minmax(0, 1fr);
  }
  @media (max-width: 680px) {
    .player-list {
      display: none;
    }
    .player-select {
      display: block;
      width: 100%;
      padding-inline: var(--sp-2);
      border: 1px solid var(--line);
      border-radius: var(--radius-sm);
      background: var(--asphalt-700);
    }
    .sections .btn {
      padding-inline: var(--sp-2);
    }
    .history {
      grid-template-columns: 1fr;
    }
    .top-inner {
      gap: var(--sp-2);
    }
    .top .btn {
      padding-inline: var(--sp-2);
    }
  }
</style>
