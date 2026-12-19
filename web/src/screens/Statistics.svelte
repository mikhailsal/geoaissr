<script lang="ts">
  import SegmentedControl from '../components/SegmentedControl.svelte';
  import { ArrowLeft } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import type {
    PinHighlight,
    StatisticsMatchDetail,
    StatisticsOverview as Overview,
  } from '$shared/statistics';
  import AppHeader from '../components/AppHeader.svelte';
  import Avatar from '../components/Avatar.svelte';
  import InlineState from '../components/InlineState.svelte';
  import StatisticsMatches from '../components/StatisticsMatches.svelte';
  import StatisticsOverview from '../components/StatisticsOverview.svelte';
  import StatisticsReplay from '../components/StatisticsReplay.svelte';
  import { fetchStatisticsMatch, fetchStatisticsOverview } from '../lib/statistics';

  let {
    profileToken,
    onClose,
    backLabel = 'В лобби',
  }: {
    profileToken: string;
    onClose: () => void;
    backLabel?: string;
  } = $props();

  const titleId = $props.id();
  let dialog: HTMLDialogElement;
  let body: HTMLDivElement;
  let previousTab: 'overview' | 'history' = 'overview';
  $effect(() => {
    if (previousTab !== tab) body.scrollTop = 0;
    previousTab = tab;
  });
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
  </AppHeader>

  <div class="section-bar">
    <h1 class="display-title" id={titleId}>Статистика</h1>
    {#if overview?.selectedPlayer.games}
      <SegmentedControl
        label="Раздел статистики"
        options={[
          { label: 'Обзор', value: 'overview' },
          { label: 'Прошлые игры', value: 'history' },
        ]}
        bind:value={tab}
      />
    {/if}
    {#if tab === 'history' && activeMatch}
      <button class="btn list-back" onclick={closeMatch}
        ><ArrowLeft size={16} aria-hidden="true" />К списку игр</button
      >
    {/if}
  </div>
  <div class="body" bind:this={body}>
    <div class="layout">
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
                  <h3>Прошлые игры</h3>
                {/if}
                {@render list(overview)}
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
    overflow: clip;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
  }
  .layout {
    width: var(--page-width);
    margin-inline: auto;
    padding-block: var(--sp-2) var(--sp-4);
  }
  h1 {
    font-size: clamp(1.45rem, 3.3vw, 32px);
  }
  .back {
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
  .player[aria-pressed='true'] {
    background: var(--asphalt-700);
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
  .section-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    width: var(--page-width);
    margin-inline: auto;
    flex-shrink: 0;
    padding-top: var(--sp-2);
    gap: var(--sp-2);
  }
  .section-bar h1 {
    margin: 0 var(--sp-3) 0 0;
  }
  .list-back {
    margin-left: auto;
    padding-inline: var(--sp-2);
  }
  .history-name {
    margin: 0 0 var(--sp-3);
    font: 650 var(--text-lg) / 1.3 var(--font-display);
    overflow-wrap: anywhere;
  }
  .history {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--sp-4);
  }
  .history h3 {
    margin: var(--sp-3) 0 0;
  }
  @media (max-width: 740px), (max-height: 500px) {
    .section-bar h1 {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .list-back {
      font-size: var(--text-xs);
    }
  }
  @media (max-width: 380px) {
    .list-back :global(svg) {
      display: none;
    }
    .list-back {
      padding-inline: var(--sp-1);
    }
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
    .back {
      padding-inline: var(--sp-2);
    }
  }
</style>
