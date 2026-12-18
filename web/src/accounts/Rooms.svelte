<script lang="ts">
  import { api, describeError, roomUrl, type Account, type Directory } from './api';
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
    exit: (action: 'close' | 'leave', id: string) => Promise<void>;
  } = $props();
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
    if (busy) return;
    busy = true;
    error = '';
    try {
      const name = new FormData(event.currentTarget as HTMLFormElement).get('name');
      const { roomId } = await api<{ roomId: string }>('rooms/create', { name });
      location.assign(roomUrl(roomId));
    } catch (e) {
      error = describeError(e);
      busy = false;
    }
  }
</script>

<header>
  <p>{account.nick} · {account.login}</p>
  <h1 class="display-title">Комнаты</h1>
  <div role="status">
    {#if revokedName}<p class="panel account-card">
        Комната «{revokedName}» закрыта: у ведущего отозваны права хоста.
      </p>{/if}
  </div>
</header>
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
{#if account.canHost || account.isOwner}<form
    class="panel account-card"
    method="post"
    onsubmit={create}
  >
    <label>Название комнаты<input class="field-input" name="name" maxlength={60} required /></label
    ><button class="btn btn-primary" disabled={busy || !directory || !!directory.activeRoomId}
      >Создать комнату</button
    >
  </form>{/if}
{#if error}<p role="alert">{error}</p>{/if}
{#if directory}
  {#if directory.activeRoomId}<p>Ваше место сохраняется, пока вы смотрите список комнат.</p>{/if}
  {#each directory.rooms as room (room.id)}
    {@const seated = directory.activeRoomId === room.id}
    <article class="panel account-card">
      <h2>{room.name}</h2>
      <p>
        Хост: {room.host} · Игроки: {room.players}/{room.capacity} · {phases[room.phase] ?? 'Игра'}
      </p>
      <div class="account-actions">
        {#if seated || (!directory.activeRoomId && room.players < room.capacity)}<a
            class="btn"
            onclick={seated ? onReturn : undefined}
            href={roomUrl(room.id)}>{seated ? 'Вернуться в комнату' : 'Войти в комнату'}</a
          >
        {:else}<span
            >{room.players >= room.capacity
              ? 'Нет свободных мест'
              : 'Сначала покиньте текущую комнату'}</span
          >{/if}
        {#if seated && room.ownerId !== account.profileId}<button
            class="btn"
            onclick={() => exit('leave', room.id)}>Покинуть комнату</button
          >{/if}
        {#if account.isOwner || room.ownerId === account.profileId}<button
            class="btn btn-danger"
            onclick={() => exit('close', room.id)}>Закрыть комнату</button
          >{/if}
      </div>
    </article>
  {:else}<p class="account-card panel">Пока нет открытых комнат</p>{/each}{/if}
