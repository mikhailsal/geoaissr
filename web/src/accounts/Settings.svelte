<script lang="ts">
  import { ChevronDown, UserRoundPlus } from '@lucide/svelte';
  import LobbyDialog from '../components/LobbyDialog.svelte';
  import Avatar from '../components/Avatar.svelte';
  import { api, describeError, type Account } from './api';
  let { account }: { account: Account } = $props();
  let open = $state(false);
  let busy = $state(false),
    error = $state(''),
    notice = $state(''),
    result = $state(''),
    revocation = $state('');
  let players = $state<Account[]>([]);
  async function run(task: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = '';
    notice = '';
    result = '';
    try {
      await task();
    } catch (e) {
      error = describeError(e);
    } finally {
      busy = false;
    }
  }
  async function password(e: SubmitEvent) {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    await run(async () => {
      await api('account/password', {
        oldPassword: new FormData(form).get('oldPassword'),
        newPassword: new FormData(form).get('newPassword'),
      });
      form.reset();
      location.replace('/');
    });
  }
  function link(kind: 'reset' | 'invite', token: string) {
    return `${location.origin}/#${new URLSearchParams({ [kind]: token }).toString()}`;
  }
  async function invite() {
    await run(async () => {
      const { token } = await api<{ token: string }>('account/invite', {});
      result = link('invite', token);
      revocation = result;
      notice = 'Передайте ссылку только приглашённому игроку.';
    });
  }
  async function revoke(e: SubmitEvent) {
    e.preventDefault();
    await run(async () => {
      let token = revocation.trim();
      if (token.includes('#'))
        token = new URLSearchParams(token.slice(token.indexOf('#') + 1)).get('invite') ?? '';
      await api('account/revoke-invite', { token });
      revocation = '';
      notice = 'Приглашение отозвано.';
    });
  }
  async function load() {
    players = (await api<{ players: Account[] }>('account/players')).players;
  }
  async function host(p: Account) {
    if (
      p.canHost &&
      !window.confirm(
        `Отозвать права хоста у ${p.login}? Его комната закроется, а приглашения перестанут действовать.`,
      )
    )
      return;
    await run(async () => {
      await api('account/host', { profileId: p.profileId, canHost: !p.canHost });
      await load();
      notice = 'Права обновлены.';
    });
  }
  function revealLink(input: HTMLInputElement) {
    input.focus();
    input.select();
  }
  async function reset(p: Account) {
    await run(async () => {
      const { token } = await api<{ token: string }>('account/issue-reset', {
        profileId: p.profileId,
      });
      result = link('reset', token);
      notice = `Ссылка для сброса пароля: ${p.login}.`;
    });
  }
  async function logout() {
    await run(async () => {
      await api('account/logout', {});
      location.replace('/');
    });
  }
</script>

{#if account.canHost || account.isOwner}
  <button
    class="invite"
    aria-label="Пригласить игрока"
    title="Пригласить игрока"
    disabled={busy}
    onclick={() => {
      open = true;
      void invite();
    }}
  >
    <UserRoundPlus size={20} aria-hidden="true" /><span>Пригласить игрока</span>
  </button>
{/if}
<button
  class="profile"
  aria-label="Аккаунт · {account.nick} @{account.login}"
  title="Аккаунт"
  aria-haspopup="dialog"
  onclick={() => {
    open = true;
  }}
>
  <Avatar name={account.nick} colorId="p-4" />
  <span class="identity"><strong>{account.nick}</strong><small>@{account.login}</small></span>
  <span class="chevron"><ChevronDown size={16} aria-hidden="true" /></span>
</button>
{#if open}
  <LobbyDialog
    title="Аккаунт"
    onClose={() => {
      open = false;
    }}
  >
    <section class="account-card">
      <strong>{account.nick} · {account.login}</strong>
      {#if notice}<p role="status">{notice}</p>{/if}{#if result}<label
          >Одноразовая ссылка<input
            class="field-input"
            readonly
            use:revealLink
            value={result}
            onclick={(e) => {
              e.currentTarget.select();
            }}
          /></label
        >{/if}
      {#if error}<p role="alert">{error}</p>{/if}
      <details>
        <summary>Изменить пароль</summary>
        <form method="post" onsubmit={password}>
          <input name="username" type="text" value={account.login} autocomplete="username" hidden />
          <label
            >Текущий пароль<input
              name="oldPassword"
              class="field-input"
              type="password"
              autocomplete="current-password"
              required
            /></label
          >
          <label
            >Новый пароль<input
              name="newPassword"
              minlength="8"
              maxlength="256"
              class="field-input"
              type="password"
              autocomplete="new-password"
              required
            /></label
          >
          <p>После смены пароля потребуется войти снова на всех устройствах.</p>
          <button class="btn" disabled={busy}>Сохранить пароль</button>
        </form>
      </details>
      {#if account.canHost || account.isOwner}
        <details>
          <summary>Отозвать приглашение</summary>
          <form method="post" onsubmit={revoke}>
            <label
              >Ссылка или код приглашения<input
                bind:value={revocation}
                class="field-input"
                autocomplete="off"
                required
              /></label
            ><button class="btn" disabled={busy}>Отозвать</button>
          </form>
        </details>{/if}
      {#if account.isOwner}<details
          ontoggle={(e) => {
            if (e.currentTarget.open) void run(load);
          }}
        >
          <summary>Управление игроками</summary><button
            class="btn"
            disabled={busy}
            onclick={() => run(load)}>Обновить список</button
          >
          {#each players as p (p.profileId)}<article class="account-player">
              <strong>{p.nick} · {p.login}</strong>{#if p.isOwner}<span>Владелец</span>{:else}<div
                  class="account-actions"
                >
                  <button class="btn" disabled={busy} onclick={() => host(p)}
                    >{p.canHost ? 'Отозвать права хоста' : 'Дать права хоста'}</button
                  ><button class="btn" disabled={busy} onclick={() => reset(p)}
                    >Выдать ссылку сброса</button
                  >
                </div>{/if}
            </article>{/each}
        </details>{/if}
      <button class="btn" disabled={busy} onclick={logout}>Выйти из аккаунта</button>
    </section>
  </LobbyDialog>
{/if}

<style>
  .invite,
  .profile {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--sp-2);
    min-width: var(--control-h);
    background: transparent;
    border: none;
    border-radius: var(--radius-sm);
    padding: 0 var(--sp-3);
    font-weight: 500;
  }
  .invite:hover,
  .profile:hover {
    background: var(--asphalt-700);
  }
  .profile {
    gap: var(--sp-3);
    text-align: left;
    padding: var(--sp-1) var(--sp-2);
  }
  .identity {
    display: grid;
    line-height: 1.35;
    max-width: 13ch;
  }
  .identity > * {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small,
  .chevron {
    color: var(--paper-dim);
    font-weight: 400;
  }
  .account-card {
    overflow-wrap: anywhere;
  }
  @media (max-width: 1020px) {
    .invite span,
    .chevron {
      display: none;
    }
  }
  @media (max-width: 740px) {
    .identity {
      display: none;
    }
    .profile {
      padding: 0;
    }
  }
</style>
