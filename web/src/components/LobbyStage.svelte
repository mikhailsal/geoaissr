<script lang="ts">
  import { goalLabel } from '../lib/match-goal';
  import { lobbyCapacity } from '../lib/lobby-number';
  import StatisticsButton from './StatisticsButton.svelte';
  import CountryName from './CountryName.svelte';
  import LobbyBotTools from './LobbyBotTools.svelte';
  import { Settings2 } from '@lucide/svelte';
  import { onMount, tick, type Snippet } from 'svelte';
  import { lobbyAppearance, type AvatarGesture } from '$shared/avatar';
  import { MAX_HUMANS, type ClientViewState, type ConfirmedReaders } from '$shared/protocol';
  import { ghostPerformer, mapTitle as mapLabel } from '../lib/ghost';
  import { getRegionLabelRu } from '$shared/regions';
  import { formatRoundsRu, formatSecondsOnly } from '../i18n/format';
  import { fallbackNote, styleSuffix } from '../lib/play-style';
  import { RU } from '../i18n/ru';
  import type { LobbyAvatars } from '../lib/lobby-avatars.svelte';
  import LobbyReadyFooter from './LobbyReadyFooter.svelte';
  import OffstageGestures from './OffstageGestures.svelte';
  import StagePager from './StagePager.svelte';
  import StageLoading from './StageLoading.svelte';
  import LobbyGestures from './LobbyGestures.svelte';
  import LobbyPerformer from './LobbyPerformer.svelte';
  import VersionMeter from './VersionMeter.svelte';
  let {
    headerHeight = $bindable(0),
    view,
    avatars,
    connected,
    returning,
    onEdit,
    onOpenSettings,
    onOpenBots,
    onOpenStatistics,
    starting,
    startError,
    onStart,
    onReady,
    readyAction,
    profileNotice,
    menu,
  }: {
    headerHeight?: number;
    view: ClientViewState;
    avatars: LobbyAvatars;
    connected: boolean;
    returning: boolean;
    onEdit: (event: MouseEvent, id: string, bot: boolean) => void;
    onOpenSettings: () => void;
    onOpenBots: () => void;
    onOpenStatistics: (() => void) | undefined;
    starting: boolean;
    startError: string | null;
    onStart: (confirmed?: ConfirmedReaders) => void;
    onReady: () => void;
    readyAction: 'idle' | 'pending' | 'failed';
    profileNotice: Snippet;
    menu: Snippet;
  } = $props();

  let page = $state(0);
  let covered = $state(false);
  let paused = $state(false);
  onMount(() => {
    const sync = () => {
      paused = document.querySelector('dialog:modal') !== null;
    };
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { subtree: true, childList: true, attributeFilter: ['open'] });
    sync();
    return () => {
      observer.disconnect();
    };
  });
  let scene: HTMLElement | undefined;
  let revealFocus = $state<string | null>(null);
  let actingBot = $state('');
  const othersPerPage = 6;
  const stageBots = $derived(
    view.bots.flatMap((bot, index, bots) => {
      if (!bot.enabled) return [];
      return [
        {
          ...bot,
          slotLabel: bots.some((other) => other.id !== bot.id && other.name === bot.name)
            ? `ИИ №${index + 1} · ${bot.name}`
            : null,
          note:
            fallbackNote(bot, view.roundDurationSec) ??
            styleSuffix(bot, view.roundDurationSec).replace(/^ · /, ''),
          appearance: lobbyAppearance(bot, true),
          ai: true,
          isHost: false,
          available: true,
        },
      ];
    }),
  );
  const members = $derived([
    ...view.players.map((p) => ({
      ...p,
      slotLabel: null,
      note: p.mapsError,
      appearance: lobbyAppearance(p, false),
      ai: false,
      available: p.connected,
    })),
    ...(view.ghosts ?? []).map(ghostPerformer),
    ...stageBots,
  ]);
  const me = $derived(members.find((p) => p.id === view.viewerId));
  const others = $derived(members.filter((p) => p.id !== view.viewerId));
  const pages = $derived(Math.max(1, Math.ceil(others.length / othersPerPage)));
  const current = $derived(Math.min(page, pages - 1));
  const visible = $derived([
    ...(me ? [me] : []),
    ...others.slice(current * othersPerPage, (current + 1) * othersPerPage),
  ]);
  let seats = $state<DOMRectReadOnly>();
  // Match LobbyPerformer's three-row container query, including fractional sizes.
  const narrowSix = $derived(
    visible.length === 6 && seats !== undefined && seats.width <= 559 && seats.height >= 400,
  );
  const capacity = $derived(lobbyCapacity(view.players.length, view.bots, view.ghosts?.length));
  const readyIds = $derived(view.lobbyReadyIds ?? []);
  const mapTitle = $derived(`${mapLabel(view)} · ${getRegionLabelRu(view.region)}`);
  const gameFormat = $derived(
    `${goalLabel(view) || formatRoundsRu(view.totalRounds)} · ${formatSecondsOnly(view.roundDurationSec)}`,
  );
  const blocked = $derived(capacity.overfull ?? view.startBlockedReasons[0]);
  const formatId = $props.id();
  const actor = $derived(view.viewerIsHost ? stageBots.find((b) => b.id === actingBot) : undefined);

  // A later re-enable must not restore a discarded page or gesture target.
  $effect(() => {
    if (page !== current) page = current;
    if (actingBot && !actor) actingBot = '';
  });

  // A remote lineup change can remove a focused performer or the entire pager.
  $effect.pre(() => {
    const stage = scene;
    if (!visible.length || revealFocus || !stage) return;
    const focused = stage.querySelector('.stage-pages :focus, .lineup article :focus');
    if (!focused) return;
    void tick().then(() => {
      const active = document.activeElement;
      if (active !== document.body && active !== focused) return;
      if (!stage.isConnected || document.querySelector('dialog:modal')) return;
      if (focused.isConnected && !focused.matches(':disabled')) return;
      const pager = focused
        .closest('.stage-pages')
        ?.querySelector<HTMLElement>('nav button:enabled');
      (pager && stage.contains(pager)
        ? pager
        : stage.querySelector<HTMLElement>('.nameplate')
      )?.focus({ preventScroll: true });
    });
  });

  function reveal(index: number): void {
    const member = others[index];
    if (!member) return;
    revealFocus = member.id;
    page = Math.floor(index / othersPerPage);
  }
  $effect(() => {
    if (!revealFocus || covered) return;
    const index = visible.findIndex((member) => member.id === revealFocus);
    const performer = scene?.querySelectorAll('article')[index];
    performer?.querySelector<HTMLElement>('.figure button')?.focus({ preventScroll: true });
    revealFocus = null;
  });
  function selectActor(id: string): void {
    actingBot = id;
    const index = others.findIndex((p) => p.id === id);
    if (index >= 0) page = Math.floor(index / othersPerPage);
  }
</script>

<section bind:this={scene} class="scene" aria-label="Сцена лобби">
  <header bind:clientHeight={headerHeight} inert={covered}>
    <div class="brand">
      <h1>{RU.appName}</h1>
      <VersionMeter showFigures />
    </div>
    {#if pages > 1}
      <div class="stage-pages">
        <StagePager {current} {pages} onChange={(next: number) => (page = next)} />
        <OffstageGestures
          members={others}
          playing={avatars.playing}
          page={current}
          size={othersPerPage}
          onShow={reveal}
        />
      </div>
    {/if}
    <div class="utilities">
      {@render menu()}
      {#if onOpenStatistics}
        <StatisticsButton iconOnly onclick={onOpenStatistics} />
      {/if}
    </div>
  </header>
  <div class="lineup">
    <div class="seats" bind:contentRect={seats} inert={covered}>
      {#each visible as p, i (p.id)}
        <LobbyPerformer
          member={p}
          ready={p.available && readyIds.includes(p.id)}
          position={i}
          count={visible.length}
          {narrowSix}
          self={p.id === view.viewerId}
          gesture={avatars.playing[p.id]}
          onSpin={() => {
            avatars.spin(p.id);
          }}
          manualYaw={avatars.yawById[p.id] ?? 0}
          onTurn={(yaw: number, final: boolean) => {
            avatars.turn(p.id, yaw, final);
          }}
          canSpin={connected}
          {paused}
          onEdit={(event: MouseEvent) => {
            onEdit(event, p.id, p.ai);
          }}
          editable={p.ai ? view.viewerIsHost : p.id === view.viewerId}
        />
      {/each}
    </div>
    {#if !returning}<StageLoading onCover={(value: boolean) => (covered = value)} />{/if}
    <div class="profile-notice" inert={covered}>
      {@render profileNotice()}
    </div>
  </div>
  <footer class="deck" inert={covered}>
    {#if view.viewerIsHost && blocked}
      <p class="start-blocked" role="status">{blocked}</p>
    {:else if view.viewerIsHost && startError}
      <p class="start-blocked" role="alert">{startError}</p>
    {/if}
    {#if view.viewerIsHost}
      <div class="stage-tools">
        <LobbyBotTools
          bots={stageBots}
          savedCount={view.bots.length}
          actorId={actor?.id ?? ''}
          onOpen={onOpenBots}
          onSelect={selectActor}
        />
      </div>
    {/if}
    <div class="gesture-strip">
      <LobbyGestures
        disabled={!connected || !avatars.canAnimate}
        onGesture={(gesture: AvatarGesture) => {
          avatars.animate(gesture, actor?.id);
        }}
      />
    </div>
    <div class="match-actions">
      <button
        type="button"
        class="btn match-settings"
        aria-haspopup="dialog"
        aria-label="Настройки партии"
        aria-describedby={formatId}
        title="Настройки партии"
        onclick={onOpenSettings}
      >
        <Settings2 size={18} aria-hidden="true" />
        <span id={formatId}
          ><strong title={mapTitle}
            >{mapLabel(view)} · <CountryName name={getRegionLabelRu(view.region)} /></strong
          ><small title={gameFormat}>{gameFormat}</small></span
        >
      </button>
      <LobbyReadyFooter
        {view}
        connected={connected && (!view.viewerIsHost || !blocked)}
        {starting}
        {readyAction}
        {onStart}
        {onReady}
      />
    </div>
  </footer>
  <p class="room-meta count" inert={covered}>
    <span>Игроки {view.players.length}/{MAX_HUMANS} · ИИ {capacity.playing}</span> · {capacity.seats}
  </p>
</section>

<style>
  .scene {
    isolation: isolate;
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    color: var(--paper);
    background:
      linear-gradient(transparent, var(--orbit-scrim)) bottom / 100% clamp(96px, 20dvh, 160px)
        no-repeat,
      var(--orbit-night) url('/orbit-stage/lunar-drift.webp') center 55% / cover no-repeat;
    --stage-inset: clamp(var(--sp-2), 1.6vw, var(--sp-4));
  }
  header,
  .deck {
    padding: var(--stage-inset);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
    background: linear-gradient(var(--orbit-scrim), transparent);
  }
  .brand,
  .utilities {
    flex: none;
  }
  .brand {
    position: relative;
    display: flex;
    align-items: baseline;
    gap: var(--sp-2);
  }
  h1 {
    margin: 0;
    font: italic 850 clamp(1.15rem, 4vw, 2.25rem)/1.1 var(--font-display);
    letter-spacing: -0.06em;
  }
  .count {
    color: var(--paper-dim);
    font-size: min(var(--text-xs), 3.65vw);
    margin: 0;
    padding: 0 var(--stage-inset) var(--sp-1);
  }
  .utilities,
  .stage-tools,
  .stage-pages,
  .match-actions {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
    min-width: 0;
  }
  .profile-notice {
    position: absolute;
    z-index: 5;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    width: min(540px, calc(100% - var(--sp-4)));
    pointer-events: none;
  }
  .profile-notice :global(.save-code-notice) {
    width: 100%;
    margin: 0;
    pointer-events: auto;
  }
  .lineup {
    position: relative;
    flex: 1 0 min(38dvh, 240px);
  }
  .seats {
    position: absolute;
    inset: 0;
    container-type: size;
  }
  .deck {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: end;
    gap: var(--sp-2);
  }
  .stage-tools {
    grid-column: 1;
    container-type: inline-size;
  }
  .gesture-strip {
    grid-column: 2;
  }
  .match-actions {
    grid-column: 3;
    justify-self: end;
    max-width: 100%;
    gap: var(--sp-2);
  }
  .match-settings {
    justify-content: start;
    max-width: 24rem;
    min-width: 0;
    padding-block: var(--sp-1);
    text-align: start;
  }
  .match-settings span {
    min-width: 0;
  }
  .match-settings strong,
  .match-settings small {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: 1.2;
  }
  .match-settings small {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  .start-blocked {
    grid-column: 1 / -1;
    margin: 0;
    color: var(--signal);
    font-size: var(--text-xs);
    text-align: end;
  }
  @media (max-width: 1080px) {
    .deck {
      grid-template-columns: minmax(0, 1fr);
    }
    .stage-tools,
    .gesture-strip,
    .match-actions {
      grid-column: 1;
    }
    .stage-tools {
      width: min(100%, 30rem);
    }
    .stage-tools,
    .gesture-strip {
      justify-self: center;
      max-width: 100%;
    }
    .gesture-strip {
      width: min(100%, 460px);
    }
  }
  @media (max-width: 700px) {
    .deck .btn {
      padding-inline: var(--sp-2);
      font-size: var(--text-xs);
    }
  }
  @media (max-width: 700px) and (orientation: portrait) {
    header {
      flex-wrap: wrap;
    }
    .stage-pages {
      order: 1;
      flex: 1 0 100%;
    }
    .match-actions {
      width: 100%;
    }
    .match-settings {
      flex: 1;
      max-width: none;
    }
  }
  @media (orientation: landscape) and (max-height: 480px) {
    .scene {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(252px, 40%);
      grid-template-rows: auto 1fr auto;
    }
    header {
      grid-column: 1 / -1;
      padding-block: var(--sp-1);
    }
    .deck {
      grid-area: 2 / 2 / span 2;
      grid-template-columns: minmax(0, 1fr);
      align-content: end;
      gap: var(--sp-1);
      padding-block: var(--sp-1);
    }
    .stage-tools,
    .gesture-strip,
    .match-actions {
      grid-column: 1;
      width: 100%;
    }
    .match-settings {
      flex: 1;
      gap: var(--sp-1);
    }
  }
</style>
