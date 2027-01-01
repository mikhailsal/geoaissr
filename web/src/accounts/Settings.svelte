<script lang="ts">
  import LanguagePicker from '../components/LanguagePicker.svelte';
  import { accountText, shellText } from '../i18n/shell';
  import DiagnosticsInfo from '../components/DiagnosticsInfo.svelte';
  import { UserRoundPlus } from '@lucide/svelte';
  import LobbyDialog from '../components/LobbyDialog.svelte';
  import Avatar from '../components/Avatar.svelte';
  import ProfileButton from '../components/ProfileButton.svelte';
  import type { ParticipantColorId } from '$shared/colors';
  import ProfileEditor from '../components/ProfileEditor.svelte';
  import { useAccount } from './context';
  import { api, describeError, roomUrl, type Account } from './api';
  let {
    account,
    compact,
    player,
    onEditProfile,
    editable,
    dialogOnly = false,
  }: {
    account: Account;
    compact: boolean;
    dialogOnly?: boolean;
    player?: { name: string; color: ParticipantColorId };
    onEditProfile?: (event: MouseEvent) => void;
    editable: boolean;
  } = $props();
  const session = useAccount();
  const activeRoom = $derived(session?.directory?.activeRoomId);
  const phase = $derived(session?.directory?.rooms.find((r) => r.id === activeRoom)?.phase);
  const canEdit = $derived(
    editable && (!!onEditProfile || !activeRoom || phase === 'LOBBY' || phase === 'FINAL'),
  );
  let editingRoom: string | undefined;
  const name = $derived(player?.name ?? account.nick);
  const color = $derived(player?.color ?? account.color);
  let editing = $state(false);
  async function save(nick: string, selected: ParticipantColorId) {
    await run(async () => {
      await api('rooms/profile', { nick, color: selected, roomId: editingRoom });
      await session?.refresh();
      editing = false;
      open = false;
    });
  }
  function edit(event: MouseEvent) {
    if (onEditProfile) {
      open = false;
      onEditProfile(event);
    } else {
      error = '';
      editingRoom = activeRoom ?? undefined;
      editing = true;
    }
  }
  let open = $state(false);
  export function isOpen(): boolean {
    return open;
  }
  export function show() {
    open = true;
  }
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
      await session?.endSession(account.profileId, 'password', {
        oldPassword: new FormData(form).get('oldPassword'),
        newPassword: new FormData(form).get('newPassword'),
      });
      form.reset();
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
      notice = accountText.privateLink;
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
      notice = accountText.revoked;
    });
  }
  async function load() {
    players = (await api<{ players: Account[] }>('account/players')).players;
  }
  async function host(p: Account) {
    if (p.canHost && !window.confirm(accountText.confirmRevoke(p.login))) return;
    await run(async () => {
      await api('account/host', { profileId: p.profileId, canHost: !p.canHost });
      await load();
      notice = accountText.updated;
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
      notice = accountText.passwordLink(p.login);
    });
  }
  async function logout(action: 'logout' | 'logout-all') {
    await run(async () => {
      await session?.endSession(account.profileId, action);
    });
  }
</script>

{#if !dialogOnly}
  {#if !onEditProfile && (account.canHost || account.isOwner)}
    <button
      class="btn invite"
      aria-label={accountText.invite}
      title={accountText.invite}
      disabled={busy}
      onclick={() => {
        open = true;
        void invite();
      }}
    >
      <UserRoundPlus size={20} aria-hidden="true" /><span>{accountText.invite}</span>
    </button>
  {/if}
  <ProfileButton {name} login={compact ? undefined : account.login} {color} onclick={show} />
{/if}
{#if open}
  <LobbyDialog
    title={shellText.account}
    onClose={() => {
      open = false;
      editing = false;
    }}
  >
    <section class="account-card">
      <div class="identity">
        <Avatar {name} colorId={color} />
        <div><strong>{name}</strong><small>@{account.login}</small></div>
      </div>
      {#if editing}
        <ProfileEditor {name} {color} pending={busy} {error} onSave={save} />
      {:else}
        {#if canEdit && !session?.hasRetainedPano}
          <LanguagePicker disabled={busy} />
        {/if}
        <DiagnosticsInfo />
        {#if canEdit}
          <button type="button" class="btn" disabled={busy} onclick={edit}
            >{accountText.edit}</button
          >
        {:else}
          <p>{accountText.editHint}</p>
        {/if}
        {#if !onEditProfile && activeRoom && !dialogOnly}
          <a class="btn" href={roomUrl(activeRoom)} onclick={session?.onReturn}
            >{accountText.toRoom}</a
          >
        {/if}
        {#if account.canHost || account.isOwner}
          <button type="button" class="btn" disabled={busy} onclick={invite}
            >{accountText.invite}</button
          >
        {/if}
        {#if notice}<p role="status">{notice}</p>{/if}{#if result}<label
            >{accountText.singleUse}<input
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
          <summary>{accountText.changePassword}</summary>
          <form method="post" onsubmit={password}>
            <input
              name="username"
              type="text"
              value={account.login}
              autocomplete="username"
              hidden
            />
            <label
              >{accountText.currentPassword}<input
                name="oldPassword"
                class="field-input"
                type="password"
                autocomplete="current-password"
                required
              /></label
            >
            <label
              >{shellText.newPassword}<input
                name="newPassword"
                minlength="8"
                maxlength="256"
                class="field-input"
                type="password"
                autocomplete="new-password"
                required
              /></label
            >
            <p>{accountText.signInAgain}</p>
            <button class="btn" disabled={busy}>{shellText.savePassword}</button>
          </form>
        </details>
        {#if account.canHost || account.isOwner}
          <details>
            <summary>{accountText.revokeInvite}</summary>
            <form method="post" onsubmit={revoke}>
              <label
                >{accountText.inviteCode}<input
                  bind:value={revocation}
                  class="field-input"
                  autocomplete="off"
                  required
                /></label
              ><button class="btn" disabled={busy}>{accountText.revoke}</button>
            </form>
          </details>{/if}
        {#if account.isOwner}<details
            ontoggle={(e) => {
              if (e.currentTarget.open) void run(load);
            }}
          >
            <summary>{accountText.manage}</summary><button
              class="btn"
              disabled={busy}
              onclick={() => run(load)}>{accountText.refresh}</button
            >
            {#each players as p (p.profileId)}<article class="account-player">
                <strong>{p.nick} · {p.login}</strong>{#if p.isOwner}<span>{accountText.owner}</span
                  >{:else}<div class="account-actions">
                    <button class="btn" disabled={busy} onclick={() => host(p)}
                      >{p.canHost ? accountText.revokeHost : accountText.grantHost}</button
                    ><button class="btn" disabled={busy} onclick={() => reset(p)}
                      >{accountText.resetLink}</button
                    >
                  </div>{/if}
              </article>{/each}
          </details>{/if}
        <button class="btn" disabled={busy} onclick={() => logout('logout')}
          >{accountText.signOut}</button
        >
        <button class="btn" disabled={busy} onclick={() => logout('logout-all')}
          >{accountText.signOutAll}</button
        >
      {/if}
    </section>
  </LobbyDialog>
{/if}

<style>
  .identity {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding-bottom: var(--sp-2);
  }
  .identity small {
    display: block;
    color: var(--paper-dim);
  }
  .account-card {
    padding: var(--sp-2);
    overflow-wrap: anywhere;
  }
  @media (max-width: 1020px) {
    .invite span {
      display: none;
    }
  }
</style>
