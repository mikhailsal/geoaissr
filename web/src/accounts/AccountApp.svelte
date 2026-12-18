<script lang="ts">
  import { onMount } from 'svelte';
  import App from '../App.svelte';
  import Statistics from '../screens/Statistics.svelte';
  import Auth from './Auth.svelte';
  import Rooms from './Rooms.svelte';
  import Settings from './Settings.svelte';
  import {
    api,
    captureTicket,
    describeError,
    RequestError,
    type Account,
    type Directory,
  } from './api';
  import './accounts.css';
  let ticket = $state(captureTicket());
  let account = $state<Account | null>(null),
    directory = $state<Directory | null>(null),
    archive = $state(false),
    playing = $state(false),
    loading = $state(true),
    error = $state('');
  const target = new URL(location.href).searchParams.get('room');
  let generation = 0;
  function signedOut() {
    generation++;
    account = null;
    archive = false;
    directory = null;
    playing = false;
  }
  function stale() {
    playing = false;
    history.replaceState(null, '', '/');
    error =
      directory?.revokedRoom?.id === target ? '' : 'Комната закрыта или место больше не доступно.';
  }
  function failed(e: unknown) {
    if (e instanceof RequestError && e.status === 401) signedOut();
    error = describeError(e);
  }
  async function refresh() {
    const seq = ++generation;
    try {
      const [data, session] = await Promise.all([
        api<Directory>('rooms'),
        api<{ account: Account | null }>('account/me'),
      ]);
      if (seq !== generation) return;
      if (!session.account) {
        signedOut();
        return;
      }
      if (account?.profileId !== session.account.profileId) {
        location.replace('/');
        return;
      }
      account = session.account;
      directory = data;
      if (playing && (data.activeRoomId !== target || !data.rooms.some((r) => r.id === target)))
        stale();
    } catch (e) {
      if (seq === generation) failed(e);
    }
  }
  async function ready(a: Account) {
    account = a;
    loading = true;
    error = '';
    try {
      if (target && new URL(location.href).searchParams.get('room') === target) {
        const result = await api<{ ok: boolean }>('rooms/join', { roomId: target });
        if (!result.ok) throw new RequestError(409, 'Не удалось войти в комнату.');
        playing = true;
      }
    } catch (e) {
      history.replaceState(null, '', '/');
      failed(e);
      if (e instanceof RequestError && e.status === 401) {
        loading = false;
        return;
      }
    }
    await refresh();
    loading = false;
  }
  async function init() {
    try {
      if (!ticket) {
        const { account: a } = await api<{ account: Account | null }>('account/me');
        if (a) await ready(a);
      }
    } catch (e) {
      if (!(e instanceof RequestError && e.status === 401)) failed(e);
    } finally {
      loading = false;
    }
  }
  async function exit(action: 'leave' | 'close', roomId: string) {
    if (action === 'close' && !window.confirm('Закрыть комнату для всех игроков?')) return;
    try {
      await api(`rooms/${action}`, { roomId });
      if (playing) {
        location.replace('/');
        return;
      }
      await refresh();
    } catch (e) {
      failed(e);
    }
  }
  onMount(() => {
    void init();
    const poll = () => {
      if (account && !loading && !document.hidden) void refresh();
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
        loading = false;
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
  <nav class="account-game-nav panel" aria-label="Навигация комнаты">
    <a href="/" class="btn">К комнатам</a>
    {#if current && target}
      {#if current.ownerId !== account.profileId}<button
          class="btn"
          onclick={() => exit('leave', current.id)}>Покинуть комнату</button
        >{/if}
      {#if current.ownerId === account.profileId || account.isOwner}<button
          class="btn btn-danger"
          onclick={() => exit('close', current.id)}>Закрыть комнату</button
        >{/if}{/if}
    {#if error}<span role="alert">{error}</span>{/if}
  </nav>
  <App />
{:else}<main class="account-shell">
    {#if error}<p class="panel account-card" role="alert">{error}</p>{/if}
    {#if loading}<p role="status">Загрузка…</p>
    {:else if !account}<Auth
        {ticket}
        discard={() => {
          ticket = null;
        }}
        done={ready}
      />
    {:else}
      <button
        class="btn"
        onclick={() => {
          archive = true;
        }}>Статистика</button
      >
      {#if archive}<Statistics
          profileToken=""
          backLabel="К комнатам"
          onClose={() => {
            archive = false;
          }}
        />{/if}
      <Rooms {account} {directory} {exit} {refresh} />
      <Settings {account} />
    {/if}
  </main>{/if}
