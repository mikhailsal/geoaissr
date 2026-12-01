<script lang="ts">
  import { ChartNoAxesCombined, Play, Plus, Settings2 } from '@lucide/svelte';
  import { onMount, type Snippet } from 'svelte';
  import { defaultAvatar, type AvatarGesture } from '$shared/avatar';
  import { MAX_BOTS, MAX_HUMANS, type ClientViewState } from '$shared/protocol';
  import { MAP_LABELS_RU } from '$shared/maps';
  import { getRegionLabelRu } from '$shared/regions';
  import { formatRoundsRu, formatSecondsOnly } from '../i18n/format';
  import { fallbackNote, styleSuffix } from '../lib/play-style';
  import { RU } from '../i18n/ru';
  import type { LobbyAvatars } from '../lib/lobby-avatars.svelte';
  import OffstageGestures from './OffstageGestures.svelte';
  import StagePager from './StagePager.svelte';
  import StageLoading from './StageLoading.svelte';
  import LobbyGestures from './LobbyGestures.svelte';
  import LobbyPerformer from './LobbyPerformer.svelte';

  let {
    view,
    avatars,
    connected,
    onEdit,
    onOpenSettings,
    onAddBot,
    onOpenStatistics,
    starting,
    onStart,
    profileNotice,
    menu,
  }: {
    view: ClientViewState;
    avatars: LobbyAvatars;
    connected: boolean;
    onEdit: (event: MouseEvent, id: string, bot: boolean) => void;
    onOpenSettings: () => void;
    onAddBot: () => void;
    onOpenStatistics: (() => void) | undefined;
    starting: boolean;
    onStart: () => void;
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
  let scene: HTMLElement;
  let revealFocus = $state<{ id: string; nameplate: boolean } | null>(null);
  let actingBot = $state('');
  const human = defaultAvatar(false);
  const robot = defaultAvatar(true);
  const othersPerPage = 5;
  const stageBots = $derived(
    view.bots.map((bot, index, bots) => ({
      ...bot,
      slotLabel: bots.some((other) => other.id !== bot.id && other.name === bot.name)
        ? `ИИ №${index + 1} · ${bot.name}`
        : null,
      note:
        fallbackNote(bot, view.roundDurationSec) ??
        styleSuffix(bot, view.roundDurationSec).replace(/^ · /, ''),
      appearance: bot.avatar ?? robot,
      ai: true,
      isHost: false,
      available: bot.enabled,
    })),
  );
  const members = $derived([
    ...view.players.map((p) => ({
      ...p,
      slotLabel: null,
      note: p.mapsError,
      appearance: p.avatar ?? human,
      ai: false,
      available: p.connected,
    })),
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
  const botCount = $derived(view.bots.filter((b) => b.enabled).length);
  const hostName = $derived(view.players.find((player) => player.isHost)?.name ?? 'хоста');
  const mapTitle = $derived(`${MAP_LABELS_RU[view.map]} · ${getRegionLabelRu(view.region)}`);
  const gameFormat = $derived(
    `${formatRoundsRu(view.totalRounds)} · ${formatSecondsOnly(view.roundDurationSec)}`,
  );
  const blocked = $derived(view.startBlockedReasons[0]);
  const uid = $props.id();
  const formatId = `${uid}-format`;
  const canChooseActor = $derived(view.viewerIsHost && view.bots.length > 0);
  const canAddBot = $derived(view.viewerIsHost && view.bots.length < MAX_BOTS);
  let addingAfter = $state<string[] | null>(null);

  function addBot(): void {
    addingAfter = view.bots.map((bot) => bot.id);
    onAddBot();
  }

  $effect(() => {
    if (!connected || !view.viewerIsHost) {
      addingAfter = null;
      return;
    }
    if (!addingAfter) return;
    const added = view.bots.find((bot) => !addingAfter?.includes(bot.id));
    if (!added) return;
    const index = others.findIndex((member) => member.id === added.id);
    page = Math.floor(index / othersPerPage);
    if (!canAddBot) reveal(index, true);
    addingAfter = null;
  });
  const actor = $derived(view.viewerIsHost ? view.bots.find((b) => b.id === actingBot) : undefined);

  function reveal(index: number, nameplate = false): void {
    const member = others[index];
    if (!member) return;
    revealFocus = { id: member.id, nameplate };
    page = Math.floor(index / othersPerPage);
  }
  $effect(() => {
    if (!revealFocus || covered) return;
    const index = visible.findIndex((member) => member.id === revealFocus?.id);
    const performer = scene.querySelectorAll('article')[index];
    const selector = revealFocus.nameplate ? '.nameplate' : '.figure button';
    performer?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    revealFocus = null;
  });

  function selectActor(id: string): void {
    actingBot = id;
    const index = others.findIndex((p) => p.id === id);
    if (index >= 0) page = Math.floor(index / othersPerPage);
  }
</script>

<section bind:this={scene} class="scene" aria-label="Сцена лобби">
  <header inert={covered}>
    <h1>{RU.appName}</h1>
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
        <button
          type="button"
          class="btn icon"
          aria-haspopup="dialog"
          aria-label="Статистика"
          title="Статистика"
          onclick={onOpenStatistics}><ChartNoAxesCombined size={18} aria-hidden="true" /></button
        >
      {/if}
      <small class="room-meta" title="Версия игры">v{import.meta.env.APP_VERSION}</small>
    </div>
  </header>
  <div class="lineup">
    <div inert={covered}>
      {#each visible as p, i (p.id)}
        <LobbyPerformer
          member={p}
          position={i}
          count={visible.length}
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
    <StageLoading onCover={(value: boolean) => (covered = value)} />
    <div class="profile-notice" inert={covered}>
      {@render profileNotice()}
    </div>
  </div>
  <footer class="deck" inert={covered}>
    {#if view.viewerIsHost && blocked}
      <p class="start-blocked" role="status">{blocked}</p>
    {/if}
    {#if canAddBot || canChooseActor}
      <div class="stage-tools">
        {#if canAddBot}
          <button type="button" class="btn" disabled={!connected} onclick={addBot}
            ><Plus size={17} aria-hidden="true" />Добавить ИИ</button
          >
        {/if}
        {#if canChooseActor}
          <select
            class="field-select actor"
            aria-label="Жесты персонажа"
            value={actor?.id ?? ''}
            onchange={(e) => {
              selectActor(e.currentTarget.value);
            }}
          >
            <option value="">Мой персонаж</option>
            {#each stageBots as b (b.id)}
              <option value={b.id}>{b.slotLabel ?? `ИИ · ${b.name}`}</option>
            {/each}
          </select>
        {/if}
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
          ><strong title={mapTitle}>{mapTitle}</strong><small>{gameFormat}</small></span
        >
      </button>
      {#if view.viewerIsHost}
        <button
          type="button"
          class="launch btn btn-primary"
          disabled={!connected || starting || !!blocked}
          onclick={onStart}
        >
          <Play size={17} aria-hidden="true" />{starting
            ? RU.lobby.preparingFirstRound
            : RU.lobby.startBtn}
        </button>
      {:else}
        <span class="waiting" role="status"
          >Ждём хоста<span class="sr-only"> · {hostName}</span></span
        >
      {/if}
    </div>
  </footer>
  <p class="room-meta count" inert={covered}>
    Игроки {view.players.length}/{MAX_HUMANS} · ИИ {botCount}
  </p>
</section>

<style>
  .scene {
    isolation: isolate;
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    color: var(--paper);
    background: var(--orbit-night) url('/orbit-stage/lunar-drift.webp') center 55% / cover no-repeat;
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
  .utilities {
    position: relative;
    flex: none;
  }
  h1 {
    flex: none;
    margin: 0;
    font: italic 850 clamp(1.15rem, 4vw, 2.25rem)/1.1 var(--font-display);
    letter-spacing: -0.06em;
  }
  .room-meta {
    color: var(--paper-dim);
    font-size: var(--text-xs);
    white-space: nowrap;
  }
  .utilities small {
    position: absolute;
    inset: calc(100% + var(--sp-1)) 0 auto auto;
    font-size: 0.75rem;
    line-height: 1;
  }
  .count {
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
  .icon {
    width: var(--control-h);
    padding-inline: 0;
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
  .deck {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: end;
    gap: var(--sp-2);
    background: linear-gradient(transparent, var(--orbit-scrim));
  }
  .stage-tools {
    grid-column: 1;
    justify-content: space-between;
  }
  .gesture-strip {
    grid-column: 2;
  }
  .stage-tools .btn {
    flex: none;
  }
  .actor {
    margin-inline-start: auto;
    width: 11rem;
    min-width: 0;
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
  .match-settings small,
  .waiting {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  .waiting {
    padding-inline: var(--sp-2);
    white-space: nowrap;
  }
  .start-blocked {
    grid-column: 1 / -1;
    margin: 0;
    color: var(--signal);
    font-size: var(--text-xs);
    text-align: end;
  }
  @media (max-width: 950px) {
    .deck {
      grid-template-columns: minmax(0, 1fr);
    }
    .stage-tools,
    .gesture-strip,
    .match-actions {
      grid-column: 1;
    }
    .stage-tools,
    .gesture-strip {
      justify-self: center;
      max-width: 100%;
    }
    .gesture-strip {
      width: min(100%, 380px);
    }
  }
  @media (max-width: 700px) {
    .deck .btn,
    .actor {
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
      padding-inline-end: 4rem;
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
      grid-template-columns: minmax(0, 1fr) minmax(216px, 40%);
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
    .actor,
    .match-settings {
      flex: 1;
    }
    .match-settings {
      gap: var(--sp-1);
    }
  }
</style>
