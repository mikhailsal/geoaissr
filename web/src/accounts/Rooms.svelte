<script lang="ts">
  import { onMount } from 'svelte';
  import LeaveWarning from './LeaveWarning.svelte';
  import { ArrowRight, Crown, Earth, Plus, RotateCcw, UsersRound } from '@lucide/svelte';
  import Avatar from '../components/Avatar.svelte';
  import LobbyDialog from '../components/LobbyDialog.svelte';
  import sunset from '../assets/rooms/sunset.svg';
  import coast from '../assets/rooms/coast.svg';
  import canyon from '../assets/rooms/canyon.svg';
  import aurora from '../assets/rooms/aurora.svg';
  import RoomActions from './RoomActions.svelte';
  import './rooms.css';
  import {
    carryRoomDraft,
    previousRoomName,
    rememberRoomName,
    takeRoomDraft,
  } from '../lib/room-name';
  import {
    api,
    canEnterRoom,
    describeError,
    roomUrl,
    type Account,
    type Directory,
    type Room,
    type ExitRoom,
  } from './api';
  let {
    account,
    directory,
    exit,
    refresh,
    onReturn,
  }: {
    refresh: () => Promise<void>;
    account: Account;
    directory: Directory | null;
    onReturn?: (event: MouseEvent) => void;
    exit: ExitRoom;
  } = $props();
  const covers = [
    { image: coast, color: 'p-6' },
    { image: canyon, color: 'p-1' },
    { image: aurora, color: 'p-3' },
  ] as const;
  const canHost = $derived(account.canHost || account.isOwner);
  const activeId = $derived(directory?.activeRoomId);
  const seated = $derived(directory?.rooms.find((room) => room.id === activeId));
  const others = $derived(directory?.rooms.filter((room) => room.id !== activeId) ?? []);
  let availableOnly = $state(false);
  const visible = $derived(
    others.filter((room) => !availableOnly || !!seated || room.players < room.capacity),
  );
  const fallback = $derived('Комната · ' + account.nick);
  const previous = $derived(previousRoomName(account.profileId));
  let draft = $state<string>();
  function editDraft(value: string) {
    draft = value;
    // The host can close the room before this player presses Leave.
    if (onReturn) carryRoomDraft(account.profileId, value);
  }
  onMount(() => {
    draft = takeRoomDraft(account.profileId);
  });
  const name = $derived(draft ?? (previous || fallback));
  let preparing = $state(false);
  const phases: Record<string, string> = {
    LOBBY: 'Лобби',
    ROUND_LOADING: 'Подготовка',
    ROUND_ACTIVE: 'Идёт раунд',
    ROUND_RESULTS: 'Итоги раунда',
    FINAL: 'Финал',
  };
  let busy = $state(false),
    error = $state('');
  async function confirmQuotaReset() {
    if (busy) return;
    busy = true;
    error = '';
    try {
      await api('rooms/confirm-quota-reset', {});
      await refresh();
    } catch (e) {
      error = describeError(e);
    } finally {
      busy = false;
    }
  }
  let revokedName = $state('');
  $effect(() => {
    const room = directory?.revokedRoom;
    if (!room) return;
    revokedName = room.name;
    // A discarded poll or a socket redirect must not consume the notice before the directory mounts.
    void api('rooms/ack-revocation', { roomId: room.id }).catch(() => {
      // The next directory refresh will retry.
    });
  });
  async function create(event: SubmitEvent) {
    event.preventDefault();
    const submitted = name.trim();
    if (busy || !submitted || !directory || directory.activeRoomId) return;
    busy = true;
    error = '';
    try {
      const { roomId } = await api<{ roomId: string }>('rooms/create', { name: submitted });
      rememberRoomName(account.profileId, submitted);
      location.assign(roomUrl(roomId));
    } catch (e) {
      error = describeError(e);
      busy = false;
    }
  }
</script>

<div role="status" class="revocation">
  {#if revokedName}
    <p class="panel account-card">
      Комната «{revokedName}» закрыта: у ведущего отозваны права хоста.
    </p>
  {/if}
</div>
{#if account.isOwner && directory?.needsResetConfirm}
  <section class="panel account-card">
    <h2>Сброс квоты для всех комнат</h2>
    <p>
      Расход за месяц может быть неполным. Перед подтверждением сверьте расход в Google Cloud
      Console.
    </p>
    <button class="btn" disabled={busy} onclick={confirmQuotaReset}>Подтвердить сброс квоты</button>
  </section>
{/if}
{#snippet phase(room: Room)}
  <span class="phase" class:playing={room.phase !== 'LOBBY'}>{phases[room.phase] ?? 'Игра'}</span>
{/snippet}
{#snippet occupancy(room: Room)}
  <span class="occupancy"
    ><UsersRound size={18} aria-hidden="true" /><span
      ><span class="sr-only">Игроки:</span> {room.players}/{room.capacity}</span
    ></span
  >
{/snippet}
{#snippet roomName()}
  <label
    >Название комнаты<input
      class="field-input"
      name="name"
      maxlength={60}
      required
      value={name}
      disabled={busy}
      oninput={(event) => {
        editDraft(event.currentTarget.value);
      }}
    /></label
  >
  <div class="hint">
    {#if name === previous && previous !== '' && previous !== fallback}
      Последнее название
    {:else if name === fallback}
      По вашему имени
    {:else}
      {name.length}/60
    {/if}
    {#if name !== fallback}
      <button
        type="button"
        onclick={() => {
          editDraft(fallback);
        }}><RotateCcw size={16} aria-hidden="true" />По умолчанию</button
      >
    {:else if previous && previous !== fallback}
      <button
        type="button"
        onclick={() => {
          editDraft(previous);
        }}><RotateCcw size={16} aria-hidden="true" />Последнее</button
      >
    {/if}
  </div>
{/snippet}

{#if !directory}
  <p role="status">Загрузка комнат…</p>
{:else}
  {#if seated || canHost || !others.length}
    <article class="panorama panel">
      <img class="landscape" src={sunset} alt="" />
      <div class="intro">
        {#if seated}
          <p class="eyebrow">Ваша комната</p>
          <h2>{seated.name}</h2>
          <div class="meta">
            {@render phase(seated)}
            <span class="host"
              ><Crown size={18} aria-hidden="true" />{seated.ownerId === account.profileId
                ? 'Вы — хост'
                : 'Хост · ' + seated.host}</span
            >
            {@render occupancy(seated)}
          </div>
          {#if seated.ownerId !== account.profileId}
            <LeaveWarning phase={seated.phase} />
          {/if}
          <div class="actions">
            <a class="btn btn-primary" onclick={onReturn} href={roomUrl(seated.id)}
              >Вернуться в комнату <ArrowRight size={20} aria-hidden="true" /></a
            >
            <RoomActions room={seated} {account} seated {exit} />
          </div>
        {:else if canHost}
          <p class="eyebrow">Новая комната</p>
          <h2>Куда поедем?</h2>
          <form method="post" onsubmit={create}>
            {@render roomName()}
            <button
              class="btn btn-primary"
              disabled={busy || !name.trim() || !!directory.activeRoomId}
              >Создать комнату <ArrowRight size={20} aria-hidden="true" /></button
            >
          </form>
        {:else}
          <p class="eyebrow">Комнаты</p>
          <h2>Пока нет открытых комнат</h2>
          <p>Когда хост создаст комнату, она появится здесь.</p>
        {/if}
        {#if error}<p role="alert">{error}</p>{/if}
      </div>
    </article>
  {/if}

  {#if seated || canHost || others.length}
    <section class="rooms">
      <div class="list-head">
        <h2>{seated ? 'Другие комнаты' : 'Открытые комнаты'} <span>{visible.length}</span></h2>
        {#if seated && canHost}
          <button
            class="btn"
            aria-haspopup="dialog"
            onclick={() => {
              preparing = true;
            }}><Plus size={20} aria-hidden="true" />Новая комната</button
          >
          {#if preparing}
            {@const owned = seated.ownerId === account.profileId}
            <LobbyDialog
              title="Новая комната"
              onClose={() => {
                preparing = false;
              }}
            >
              <div class="prepare">
                {@render roomName()}
                <p>
                  Чтобы создать новую комнату, {owned ? 'закройте' : 'покиньте'} «{seated.name}».
                </p>
                {#if !owned}<LeaveWarning phase={seated.phase} />{/if}
                <button
                  class="btn"
                  class:btn-danger={owned}
                  onclick={(event) => {
                    const dialog = event.currentTarget.closest('dialog');
                    void exit(owned ? 'close' : 'leave', seated.id, {
                      onConfirmed: () => dialog?.close(),
                    });
                  }}>{owned ? 'Закрыть комнату' : 'Покинуть комнату'}</button
                >
              </div>
            </LobbyDialog>
          {/if}
        {:else if !seated && others.length}
          <button
            class="filter"
            aria-pressed={availableOnly}
            onclick={() => {
              availableOnly = !availableOnly;
            }}>Есть места</button
          >
        {/if}
      </div>
      {#if visible.length}
        <div class="cards">
          {#each visible as room, i (room.id)}
            {@const cover = covers[i % covers.length] ?? covers[0]}
            <article class="panel card">
              <img src={cover.image} alt="" />
              <div class="info">
                <div class="spread">{@render phase(room)} {@render occupancy(room)}</div>
                <h3>{room.name}</h3>
                <div class="spread">
                  <span class="host"
                    ><Avatar name={room.host} colorId={cover.color} size="sm" /> Хост · {room.host}</span
                  >
                  {#if canEnterRoom(directory, room)}
                    <a
                      class="enter"
                      href={roomUrl(room.id)}
                      aria-label="Войти в комнату «{room.name}»"
                      ><ArrowRight size={20} aria-hidden="true" /></a
                    >
                  {:else if room.players >= room.capacity}
                    <span class="full">Нет свободных мест</span>
                  {/if}
                  <RoomActions {room} {account} seated={false} {exit} />
                </div>
              </div>
            </article>
          {/each}
        </div>
        {#if seated}
          <p class="reserved">
            Ваше место сохранено. Чтобы войти в другую комнату, {seated.ownerId ===
            account.profileId
              ? 'закройте'
              : 'покиньте'} текущую.
          </p>
        {/if}
      {:else}
        <div class="empty">
          <Earth size={30} aria-hidden="true" />
          {#if !others.length}
            <p>{seated ? 'Других комнат пока нет' : 'Пока нет открытых комнат'}</p>
          {:else}
            <p>Нет комнат со свободными местами</p>
            <button
              class="btn"
              onclick={() => {
                availableOnly = false;
              }}>Показать все</button
            >
          {/if}
        </div>
      {/if}
    </section>
  {/if}
{/if}
