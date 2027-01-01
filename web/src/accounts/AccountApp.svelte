<script lang="ts">
  import { roomText, shellText } from '../i18n/shell';
  import { onMount } from 'svelte';
  import type { ClientViewState } from '$shared/protocol';
  import LeaveWarning from './LeaveWarning.svelte';
  import { createDirectoryRefresh, returnToDirectory } from '../lib/account-room';
  import App from '../App.svelte';
  import Statistics from '../screens/Statistics.svelte';
  import { provideAccount } from './context';
  import { createSessionActivity, listenForInput } from './session';
  import Auth from './Auth.svelte';
  import PendingSignIn from './PendingSignIn.svelte';
  import MissingRoomNotice from './MissingRoomNotice.svelte';
  import Rooms from './Rooms.svelte';
  import { takeRoomDraft } from '../lib/room-name';
  import DirectoryHeader from './DirectoryHeader.svelte';
  import {
    api,
    captureTicket,
    describeError,
    RequestError,
    withSessionLock,
    type Account,
    type AccountSession,
    type Directory,
    type ExitRoom,
  } from './api';
  import './accounts.css';
  let roomNav = $state<HTMLElement>();
  let missingRoom = $state(false);
  let refreshError = $state('');
  function revealError(node: HTMLElement) {
    node.scrollIntoView({ block: 'nearest' });
  }
  // This history entry survives reloads without tagging fresh links or storing a challenge.
  let roomProfile = (history.state as { pendingRoomProfile?: string } | null)?.pendingRoomProfile;
  let ticket = $state(captureTicket());
  let pending = $state<{ account: Account; challenge: string } | null>(null);
  let account = $state<Account | null>(null),
    directory = $state<Directory | null>(null),
    archive = $state(false),
    playing = $state(false),
    loading = $state(true),
    error = $state('');
  const target = new URL(location.href).searchParams.get('room');
  let game = $state<{ livePanoKey: () => string | null }>();
  let retainedPano = $state<string | null>(null);
  function toggleDirectory(event: MouseEvent) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    const key = retainedPano ? null : game?.livePanoKey();
    if (!retainedPano && !key) return;
    // Keep the room URL for socket reconnects and the same provider for the return trip.
    event.preventDefault();
    if (retainedPano && account) takeRoomDraft(account.profileId);
    retainedPano = key ?? null;
    archive = false;
    if (retainedPano) void refresh();
  }
  function showDirectory(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
  // Polls supersede other directory reads, not the navigation awaiting a refresh.
  let directoryGeneration = 0;
  let navigation = $state(0);
  const activity = createSessionActivity(() => {
    void denied();
  });
  function hasRoomIntent() {
    return target && new URL(location.href).searchParams.get('room') === target;
  }
  function discardRoomIntent() {
    if (!target) return;
    roomProfile = undefined;
    const url = new URL(location.href);
    url.searchParams.delete('room');
    history.replaceState(null, '', url);
  }
  function finishPending(session: AccountSession, resumeRoom: boolean) {
    if (!resumeRoom) discardRoomIntent();
    return ready(session, !document.hidden);
  }
  function signedOut(discardRoom = !!account) {
    if (discardRoom) discardRoomIntent();
    activity.stop();
    navigation++;
    missingRoom = false;
    directoryGeneration++;
    loading = false;
    refreshError = '';
    pending = null;
    account = null;
    archive = false;
    directory = null;
    retainedPano = null;
    playing = false;
  }
  function restrict({ account: player, diagnosticsChallenge }: AccountSession) {
    signedOut();
    error = '';
    if (player && diagnosticsChallenge !== undefined) {
      if (hasRoomIntent()) {
        roomProfile = player.profileId;
        history.replaceState({ pendingRoomProfile: roomProfile }, '');
      }
      pending = { account: player, challenge: diagnosticsChallenge };
    }
  }
  async function denied() {
    // A 401 on renewal or room entry may race a switch to a pending profile
    // in another tab. Stop immediately, then recover only a verified challenge.
    signedOut();
    const nav = navigation;
    loading = true;
    try {
      const session = await api<AccountSession>('account/me');
      if (nav === navigation && session.diagnosticsChallenge !== undefined) restrict(session);
    } catch {
      // With an expired cookie /me also returns 401. Stay signed out.
    } finally {
      if (nav === navigation) loading = false;
    }
  }
  function stale() {
    retainedPano = null;
    playing = false;
    history.replaceState(null, '', '/');
    error = directory?.revokedRoom?.id === target ? '' : roomText.seatLost;
  }
  function failed(e: unknown) {
    if (e instanceof RequestError && e.status === 401) void denied();
    error = describeError(e);
  }
  const { refresh, poll: pollDirectory } = createDirectoryRefresh(async () => {
    if (!account) return;
    const seq = ++directoryGeneration;
    try {
      // A shared cookie can now refer to a pending session. Check it before
      // loading rooms so a directory denial can't mask the new identity.
      const session = await api<AccountSession>('account/me');
      if (seq !== directoryGeneration) return;
      if (!session.account || session.diagnosticsChallenge !== undefined) {
        restrict(session);
        return;
      }
      const data = await api<Directory>('rooms');
      if (seq !== directoryGeneration) return;
      refreshError = '';
      if (account.profileId !== session.account.profileId) {
        location.replace('/');
        return;
      }
      const lostSeat =
        playing && (data.activeRoomId !== target || !data.rooms.some((r) => r.id === target));
      // Mount the directory only on the new page, where it consumes the draft once.
      if (lostSeat && retainedPano) {
        returnToDirectory();
        return;
      }
      account = session.account;
      directory = data;
      if (lostSeat) stale();
    } catch (e) {
      if (seq !== directoryGeneration) return;
      if (e instanceof RequestError && e.status === 401) failed(e);
      else refreshError = describeError(e);
    }
  });
  provideAccount({
    endSession: activity.endSession,
    get account() {
      return account;
    },
    get hasRetainedPano() {
      return retainedPano !== null;
    },
    get directory() {
      return directory;
    },
    get onReturn() {
      return retainedPano && directory?.activeRoomId === target ? toggleDirectory : undefined;
    },
    refresh,
  });
  async function ready(session: AccountSession, restoreVisible = false) {
    const { account: a } = session;
    if (roomProfile && roomProfile !== a?.profileId) discardRoomIntent();
    if (!a || session.diagnosticsChallenge !== undefined) {
      restrict(session);
      return;
    }
    error = '';
    pending = null;
    activity.start();
    if (restoreVisible) void activity.renew();
    const nav = navigation;
    account = a;
    loading = true;
    try {
      if (hasRoomIntent()) {
        const result = await api<{ ok: boolean }>('rooms/join', {
          roomId: target,
          expectedProfileId: a.profileId,
        });
        if (nav !== navigation) return;
        if (!result.ok) throw new RequestError(409, roomText.joinFailed);
        playing = true;
      }
    } catch (e) {
      if (nav !== navigation) return;
      if (e instanceof RequestError && e.status === 412) {
        signedOut();
        loading = true;
        location.replace('/');
        return;
      }
      if (e instanceof RequestError && e.status === 401) {
        failed(e);
        return;
      }
      history.replaceState(null, '', '/');
      if (e instanceof RequestError && e.status === 404) missingRoom = true;
      else failed(e);
    }
    await refresh();
    if (nav === navigation) loading = false;
  }
  let visited = false;
  async function init(signal: AbortSignal) {
    visited = !document.hidden;
    const nav = navigation;
    async function restore() {
      const session = await api<AccountSession>('account/me', undefined, signal);
      if (nav === navigation) await ready(session, visited);
    }
    try {
      if (ticket) {
        if (roomProfile) discardRoomIntent();
        return;
      }
      // Serialize with other tabs where possible; the join also checks the profile on the server.
      if (roomProfile) await withSessionLock(signal, restore);
      else await restore();
    } catch (e) {
      if (nav !== navigation) return;
      if (!(e instanceof RequestError && e.status === 401)) failed(e);
    } finally {
      if (nav === navigation) loading = false;
    }
  }
  const exit: ExitRoom = async (action, roomId, options) => {
    if (action === 'close' && !window.confirm(roomText.confirmClose)) return;
    const nav = navigation;
    options?.onConfirmed?.();
    try {
      await api(`rooms/${action}`, { roomId });
      if (nav !== navigation) return;
      if (playing && roomId === target) {
        returnToDirectory();
        return;
      }
      await refresh();
    } catch (e) {
      if (nav === navigation) failed(e);
    }
  };
  onMount(() => {
    const initial = new AbortController();
    void init(initial.signal);
    const poll = () => {
      if (account && !loading && !document.hidden) void pollDirectory();
    };
    const timer = setInterval(poll, 4000);
    const removeInput = listenForInput(activity.renew);
    const visibility = () => {
      if (document.hidden) return;
      visited = true;
      void activity.renew();
      poll();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', activity.stop);
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener('pageshow', restore);
    const readHash = () => {
      const incoming = captureTicket();
      if (incoming) {
        // A plain link still belongs to this navigation until the join succeeds.
        // Never transfer an entered room or a pending profile's link to a ticket.
        signedOut(playing || !!roomProfile);
        ticket = incoming;
        error = '';
      }
    };
    window.addEventListener('hashchange', readHash);
    return () => {
      initial.abort();
      clearInterval(timer);
      activity.stop();
      removeInput();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', activity.stop);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('hashchange', readHash);
    };
  });
  const current = $derived(directory?.rooms.find((r) => r.id === target));
</script>

{#if playing && account && !loading}
  {#snippet roomBack(dismiss?: () => void)}
    <a
      href="/"
      class="btn"
      onclick={(event) => {
        toggleDirectory(event);
        if (retainedPano) dismiss?.();
      }}>{shellText.backToRooms}</a
    >
  {/snippet}
  {#snippet roomActions(dismiss?: () => void, view?: ClientViewState | null)}
    <nav bind:this={roomNav} class="account-game-nav" aria-label={roomText.navigation}>
      {@render roomBack(dismiss)}
      {#if current && target && account}
        {#if current.ownerId !== account.profileId}
          {#if view}<LeaveWarning phase={view.phase} {view} />{/if}
          <button class="btn btn-danger" onclick={() => exit('leave', current.id)}
            >{shellText.leaveRoom}</button
          >{/if}
        {#if current.ownerId === account.profileId || account.isOwner}<button
            class="btn btn-danger"
            onclick={() => exit('close', current.id)}>{shellText.closeRoom}</button
          >{/if}{/if}
      {#if error || refreshError}
        <span role="alert" use:revealError>{error || refreshError}</span>
      {/if}
    </nav>
  {/snippet}
  <App bind:this={game} {retainedPano} {roomActions} {roomBack} />
  {#if error && !roomNav && !retainedPano}
    <div class="panel room-error">
      <span role="alert">{error}</span>
      <button
        class="btn"
        onclick={() => {
          error = '';
        }}>{shellText.gotIt}</button
      >
    </div>
  {/if}
  {#if retainedPano}
    <dialog
      class="room-directory"
      aria-label={shellText.rooms}
      use:showDirectory
      onclose={() => {
        if (account && retainedPano) takeRoomDraft(account.profileId);
        retainedPano = null;
        archive = false;
      }}
    >
      {@render directoryPage()}
    </dialog>
  {/if}
{:else}
  {@render directoryPage()}
{/if}

{#snippet directoryPage()}
  <main class="account-shell" class:directory-shell={account && !loading}>
    {#if account && !loading}
      <DirectoryHeader
        onStats={() => {
          archive = true;
        }}
      />
    {/if}
    {#if error || refreshError}
      <p class="panel account-card" role="alert">{error || refreshError}</p>
    {/if}
    {#if loading}<p role="status">{shellText.loading}</p>
    {:else if !account}
      {#key navigation}
        {#if pending}
          <PendingSignIn
            account={pending.account}
            challenge={pending.challenge}
            done={finishPending}
          />
        {:else}
          <Auth
            {ticket}
            discard={() => {
              ticket = null;
            }}
            done={ready}
          />
        {/if}
      {/key}
    {:else}
      {#if archive}<Statistics
          profileToken=""
          backLabel={shellText.backToRooms}
          onClose={() => {
            archive = false;
          }}
        />{/if}
      {#if missingRoom}
        <MissingRoomNotice
          {directory}
          dismiss={() => {
            missingRoom = false;
          }}
        />
      {/if}
      <Rooms
        {account}
        {directory}
        {exit}
        {refresh}
        onReturn={retainedPano ? toggleDirectory : undefined}
      />
    {/if}
  </main>
{/snippet}

<style>
  .room-error {
    position: fixed;
    z-index: 80;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(24rem, calc(100% - 2 * var(--sp-3)));
    max-height: 80dvh;
    overflow-y: auto;
    overflow-wrap: anywhere;
    display: grid;
    gap: var(--sp-2);
    padding: var(--sp-3);
  }
  .room-directory {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: none;
    background: var(--asphalt-900);
    color: var(--paper);
  }
</style>
