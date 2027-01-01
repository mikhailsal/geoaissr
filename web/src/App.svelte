<script lang="ts">
  import { accountText, shellText } from './i18n/shell';
  import { accountRoomId } from './lib/account-room';
  function profileLogout() {
    if (!accountRoomId()) {
      store.logout();
      return;
    }
    void fetch('/api/account/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }).then((response) => {
      if (response.ok) location.replace('/');
    });
  }
  import { onDestroy, onMount, setContext, type Snippet } from 'svelte';
  import type { ParticipantColorId } from '$shared/colors';
  import {
    type ClientViewState,
    type ConfirmedReaders,
    type LobbySettingsPatch,
  } from '$shared/protocol';
  import { useAccount } from './accounts/context';
  import Settings from './accounts/Settings.svelte';
  import RoomPending from './components/RoomPending.svelte';
  import ProfileModal from './components/ProfileModal.svelte';
  import ProfileEditor from './components/ProfileEditor.svelte';
  import StatusBanner from './components/StatusBanner.svelte';
  import GameAudio from './components/GameAudio.svelte';
  import { audioPlayer } from './lib/audio-settings.svelte';
  import { trackFinalEntry } from './lib/final-entry.svelte';
  import { lockedMountKey, type Opening } from './lib/opening-view';
  import { GameStore } from './lib/game-store.svelte';
  import { roundCount } from './lib/round-count.svelte';
  import type { MapSize } from './lib/round-map-size';
  import Final from './screens/Final.svelte';
  import Join from './screens/Join.svelte';
  import Lobby from './screens/Lobby.svelte';
  import Round from './screens/Round.svelte';
  import RoundResults from './screens/RoundResults.svelte';

  let {
    retainedPano = null,
    roomActions,
    roomBack,
  }: {
    retainedPano?: string | null;
    roomBack?: Snippet;
    roomActions?: Snippet<[dismiss?: () => void, view?: ClientViewState | null]>;
  } = $props();
  const store = new GameStore(() => {
    audioPlayer.cue('locked');
  });
  setContext(lockedMountKey, store.lockedMount);
  const session = useAccount();
  let roundSettings = $state<{ show(): void; isOpen(): boolean }>();
  let hudHeight = $state(0);
  let pinnedMapSize = $state<MapSize | null>(null);
  let lobby = $state<{ openProfile: (event: MouseEvent) => void }>();
  let afterProfileSave: (() => void) | undefined;

  function openProfile(e: MouseEvent): void {
    audioPlayer.cue('click');
    profileDialog.open(e.currentTarget as HTMLElement);
    store.profile.error = null;
  }

  function closeProfile(): void {
    audioPlayer.cue('click');
    profileDialog.close();
  }

  let wasPending = false;
  $effect(() => {
    if (wasPending && !store.profile.pending) {
      if (!store.profile.error) (afterProfileSave ?? closeProfile)();
      afterProfileSave = undefined;
    }
    wasPending = store.profile.pending;
  });
  onMount(() => {
    store.connect();
  });
  onDestroy(store.destroy.bind(store));
  const view = $derived(store.view);
  const hasProfile = $derived(store.joined && view !== null);
  const inGamePhase = $derived(hasProfile && store.authState !== 'error');
  const profileDialog = trackFinalEntry(() => (inGamePhase ? view : null));
  const checkingRoom = $derived(roomActions && store.authState === 'checking');
  const unreachable = $derived(Boolean(roomActions) && store.authError === 'unreachable');
  const pending = $derived(
    !view && (store.authState === 'error' ? unreachable : store.joined || checkingRoom),
  );
  export function livePanoKey(): string | null {
    if (!inGamePhase || !view || (view.phase !== 'ROUND_LOADING' && view.phase !== 'ROUND_ACTIVE'))
      return null;
    const id =
      view.active?.panoId ??
      view.loading?.panoId ??
      view.active?.nmpzFrame?.url ??
      view.loading?.nmpzFrame?.url;
    return id ? `${view.matchId}:${view.roundNumber}:${id}` : null;
  }
  const roundRemainingMs = $derived(view?.active ? store.remainingMs(view.active.endsAt) : 0);
  const count = roundCount(
    () => view,
    () => store.serverNow(),
  );

  const handleRetryConnect = (): void => {
    store.retryConnect();
  };
  const handleJoin = (nick: string, color: ParticipantColorId): void => {
    if (!store.joined && store.authState === 'ready') store.profile.join(nick, color);
  };
  const handleUpdateLobby = (patch: LobbySettingsPatch): void => {
    if (patch.roundDurationSec !== undefined && patch.roundDurationSec !== view?.roundDurationSec) {
      audioPlayer.cue('tick');
    }
    store.updateLobby(patch);
  };
  const handleReleaseGuestSeat = (playerId: string): void => {
    store.releaseGuestSeat(playerId);
  };
  const handleConfirmQuotaReset = (): void => {
    store.confirmQuotaReset();
  };
  const handleStartMatch = (confirmedReaders?: ConfirmedReaders): void => {
    store.startMatch(confirmedReaders);
  };
  const handleEndMatch = (): void => {
    store.endMatch();
  };
  const handleOpening = (opening: Opening): void => {
    store.sendOpening(opening);
  };
  const handlePanoLoaded = (roundNumber: number, counted: boolean): void => {
    store.sendPanoLoaded(roundNumber, counted);
  };
  const handleGuessMapLoaded = (): void => {
    store.sendMapLoaded('guess');
  };
  const handleResultsMapLoaded = (): void => {
    store.sendMapLoaded('results');
  };
  const handleClientError = (
    source: 'maps_js' | 'pano' | 'map',
    code: string,
    message: string,
  ): void => {
    store.reportClientError(source, code, message);
  };
  const handleSetPin = (roundNumber: number, lat: number, lng: number): void => {
    if (view?.phase === 'ROUND_ACTIVE' && !view.viewerIsSpectator && !view.active?.myConfirmed) {
      audioPlayer.cue('pin');
    }
    store.setPin(roundNumber, lat, lng);
  };
  const handleSubmitGuess = (roundNumber: number, lat: number, lng: number): void => {
    store.submitGuess(roundNumber, lat, lng);
  };
  const handleRetryRound = (gen: number): void => {
    store.retryRound(gen);
  };
  const handleNextRound = (rn: number, force: boolean): void => {
    store.nextRound(rn, force);
  };
  const handleReadyNext = (rn: number, matchId: string): void => {
    store.readyNext(rn, matchId);
  };
  const handlePlayAgain = (gen: number): void => {
    store.playAgain(gen);
  };
</script>

{#snippet gameActions(dismiss?: () => void)}
  {@render roomActions?.(dismiss, view)}
{/snippet}

<GameAudio
  {view}
  now={store.serverNow()}
  connected={store.joined && store.authState === 'ready' && store.connectionState === 'connected'}
/>

{#snippet profileNotice()}
  {#if store.showCodeNotice}
    <div class="save-code-notice panel" role="status">
      <p>
        <strong>{accountText.created}</strong>
        {accountText.keepCode}
      </p>
      <button
        class="btn"
        onclick={(event) => {
          if (lobby) lobby.openProfile(event);
          else openProfile(event);
        }}>{accountText.showCode}</button
      ><button
        class="btn"
        onclick={() => {
          store.showCodeNotice = false;
          if (view?.phase === 'LOBBY') window.scrollTo(0, 0);
        }}>{shellText.gotIt}</button
      >
    </div>
  {/if}
{/snippet}

{#snippet statusBanner(current: ClientViewState)}
  <div
    class="global-banner"
    class:lobby-status={current.phase === 'LOBBY'}
    class:round-status={roomActions &&
      (current.phase === 'ROUND_LOADING' || current.phase === 'ROUND_ACTIVE')}
    style:--hud-height={`${hudHeight}px`}
  >
    <StatusBanner
      connectionState={store.connectionState}
      reconnectAttempt={store.reconnectAttempt}
      backOnline={store.backOnline}
      hostConnected={current.hostConnected}
      hostHasJoined={current.players.some((player) => player.isHost)}
      tunnelChanged={current.tunnel.changedSinceStart}
      onRetryConnect={handleRetryConnect}
    />
    {#if current.phase === 'FINAL' && store.botActionError}
      <p class="wins-warning panel" role="alert">{store.botActionError}</p>
    {/if}
    {#if current.winsWarning}
      <p class="wins-warning panel" role="alert">{current.winsWarning}</p>
    {/if}
  </div>
{/snippet}

{#if roomActions && !inGamePhase && !pending}
  <div class="room-bar panel">{@render gameActions()}</div>
{/if}

<div class="app-shell">
  {#if hasProfile && !inGamePhase}<button type="button" class="btn owner-menu" onclick={openProfile}
      >{shellText.profile}</button
    >{/if}
  {#if inGamePhase && view && view.phase !== 'LOBBY'}
    {@render profileNotice()}
    {@render statusBanner(view)}
  {/if}

  {#if retainedPano !== null && retainedPano !== livePanoKey()}
    <!-- Do not construct the next map or panorama behind the room directory. -->
  {:else if pending}
    <RoomPending
      {roomBack}
      failed={unreachable || store.connectionState === 'offline_failed'}
      onRetry={handleRetryConnect}
    />
  {:else if !inGamePhase || !view}
    <Join
      role={store.role}
      authState={store.authState}
      authError={store.authError}
      fakeMode={store.fakeMode}
      challenge={store.profile.challenge}
      onAccept={(challenge: string) => {
        store.profile.confirm(challenge);
      }}
      joinPending={store.profile.joinPending}
      joinError={store.profile.joinError}
      savedProfile={store.profile.saved}
      sessionActive={hasProfile}
      onLogout={profileLogout}
      onRetry={handleRetryConnect}
      onLogin={(code: string) => {
        store.login(code);
      }}
      canRegister={store.profile.canRegister}
      onNewProfile={() => {
        store.profile.registerNew();
      }}
      onCodeLogin={() => {
        store.useCodeLogin();
      }}
      onJoin={handleJoin}
    />
  {:else if view.phase === 'LOBBY'}
    <Lobby
      bind:this={lobby}
      {statusBanner}
      roomActions={roomActions ? gameActions : undefined}
      view={store.lobbyView(view)}
      profileNotice={store.showCodeNotice ? profileNotice : undefined}
      avatars={store.avatars}
      returning={store.returningToLobby}
      connected={store.connectionState === 'connected'}
      onResetBotWins={(id: string) => {
        store.resetBotWins(id);
      }}
      starting={store.startMatchPending}
      startError={store.startMatchError}
      profileToken={accountRoomId() ? 'session' : store.profile.saved?.profileToken}
      checkingVisionBotIds={store.checkingVisionBotIds}
      visionToastByBot={store.visionToastByBot}
      onUpdateLobby={handleUpdateLobby}
      onGhost={store.changeGhost.bind(store)}
      onManageBot={store.manageBot.bind(store)}
      botPending={store.botActionPending}
      botError={store.botActionError}
      onDismissBotError={() => {
        store.botActionError = null;
      }}
      onReleaseGuestSeat={handleReleaseGuestSeat}
      onUpdateBot={store.updateBot.bind(store)}
      onApplyBotPreset={store.applyBotPreset.bind(store)}
      onCheckBotVision={store.checkBotVision.bind(store)}
      onConfirmQuotaReset={handleConfirmQuotaReset}
      onStartMatch={handleStartMatch}
      readyAction={store.resultsAction}
      onReady={() => {
        if (store.connectionState === 'connected')
          store.lobbyReady(view.gen, !view.lobbyReadyIds?.includes(view.viewerId));
      }}
    >
      {#snippet profile(close: () => void)}
        {@const me = view.players.find((player) => player.id === view.viewerId)}
        {#if me}<ProfileEditor
            name={me.name}
            color={me.preferredColor ?? me.color}
            profileToken={store.profile.saved?.profileToken}
            pending={store.profile.pending}
            error={store.profile.error}
            onSave={(nick: string, color: ParticipantColorId) => {
              afterProfileSave = close;
              store.profile.update(nick, color);
            }}
            onLogout={() => {
              close();
              profileLogout();
            }}
          />{/if}
      {/snippet}
    </Lobby>
  {:else if view.phase === 'ROUND_LOADING' || view.phase === 'ROUND_ACTIVE'}
    {#if session?.account}
      <Settings
        bind:this={roundSettings}
        account={session.account}
        player={view.players.find((p) => p.id === view.viewerId)}
        compact
        dialogOnly
        editable={false}
      />
    {/if}
    <Round
      roomActions={roomActions ? gameActions : undefined}
      bind:hudHeight
      {view}
      closing={view.phase === 'ROUND_ACTIVE' && store.closingRoundGen === view.gen}
      onEditProfile={(event: MouseEvent) => {
        if (roundSettings) roundSettings.show();
        else openProfile(event);
      }}
      browserMapsKey={store.browserMapsKey}
      localPin={store.localPin}
      submittingGuess={store.submittingGuess}
      offlinePinWarning={store.offlinePinWarning}
      mapsJsFatalError={store.mapsJsFatalError}
      remainingMs={roundRemainingMs}
      blinkRemainingMs={view.active?.blinkEndsAt === undefined
        ? null
        : store.remainingMs(view.active.blinkEndsAt)}
      countdownSeconds={count.numeral}
      shutterHeld={count.held}
      bind:pinnedMapSize
      onViewRendered={retainedPano || profileDialog.editing || roundSettings?.isOpen()
        ? undefined
        : handleOpening}
      onPanoLoaded={handlePanoLoaded}
      onMapLoaded={handleGuessMapLoaded}
      onClientError={handleClientError}
      onSetPin={handleSetPin}
      onSubmitGuess={handleSubmitGuess}
      onRetryRound={handleRetryRound}
      onEndMatch={handleEndMatch}
    />
  {:else if view.phase === 'ROUND_RESULTS'}
    <RoundResults
      profileToken={accountRoomId() ? 'session' : store.profile.saved?.profileToken}
      roomActions={roomActions ? gameActions : undefined}
      {view}
      connected={store.connectionState === 'connected'}
      actionState={store.resultsAction}
      onEditProfile={openProfile}
      browserMapsKey={store.browserMapsKey}
      loadBotCard={store.loadFinalBotCard.bind(store, view.gen)}
      onJournalToggle={() => {
        audioPlayer.cue('click');
      }}
      onNextRound={handleNextRound}
      onReady={handleReadyNext}
      onEndMatch={handleEndMatch}
      onMapLoaded={handleResultsMapLoaded}
      onClientError={handleClientError}
    />
  {:else}
    {#key view.gen}
      <Final
        roomActions={roomActions ? gameActions : undefined}
        profileToken={accountRoomId() ? 'session' : store.profile.saved?.profileToken}
        {view}
        connected={store.connectionState === 'connected'}
        actionState={store.resultsAction}
        onPlayAgain={handlePlayAgain}
        loadBotCard={store.loadFinalBotCard.bind(store, view.gen)}
        onEditProfile={openProfile}
        onResetBotWins={(id: string) => {
          store.resetBotWins(id);
        }}
      />
    {/key}
  {/if}
</div>

{#if profileDialog.editing && view}
  {@const me = view.players.find((p) => p.id === view.viewerId)}
  {#if me}<ProfileModal
      name={me.name}
      color={me.preferredColor ?? me.color}
      profileToken={store.profile.saved?.profileToken}
      editable={inGamePhase && (view.phase === 'LOBBY' || view.phase === 'FINAL')}
      onLogout={() => {
        profileDialog.close(false);
        profileLogout();
      }}
      pending={store.profile.pending}
      error={store.profile.error}
      onSave={(nick: string, color: ParticipantColorId) => {
        store.profile.update(nick, color);
      }}
      onClose={closeProfile}
    />{/if}
{/if}

<style>
  .room-bar {
    position: relative;
    z-index: 90;
    width: fit-content;
    max-width: 100%;
    padding: var(--sp-2);
  }
  .room-bar :global(nav) {
    display: flex;
    flex-wrap: wrap;
  }
  .owner-menu {
    margin: var(--sp-3);
  }
  .save-code-notice {
    width: min(560px, calc(100% - 2rem));
    margin: var(--sp-3) auto;
    padding: var(--sp-3);
  }
  .app-shell {
    min-height: 100dvh;
    position: relative;
  }
  .global-banner {
    position: fixed;
    top: var(--sp-2);
    left: 50%;
    transform: translateX(-50%);
    z-index: 80;
    width: min(560px, calc(100vw - 2rem));
    pointer-events: none;
  }

  /* Clear both rows of the HUD and stay above the mobile map unless the menu is open. */
  .round-status {
    top: calc(var(--hud-height) + 2 * var(--sp-3));
  }
  .lobby-status {
    position: static;
    transform: none;
    margin-inline: auto;
  }
  .app-shell:has(:global(.menu-popover)) .round-status {
    z-index: 27;
  }

  .global-banner :global(button) {
    pointer-events: auto;
  }

  .wins-warning {
    margin: 0;
    padding: var(--sp-2) var(--sp-3);
    color: var(--signal);
  }
</style>
