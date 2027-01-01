<script lang="ts">
  import LanguagePicker from '../components/LanguagePicker.svelte';
  import { language, type Language } from '../i18n/locale';
  import { diagnosticTextFor, entryTextFor, shellTextFor } from '../i18n/shell';
  import DiagnosticsConsent from '../components/DiagnosticsConsent.svelte';
  import { onDestroy, tick, untrack } from 'svelte';
  import {
    api,
    describeError,
    RequestError,
    withSessionLock,
    type AccountSession,
    type Ticket,
  } from './api';
  let {
    ticket,
    done,
    discard,
  }: { ticket: Ticket; done: (session: AccountSession) => Promise<void>; discard: () => void } =
    $props();
  // Stop late Set-Cookie headers as well as stale UI updates when a ticket replaces Auth.
  const auth = new AbortController();
  onDestroy(() => {
    auth.abort();
  });
  // Keep switching in place even after discard: a reload could sign us back
  // into another account. AccountApp remounts Auth for each new navigation.
  const fromTicket = untrack(() => ticket !== null);
  // A second ticket can replace the first in this document without a page load.
  let selected = $state<Language>(document.documentElement.lang === 'ru' ? 'ru' : 'en');
  const entryText = $derived(entryTextFor(selected));
  const shellText = $derived(shellTextFor(selected));
  const diagnosticText = $derived(diagnosticTextFor(selected));
  let claim = $state(false);
  const enroll = $derived(claim || ticket?.kind === 'bootstrap' || ticket?.kind === 'invite');
  const reset = $derived(ticket?.kind === 'reset');
  let code = $state('');
  let claimChallenge = $state<string>();
  let accepted = $state(false);
  const showConsent = $derived(enroll && (code ? !!claimChallenge : !!ticket));
  let busy = $state(false),
    failure = $state<{ reason: unknown }>(),
    passwordChanged = $state(false);
  function changed(event: Event) {
    if (!(event.target instanceof HTMLInputElement) || !event.target.name) return;
    accepted = false;
    claimChallenge = undefined;
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    // A new navigation replaces Auth, even for another ticket of the same kind.
    const form = event.currentTarget as HTMLFormElement;
    const body = Object.fromEntries(new FormData(form));
    // Autofill can change the code without an input event. Never carry a check
    // from a new account to a claim, or from one claim to another.
    if (enroll && typeof body.code === 'string' && code !== body.code) {
      code = body.code;
      accepted = false;
      claimChallenge = undefined;
    }
    if (showConsent && !accepted) return;
    busy = true;
    failure = undefined;
    passwordChanged = false;
    try {
      if (reset && ticket) {
        await api('account/reset', { token: ticket.value, password: body.password }, auth.signal);
        if (!form.isConnected) return;
        form.reset();
        passwordChanged = true;
        discard();
      } else {
        if (!body.code) delete body.code;
        if (!body.nick) delete body.nick;
        if (ticket) body[ticket.kind] = ticket.value;
        const session = await withSessionLock(auth.signal, () =>
          api<AccountSession>(
            enroll ? 'account/enroll' : 'account/login',
            showConsent && accepted ? { ...body, diagnosticsAccepted: true, claimChallenge } : body,
            auth.signal,
          ),
        );
        if (!form.isConnected) return;
        form.reset();
        await authenticated(session);
      }
    } catch (e) {
      if (!form.isConnected) return;
      if (
        enroll &&
        code &&
        e instanceof RequestError &&
        e.status === 428 &&
        e.code === 'diagnostics_required' &&
        e.claimChallenge
      ) {
        claimChallenge = e.claimChallenge;
        accepted = false;
        busy = false;
        await tick();
        form.querySelector<HTMLInputElement>('input[type=checkbox]')?.focus();
      } else if (claimChallenge && e instanceof RequestError && e.status === 409) {
        // Refresh the actual identity without replaying this tab's room or ticket.
        location.replace('/');
      } else failure = { reason: e };
    } finally {
      if (form.isConnected) busy = false;
    }
  }
  function toggle() {
    const wantClaim = !enroll;
    discard();
    claim = wantClaim;
    code = '';
    accepted = false;
    claimChallenge = undefined;
    failure = undefined;
    passwordChanged = false;
  }

  function switchTicketLanguage(next: Language) {
    selected = next;
    document.documentElement.lang = next;
  }

  async function authenticated(session: AccountSession) {
    discard();
    if (selected === language || !session.account) return done(session);
    // Bind any room intent to the authenticated profile across the reload.
    // AccountApp drops it if another tab replaces the cookie before /me.
    if (new URL(location.href).searchParams.get('room')) {
      history.replaceState({ pendingRoomProfile: session.account.profileId }, '');
    }
    location.reload();
  }
</script>

<section class="panel account-card">
  <h1 class="display-title">
    {reset
      ? entryText.resetPassword
      : ticket?.kind === 'bootstrap'
        ? entryText.firstOwner
        : enroll
          ? entryText.createAccount
          : entryText.signIn}
  </h1>
  <LanguagePicker
    disabled={busy}
    current={selected}
    onTicketChange={fromTicket ? switchTicketLanguage : undefined}
  />
  {#key reset ? 'reset' : enroll ? 'enroll' : 'login'}
    <form method="post" onsubmit={submit} oninput={changed}>
      {#if !reset}<label
          >{entryText.username}<input
            class="field-input"
            name="login"
            readonly={busy}
            autocomplete="username"
            maxlength="40"
            autocapitalize="none"
            required
          /></label
        >{/if}
      <label
        >{enroll || reset ? shellText.newPassword : entryText.password}<input
          class="field-input"
          name="password"
          readonly={busy}
          minlength={enroll || reset ? 8 : undefined}
          maxlength="256"
          type="password"
          autocomplete={enroll || reset ? 'new-password' : 'current-password'}
          required
        /></label
      >
      {#if enroll && ticket?.kind !== 'invite'}<label
          >{shellText.profileCode}{ticket ? entryText.optional : ''}<input
            name="code"
            bind:value={code}
            readonly={busy}
            class="field-input"
            autocomplete="off"
            required={!ticket}
          /></label
        >{/if}
      {#if enroll && ticket}<label
          >{entryText.optionalName}<input
            class="field-input"
            name="nick"
            readonly={busy}
            maxlength={20}
            autocomplete="nickname"
          /></label
        >{/if}
      {#if enroll || reset}<small>{entryText.passwordLength}</small>{/if}
      {#if showConsent}<DiagnosticsConsent
          {diagnosticText}
          bind:checked={accepted}
          disabled={busy}
        />{/if}
      <button class="btn btn-primary" disabled={busy}
        >{reset
          ? shellText.savePassword
          : enroll
            ? entryText.createAccount
            : shellText.signIn}</button
      >
    </form>{/key}
  <button
    class="btn"
    disabled={busy}
    onclick={() => {
      if (reset) {
        discard();
        claim = false;
        failure = undefined;
      } else toggle();
    }}>{enroll || reset ? entryText.toSignIn : entryText.haveCode}</button
  >
  {#if failure}<p role="alert">
      {describeError(failure.reason, selected)}
    </p>{/if}{#if passwordChanged}<p role="status">
      {entryText.passwordChanged}
    </p>{/if}
</section>
