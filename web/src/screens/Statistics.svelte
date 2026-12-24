<script lang="ts">
  import type { ParticipantColorId } from '$shared/colors';
  import { useAccount } from '../accounts/context';
  import HeaderProfile from '../accounts/HeaderProfile.svelte';
  import StatisticsWins from '../components/StatisticsWins.svelte';
  import StatisticsHistory from '../components/StatisticsHistory.svelte';
  import SegmentedControl from '../components/SegmentedControl.svelte';
  import { ArrowLeft } from '@lucide/svelte';
  import { onMount, tick } from 'svelte';
  import type { PinHighlight, StatisticsMatchDetail, StatisticsUpdate } from '$shared/statistics';
  import AppHeader from '../components/AppHeader.svelte';
  import StatisticsFilters from '../components/StatisticsFilters.svelte';
  import InlineState from '../components/InlineState.svelte';
  import StatisticsSidebar from '../components/StatisticsSidebar.svelte';
  import StatisticsOverview from '../components/StatisticsOverview.svelte';
  import StatisticsReplay from '../components/StatisticsReplay.svelte';
  import { StatisticsData } from '../lib/statistics-data.svelte';
  import { fetchStatisticsMatch, type StatisticsAccess } from '../lib/statistics';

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
  type Tab = 'overview' | 'history' | 'wins' | 'excluded';
  let tab = $state<Tab>('overview');
  let replayFocus: HTMLDivElement | undefined = $state();
  let winsByModel = $state(false);
  let winsWithOthers = $state(false);
  const session = useAccount();
  // Capture the account once, not the selected opponent or a later cookie owner.
  const access: StatisticsAccess = session
    ? {
        viewer: session.account?.profileId ?? '',
        stale() {
          dialog.close();
          void session.refresh();
        },
      }
    : { token: () => profileToken };
  const data = new StatisticsData(access, closeMatch);
  const overview = $derived(data.overview);
  const excluded = $derived(tab === 'excluded');
  const history = $derived(tab === 'history' || excluded);
  const matches = $derived((excluded ? overview?.excludedMatches : overview?.matches) ?? []);
  const sections = $derived.by(() => {
    const options: { label: string; value: Tab }[] = [{ label: 'Обзор', value: 'overview' }];
    if (overview) options.push({ label: 'Прошлые игры', value: 'history' });
    if (overview?.winTable) options.push({ label: 'Таблица побед', value: 'wins' });
    return options;
  });
  const me = $derived(overview?.players.find((p) => p.id === 'self'));
  let activeMatch = $state<string | null>(null);
  let matchDetail = $state<StatisticsMatchDetail | null>(null);
  let matchError = $state(false);
  let highlightRound = $state<number | undefined>();

  let matchRequest: AbortController | undefined;

  onMount(() => {
    dialog.showModal();
    void data.load();
    return () => {
      data.abort();
      matchRequest?.abort();
    };
  });

  function selectTab(next: Tab) {
    if (tab === next) return;
    if (excluded || next === 'excluded') closeMatch();
    tab = next;
    body.scrollTop = 0;
  }

  function update(change: StatisticsUpdate) {
    void data.save(change);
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

  async function openMatch(id: string, round?: number): Promise<void> {
    highlightRound = round;
    matchRequest?.abort();
    const request = new AbortController();
    matchRequest = request;
    activeMatch = id;
    matchDetail = null;
    matchError = false;
    try {
      const detail = await fetchStatisticsMatch(id, access, request.signal);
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
    if (!request.signal.aborted && matchRequest === request && history && dialog.open) {
      replayFocus?.focus({ preventScroll: true });
      const target =
        highlightRound === undefined ? undefined : replayFocus?.querySelector('.replay');
      body.scrollTop = target
        ? body.scrollTop + target.getBoundingClientRect().top - body.getBoundingClientRect().top
        : 0;
    }
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby={titleId}
  oncancel={(event) => {
    if (event.target === dialog && dialog.querySelector('dialog[open]')) event.preventDefault();
  }}
  onclose={(event) => {
    if (event.target === dialog) onClose();
  }}
>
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
      <SegmentedControl
        label="Раздел статистики"
        options={sections}
        bind:value={() => tab, selectTab}
      />
    {/if}
    {#if overview && tab !== 'wins'}
      <StatisticsFilters
        filter={overview.filter ?? 'completed'}
        disabled={data.saving || data.loading || data.error}
        {excluded}
        count={overview.excludedMatches?.length ?? 0}
        onToggle={() => {
          selectTab(excluded ? 'history' : 'excluded');
        }}
        onUpdate={update}
      />
    {/if}
    {#if history && activeMatch}
      <button class="btn list-back" onclick={closeMatch}
        ><ArrowLeft size={16} aria-hidden="true" />К списку игр</button
      >
    {/if}
  </div>
  {#if data.saving}
    <span class="sr-only" role="status">Сохраняем изменения…</span>
  {/if}
  {#if data.failed && tab !== 'wins' && !data.error}
    {@const change = data.failed}
    <div class="save-error" role="alert">
      Не удалось подтвердить изменения.
      <button
        class="btn"
        disabled={data.loading}
        onclick={() => {
          update(change);
        }}>Повторить</button
      >
    </div>
  {/if}
  <div
    class="layout"
    class:list={history && !activeMatch && matches.length > 0 && !data.loading && !data.error}
    aria-busy={data.saving}
  >
    {#if tab !== 'wins' && overview && (excluded ? matches.length : overview.players.length)}
      {#key `${tab}-${data.revision}`}
        <aside class="sidebar" aria-label={history ? 'Выбор партии' : 'Выбор игрока'}>
          <StatisticsSidebar
            {data}
            {overview}
            {matches}
            {history}
            {excluded}
            {activeMatch}
            onOpen={(id: string) => {
              void openMatch(id);
            }}
            onUpdate={update}
          />
        </aside>
      {/key}
    {/if}

    <div class="body" bind:this={body}>
      {#if tab === 'wins' && overview?.winTable}
        <StatisticsWins
          models={overview.winTable}
          breakdown={overview.winBreakdown}
          bind:byModel={winsByModel}
          bind:withOthers={winsWithOthers}
        />
      {:else if data.loading}
        <InlineState variant="loading" message="Загружаем статистику…" />
      {:else if data.error}
        <InlineState
          variant="error"
          message="Не удалось загрузить статистику."
          actionLabel="Повторить"
          onAction={() => {
            void data.load();
          }}
        />
      {:else if overview}
        {#if excluded && !matches.length}
          <InlineState
            message="Исключённых партий пока нет."
            actionLabel="К прошлым играм"
            onAction={() => {
              selectTab('history');
            }}
          />
        {:else if !excluded && !overview.selectedPlayer.games && overview.hasHistory}
          <InlineState
            message="Нет партий по этому фильтру. Смените фильтр или верните партии из раздела «Исключённые»."
          />
        {:else if !excluded && !overview.selectedPlayer.games}
          <InlineState
            message="Сыграйте первую партию, чтобы увидеть статистику и разобрать раунды."
            actionLabel={backLabel}
            onAction={() => {
              dialog.close();
            }}
          />
        {:else}
          {#if history}<h2 class="history-name">
              {excluded ? 'Исключённые партии' : overview.selectedPlayer.name}
            </h2>{/if}
          {#if tab === 'overview'}
            {#key data.revision}
              <StatisticsOverview
                {overview}
                range={{
                  limit: data.chartLimit,
                  loading: data.loadingMore || data.saving,
                  error: data.moreError,
                  select: data.selectRange,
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
            {/key}
          {:else}
            <div class="history">
              {#if activeMatch}
                <div class="replay-slot" bind:this={replayFocus} tabindex="-1">
                  {#if matchDetail}
                    {#key matchDetail.id}
                      <StatisticsReplay
                        match={matchDetail}
                        {access}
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
                  {matches}
                  {excluded}
                  disabled={data.saving}
                  onUpdate={update}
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
  .save-error {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--sp-2);
    padding: 0 var(--sp-4) var(--sp-2);
    color: var(--signal);
    font-size: var(--text-xs);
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
