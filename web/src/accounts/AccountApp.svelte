<script lang="ts">
  import { onMount } from 'svelte';
  import { createDirectoryRefresh, returnToDirectory } from '../lib/account-room';
  import App from '../App.svelte';
  import Statistics from '../screens/Statistics.svelte';
  import { provideAccount } from './context';
  import Auth from './Auth.svelte';
  import MissingRoomNotice from './MissingRoomNotice.svelte';
  import Rooms from './Rooms.svelte';
  import { takeRoomDraft } from '../lib/room-name';
  import DirectoryHeader from './DirectoryHeader.svelte';
  import {
    api,
    captureTicket,
    describeError,
    RequestError,
    type Account,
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
  let ticket = $state(captureTicket());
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
  function signedOut() {
    navigation++;
    missingRoom = false;
    directoryGeneration++;
    loading = false;
    refreshError = '';
    account = null;
    archive = false;
    directory = null;
    retainedPano = null;
    playing = false;
  }
  function stale() {
    retainedPano = null;
    playing = false;
    history.replaceState(null, '', '/');
    error =
      directory?.revokedRoom?.id === target ? '' : 'Комната закрыта или место больше не доступно.';
  }
  function failed(e: unknown) {
    if (e instanceof RequestError && e.status === 401) signedOut();
    error = describeError(e);
  }
  const { refresh, poll: pollDirectory } = createDirectoryRefresh(async () => {
    if (!account) return;
    const seq = ++directoryGeneration;
    try {
      const [data, session] = await Promise.all([
        api<Directory>('rooms'),
        api<{ account: Account | null }>('account/me'),
      ]);
      if (seq !== directoryGeneration) return;
      refreshError = '';
      if (!session.account) {
        signedOut();
        return;
      }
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
    get account() {
      return account;
    },
    get directory() {
      return directory;
    },
    get onReturn() {
      return retainedPano && directory?.activeRoomId === target ? toggleDirectory : undefined;
    },
    refresh,
  });
  async function ready(a: Account) {
    const nav = navigation;
    account = a;
    loading = true;
    error = '';
    try {
      if (target && new URL(location.href).searchParams.get('room') === target) {
        const result = await api<{ ok: boolean }>('rooms/join', { roomId: target });
        if (nav !== navigation) return;
        if (!result.ok) throw new RequestError(409, 'Не удалось войти в комнату.');
        playing = true;
      }
    } catch (e) {
      if (nav !== navigation) return;
      history.replaceState(null, '', '/');
      if (e instanceof RequestError && e.status === 404) missingRoom = true;
      else {
        failed(e);
        if (e instanceof RequestError && e.status === 401) return;
      }
    }
    await refresh();
    if (nav === navigation) loading = false;
  }
  async function init() {
    const nav = navigation;
    try {
      if (!ticket) {
        const { account: a } = await api<{ account: Account | null }>('account/me');
        if (nav === navigation && a) await ready(a);
      }
    } catch (e) {
      if (nav !== navigation) return;
      if (!(e instanceof RequestError && e.status === 401)) failed(e);
    } finally {
      if (nav === navigation) loading = false;
    }
  }
  const exit: ExitRoom = async (action, roomId, options) => {
    if (action === 'close' && !window.confirm('Закрыть комнату для всех игроков?')) return;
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
    void init();
    const poll = () => {
      if (account && !loading && !document.hidden) void pollDirectory();
    };
    const timer = setInterval(poll, 4000);
    document.addEventListener('visibilitychange', poll);
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener('pageshow', restore);
    const readHash = () => {
      const incoming = captureTicket();
      if (incoming) {
        signedOut();
        ticket = incoming;
        error = '';
      }
    };
    window.addEventListener('hashchange', readHash);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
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
      }}>К комнатам</a
    >
  {/snippet}
  {#snippet roomActions(dismiss?: () => void)}
    <nav bind:this={roomNav} class="account-game-nav" aria-label="Навигация комнаты">
      {@render roomBack(dismiss)}
      {#if current && target && account}
        {#if current.ownerId !== account.profileId}<button
            class="btn btn-danger"
            onclick={() => exit('leave', current.id)}>Покинуть комнату</button
          >{/if}
        {#if current.ownerId === account.profileId || account.isOwner}<button
            class="btn btn-danger"
            onclick={() => exit('close', current.id)}>Закрыть комнату</button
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
        }}>Понятно</button
      >
    </div>
  {/if}
  {#if retainedPano}
    <dialog
      class="room-directory"
      aria-label="Комнаты"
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
    {#if loading}<p role="status">Загрузка…</p>
    {:else if !account}
      {#key navigation}
        <Auth
          {ticket}
          discard={() => {
            ticket = null;
          }}
          done={ready}
        />
      {/key}
    {:else}
      {#if archive}<Statistics
          profileToken=""
          backLabel="К комнатам"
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
