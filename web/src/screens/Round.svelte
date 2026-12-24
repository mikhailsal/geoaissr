<script lang="ts">
  import type { Snippet } from 'svelte';
  import { spectatorLabel } from '../lib/match-goal';
  import type { ClientViewState } from '$shared/protocol';
  import GuessMap from '../components/GuessMap.svelte';
  import HostMenu from '../components/HostMenu.svelte';
  import CompassTape from '../components/CompassTape.svelte';
  import type { Opening } from '../lib/opening-view';
  import RoundCamera from '../components/RoundCamera.svelte';
  import PlayerList from '../components/PlayerList.svelte';
  import RoundChip from '../components/RoundChip.svelte';
  import RoundMapDock from '../components/RoundMapDock.svelte';
  import RoundShutter from '../components/RoundShutter.svelte';
  import TimerRing from '../components/TimerRing.svelte';
  import VersionMeter from '../components/VersionMeter.svelte';
  import { RU } from '../i18n/ru';
  import { frameMeter } from '../lib/orbit/frame-meter.svelte';
  import type { MapSize } from '../lib/round-map-size';

  interface Props {
    hudHeight?: number;
    roomActions?: Snippet<[dismiss?: () => void]>;
    onEditProfile: (event: MouseEvent) => void;
    view: ClientViewState;
    browserMapsKey: string | null;
    localPin: { roundNumber: number; lat: number; lng: number } | null;
    submittingGuess: boolean;
    offlinePinWarning: boolean;
    mapsJsFatalError: string | null;
    remainingMs: number;
    blinkRemainingMs: number | null;
    countdownSeconds: number | null;
    /** The round has arrived and the shutter still shows the 0 of the count. */
    shutterHeld: boolean;
    /** The round is over and the results are on their way: the last frame stays, the map goes. */
    closing?: boolean;
    pinnedMapSize: MapSize | null;
    onViewRendered?: (opening: Opening) => void;
    onPanoLoaded: (roundNumber: number, countedLoad: boolean) => void;
    onMapLoaded: () => void;
    onClientError: (source: 'maps_js' | 'pano' | 'map', code: string, message: string) => void;
    onSetPin: (roundNumber: number, lat: number, lng: number) => void;
    onSubmitGuess: (roundNumber: number, lat: number, lng: number) => void;
    onRetryRound: (gen: number) => void;
    onEndMatch: () => void;
  }

  let {
    hudHeight = $bindable(0),
    roomActions,
    onEditProfile,
    view,
    browserMapsKey,
    localPin,
    submittingGuess,
    offlinePinWarning,
    mapsJsFatalError,
    remainingMs,
    blinkRemainingMs,
    countdownSeconds,
    shutterHeld,
    closing = false,
    pinnedMapSize = $bindable(),
    onViewRendered,
    onPanoLoaded,
    onMapLoaded,
    onClientError,
    onSetPin,
    onSubmitGuess,
    onRetryRound,
    onEndMatch,
  }: Props = $props();

  const cameraKey = $derived(`${view.matchId}:${view.gen}:${view.roundNumber}:${view.viewerId}`);
  const replaySpectator = $derived(view.map === 'dejavu' && view.viewerIsSpectator);
  let camera = $state<{ key: string; heading: number }>();
  let lastVisible = $state<{ key: string; heading: number }>();
  let mobileMapOpen = $state(false);

  const myColor = $derived(view.players.find((p) => p.id === view.viewerId)?.color ?? 'p-1');
  // An expired Blink snapshot omits the camera. Never fall back to a preload for it.
  const scene = $derived(view.active ?? view.loading);
  const nmpzFrame = $derived(scene?.nmpzFrame);
  const panoId = $derived(view.nmpz ? '' : (scene?.panoId ?? ''));

  const currentPin = $derived(
    localPin && localPin.roundNumber === view.roundNumber
      ? { lat: localPin.lat, lng: localPin.lng }
      : null,
  );
  const anyBotThinking = $derived(
    view.active?.botProgress.some((b) => b.status === 'thinking') ?? false,
  );
  const blinkEndsAt = $derived(view.active?.blinkEndsAt);
  let expiredRound = $state<string>();
  const blinkExpired = $derived(
    blinkEndsAt !== undefined &&
      ((!panoId && !nmpzFrame) || blinkRemainingMs === 0 || expiredRound === cameraKey),
  );
  // Close between clock ticks and never reopen on a backwards clock correction.
  $effect(() => {
    if (blinkEndsAt === undefined) return;
    const key = cameraKey;
    if (blinkExpired) {
      expiredRound = key;
      return;
    }
    if (blinkRemainingMs === null) return;
    const timer = window.setTimeout(() => {
      expiredRound = key;
    }, blinkRemainingMs);
    return () => {
      window.clearTimeout(timer);
    };
  });
  const timerSubLabel = $derived(
    view.active?.allHumansConfirmed && anyBotThinking
      ? RU.round.allHumansAnsweredAiThinking
      : blinkRemainingMs !== null && !blinkExpired
        ? RU.round.blinkTimer(Math.ceil(Math.min(blinkRemainingMs, remainingMs) / 1000))
        : undefined,
  );
  const playing = $derived(view.phase === 'ROUND_ACTIVE' && !!view.active);
  const heading = $derived(camera?.key === cameraKey ? camera.heading : null);
  const liveHeading = $derived(
    nmpzFrame ? (scene?.opening?.heading ?? nmpzFrame.heading) : heading,
  );
  const compass = $derived(
    blinkEndsAt === undefined
      ? (liveHeading ?? 0)
      : lastVisible?.key === cameraKey
        ? lastVisible.heading
        : null,
  );

  function setHeading(degrees: number | null): void {
    if (degrees !== null) camera = { key: cameraKey, heading: degrees };
  }

  const loading = $derived(view.phase === 'ROUND_LOADING' ? view.loading : null);
  // Even a one-second Blink round needs the whole window for looking and placing pins.
  const covered = $derived(!!loading || (shutterHeld && blinkEndsAt === undefined));
  const sceneCovered = $derived(covered || mobileMapOpen);

  // Track whether a frame is needed, not each turn. A provider animating in rAF
  // can update the pending bearing without cancelling and starving that frame.
  const needsCompassFrame = $derived(
    playing &&
      !sceneCovered &&
      blinkEndsAt !== undefined &&
      !blinkExpired &&
      liveHeading !== null &&
      liveHeading !== compass,
  );
  $effect(() => {
    if (!needsCompassFrame) return;
    const key = cameraKey;
    const frame = requestAnimationFrame(() => {
      // Blink displays this same frame-committed reading before and after cutoff.
      if (liveHeading !== null) lastVisible = { key, heading: liveHeading };
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  });

  // Reserve the last second for Street View to render the restored starting view.
  const preloadAllowed = $derived(
    !!loading && !loading.prepError && (countdownSeconds === null || countdownSeconds > 1),
  );

  const canRecord = $derived(
    playing &&
      !closing &&
      !view.viewerIsSpectator &&
      (view.fakeMode || !!nmpzFrame || !mapsJsFatalError),
  );

  function submitCurrentPin(): void {
    if (view.phase !== 'ROUND_ACTIVE' || !view.active) return;
    if (view.viewerIsSpectator || view.active.myConfirmed || !currentPin || submittingGuess) return;
    onSubmitGuess(view.roundNumber, currentPin.lat, currentPin.lng);
  }
</script>

<main class="round-stage" style:--hud-height={`${hudHeight}px`}>
  {#if replaySpectator || blinkExpired}
    {#if playing && !closing}
      <div class="memory" role="status">
        <p class="display-title">
          {replaySpectator ? RU.round.spectatorFinalRound : RU.round.blinkExpired}
        </p>
      </div>
    {/if}
  {:else if nmpzFrame || panoId}
    {#key `${cameraKey}:${nmpzFrame?.url ?? panoId}`}
      <RoundCamera
        {view}
        {browserMapsKey}
        covered={sceneCovered}
        {preloadAllowed}
        {onPanoLoaded}
        onViewRendered={canRecord ? onViewRendered : undefined}
        bind:heading={() => heading, setHeading}
        {onClientError}
      />
    {/key}
  {/if}

  <!-- Before the round starts the shutter names the round; only the menu stays on top of it. -->
  <header class="hud-top" bind:clientHeight={hudHeight} inert={mobileMapOpen}>
    <div class="hud-chip">
      {#if playing}
        <RoundChip
          roundNumber={view.roundNumber}
          totalRounds={view.totalRounds}
          growth={view}
          goal={view}
        />
      {/if}
    </div>

    <div class="hud-center" class:blink={blinkEndsAt !== undefined}>
      {#if playing}
        {#if !replaySpectator && compass !== null}<CompassTape heading={compass} />{/if}
        <TimerRing
          {remainingMs}
          totalMs={view.roundDurationSec * 1000}
          subLabel={timerSubLabel}
          ghostPush={view.active?.ghostPushAt !== undefined}
          danger={remainingMs <= 10_000}
        />
      {/if}
    </div>

    <HostMenu
      {roomActions}
      collapsed
      onOpenProfile={onEditProfile}
      fakeMode={view.fakeMode}
      viewerIsHost={view.viewerIsHost}
      phase={view.phase}
      inviteUrl={view.tunnel.inviteUrl}
      roundNumber={view.roundNumber}
      totalRounds={view.totalRounds}
      goal={view}
      endLocked={closing}
      {onEndMatch}
    />
  </header>

  <div
    class="hud-left"
    class:metered={frameMeter.enabled}
    class:crowded={view.players.length + (view.active?.botProgress.length ?? 0) > 6}
    inert={mobileMapOpen}
  >
    {#if frameMeter.enabled}<div class="panel round-meter"><VersionMeter /></div>{/if}
    {#if view.phase === 'ROUND_ACTIVE' && view.active}
      <PlayerList
        players={view.players}
        botProgress={view.active.botProgress}
        damage={view.damage}
        startingHealth={view.startingHealth}
      />
    {/if}
  </div>

  {#if mapsJsFatalError}
    <div class="fatal-maps panel" role="alert">{mapsJsFatalError}</div>
  {/if}

  {#if closing}
    <p class="closing panel" role="status">{RU.round.loadingResults}</p>
  {:else if !replaySpectator && view.phase === 'ROUND_ACTIVE' && view.active}
    {@const active = view.active}
    <RoundMapDock
      bind:pinnedSize={pinnedMapSize}
      bind:mobileMapOpen
      {covered}
      onSubmitGuess={submitCurrentPin}
    >
      <GuessMap
        fakeMode={view.fakeMode}
        {browserMapsKey}
        roundNumber={view.roundNumber}
        playerColor={myColor}
        pin={currentPin}
        locked={view.viewerIsSpectator || active.myConfirmed}
        onPick={(lat: number, lng: number) => {
          onSetPin(view.roundNumber, lat, lng);
        }}
        {onMapLoaded}
        {onClientError}
      />

      {#snippet answer()}
        <div class="answer-bar">
          {#if view.viewerIsSpectator}
            <p class="status-text" role="status">
              {spectatorLabel(view)}
            </p>
          {:else if active.myConfirmed}
            <p class="status-text accepted" role="status">
              {RU.round.answerAccepted(active.confirmedCount, active.playingHumanCount)}
            </p>
          {:else}
            <p class="status-text" class:warn={offlinePinWarning} role="status">
              {#if offlinePinWarning}
                {RU.round.offlineNoChanges}
              {:else if currentPin}
                {RU.round.pinSaved}
              {:else}
                {RU.round.placePinPrompt}
              {/if}
            </p>
            <button
              type="button"
              class="btn btn-primary guess-btn"
              disabled={!currentPin || submittingGuess}
              onclick={submitCurrentPin}
            >
              {submittingGuess ? RU.round.submittingBtn : RU.round.guessBtn}
            </button>
          {/if}
        </div>
      {/snippet}
    </RoundMapDock>
  {/if}

  {#if covered}
    <RoundShutter {view} {countdownSeconds} {onRetryRound} {onEndMatch} />
  {/if}
</main>

<style>
  .round-stage {
    position: relative;
    width: 100%;
    height: 100dvh;
    overflow: hidden;
    background-color: var(--asphalt-900);
  }
  /* The compass and the timer stay on the centre line of the screen, whatever stands beside. */
  .hud-top {
    position: absolute;
    top: var(--sp-3);
    left: var(--sp-3);
    right: var(--sp-3);
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: start;
    gap: var(--sp-2);
    pointer-events: none;
  }
  .hud-top > :global(*) > :global(*),
  .hud-top > :global(.host-menu-bar),
  .hud-left > :global(*) {
    pointer-events: auto;
  }
  /* The round HUD lies under the shutter (24), which uncovers it; the menu stays above. */
  .hud-chip,
  .hud-center {
    position: relative;
    z-index: 23;
  }
  .hud-top > :global(.host-menu-bar) {
    justify-self: end;
    z-index: 28;
  }
  .hud-chip {
    display: flex;
    min-width: 0;
  }
  .hud-center {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-2);
  }
  /* Reserve the compass row even on an expired reload with no known bearing. */
  .blink {
    display: grid;
    justify-items: center;
    grid-template-rows: 32px auto;
  }
  .blink > :global(.timer-pill) {
    grid-row: 2;
    min-width: 14rem;
  }
  .hud-left {
    position: absolute;
    left: var(--sp-3);
    top: calc(var(--sp-3) + var(--control-h) + var(--sp-2));
    display: grid;
    justify-items: start;
    gap: var(--sp-2);
    pointer-events: none;
  }
  .memory {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    text-align: center;
    pointer-events: none;
  }
  @media (min-width: 900px) {
    /* Leave the same space as the dock, including when a player pins it open. */
    .round-stage:has(:global(.map-dock)) .memory {
      left: var(--sp-8);
      right: 340px;
    }
    .round-stage:has(:global(.map-dock.expanded)) .memory {
      right: min(560px, 52vw);
    }
    .round-stage:has(:global(.map-dock.large)) .memory {
      right: min(760px, 68vw);
    }
  }
  .memory p {
    max-width: min(18ch, 72vw, 90%);
    font-size: clamp(var(--text-lg), 4vw, var(--text-2xl));
    line-height: 1.25;
    text-wrap: balance;
  }
  .closing {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    margin: 0;
    padding: var(--sp-4) var(--sp-6);
    background-color: var(--asphalt-900);
    z-index: 25;
  }
  .hud-left > :global(.rail) {
    position: relative;
    z-index: 23;
  }
  /* Once switched on, the frame meter is read through the whole match, the shutter included. */
  .round-meter {
    position: relative;
    z-index: 28;
    padding: 0 var(--sp-2);
  }
  .fatal-maps {
    position: absolute;
    top: 5rem;
    left: 50%;
    transform: translateX(-50%);
    padding: var(--sp-3) var(--sp-4);
    border-color: var(--signal);
    z-index: 40;
  }
  .answer-bar {
    padding: var(--sp-2) var(--sp-3);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
    border-top: 1px solid var(--line);
    background-color: var(--asphalt-900);
  }

  .status-text {
    margin: 0;
    font-size: 0.82rem;
    color: var(--paper-dim);
  }

  .status-text.accepted {
    color: var(--ok);
    font-weight: 600;
  }

  .status-text.warn {
    color: var(--signal);
  }

  .guess-btn {
    flex-shrink: 0;
  }

  @media (max-width: 599px) {
    .hud-top {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .hud-center {
      grid-row: 2;
      grid-column: 1 / -1;
    }
    /* Multiple columns of avatars or the frame meter need the width below the timer. */
    .hud-left.metered,
    .hud-left.crowded {
      top: calc(var(--hud-height) + 2 * var(--sp-3));
    }
  }
</style>
