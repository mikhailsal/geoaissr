<script lang="ts">
  import TelemetryPreference from '../components/TelemetryPreference.svelte';
  import { onDestroy } from 'svelte';
  import { api, describeError, type Account, type Ticket } from './api';
  let {
    ticket,
    done,
    discard,
  }: { ticket: Ticket; done: (a: Account) => Promise<void>; discard: () => void } = $props();
  // Stop late Set-Cookie headers as well as stale UI updates when a ticket replaces Auth.
  const auth = new AbortController();
  onDestroy(() => {
    auth.abort();
  });
  let claim = $state(false);
  const enroll = $derived(claim || ticket?.kind === 'bootstrap' || ticket?.kind === 'invite');
  const reset = $derived(ticket?.kind === 'reset');
  let busy = $state(false),
    error = $state(''),
    notice = $state('');
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    // A new navigation replaces Auth, even for another ticket of the same kind.
    const form = event.currentTarget as HTMLFormElement;
    const body = Object.fromEntries(new FormData(form));
    busy = true;
    error = '';
    notice = '';
    try {
      if (reset && ticket) {
        await api('account/reset', { token: ticket.value, password: body.password }, auth.signal);
        if (!form.isConnected) return;
        form.reset();
        discard();
        notice = 'Пароль изменён. Войдите с новым паролем.';
      } else {
        if (!body.code) delete body.code;
        if (!body.nick) delete body.nick;
        if (ticket) body[ticket.kind] = ticket.value;
        const { account } = await api<{ account: Account }>(
          enroll ? 'account/enroll' : 'account/login',
          body,
          auth.signal,
        );
        if (!form.isConnected) return;
        form.reset();
        discard();
        await done(account);
      }
    } catch (e) {
      if (form.isConnected) error = describeError(e);
    } finally {
      if (form.isConnected) busy = false;
    }
  }
  function toggle() {
    const wantClaim = !enroll;
    discard();
    claim = wantClaim;
    error = '';
    notice = '';
  }
</script>

<section class="panel account-card">
  <h1 class="display-title">
    {reset
      ? 'Сброс пароля'
      : ticket?.kind === 'bootstrap'
        ? 'Первый владелец'
        : enroll
          ? 'Создать аккаунт'
          : 'Вход в GeoAIssr'}
  </h1>
  <TelemetryPreference />
  {#key reset ? 'reset' : enroll ? 'enroll' : 'login'}
    <form method="post" onsubmit={submit}>
      {#if !reset}<label
          >Логин<input
            class="field-input"
            name="login"
            autocomplete="username"
            maxlength="40"
            autocapitalize="none"
            required
          /></label
        >{/if}
      <label
        >{enroll || reset ? 'Новый пароль' : 'Пароль'}<input
          class="field-input"
          name="password"
          minlength={enroll || reset ? 8 : undefined}
          maxlength="256"
          type="password"
          autocomplete={enroll || reset ? 'new-password' : 'current-password'}
          required
        /></label
      >
      {#if enroll && ticket?.kind !== 'invite'}<label
          >Код профиля{ticket ? ' (необязательно)' : ''}<input
            name="code"
            class="field-input"
            autocomplete="off"
            required={!ticket}
          /></label
        >{/if}
      {#if enroll && ticket}<label
          >Имя в игре (необязательно)<input
            class="field-input"
            name="nick"
            maxlength={20}
            autocomplete="nickname"
          /></label
        >{/if}
      {#if enroll || reset}<small>Пароль: от 8 до 256 символов.</small>{/if}
      <button class="btn btn-primary" disabled={busy}
        >{reset ? 'Сохранить пароль' : enroll ? 'Создать аккаунт' : 'Войти'}</button
      >
    </form>{/key}
  <button
    class="btn"
    disabled={busy}
    onclick={() => {
      if (reset) {
        discard();
        claim = false;
        error = '';
      } else toggle();
    }}>{enroll || reset ? 'Ко входу' : 'У меня есть код профиля'}</button
  >
  {#if error}<p role="alert">{error}</p>{/if}{#if notice}<p role="status">{notice}</p>{/if}
</section>
