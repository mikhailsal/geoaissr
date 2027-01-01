<script lang="ts">
  import LanguagePicker from '../components/LanguagePicker.svelte';
  import { shellText } from '../i18n/shell';
  import { onDestroy } from 'svelte';
  import DiagnosticsConsent from '../components/DiagnosticsConsent.svelte';
  import {
    api,
    describeError,
    RequestError,
    withSessionLock,
    type Account,
    type AccountSession,
  } from './api';

  let {
    account,
    challenge,
    done,
  }: {
    account: Account;
    challenge: string;
    done: (session: AccountSession, resumeRoom: boolean) => Promise<void>;
  } = $props();
  const auth = new AbortController();
  const { signal } = auth;
  onDestroy(() => {
    auth.abort();
  });
  let accepted = $state(false);
  let busy = $state(false);
  let error = $state('');

  function sameAttempt(session: AccountSession) {
    return (
      session.account?.profileId === account.profileId && session.diagnosticsChallenge === challenge
    );
  }
  async function logout(): Promise<AccountSession> {
    // Don't sign out a new session that replaced this one in another tab.
    const session = await api<AccountSession>('account/me', undefined, signal);
    if (session.account?.profileId !== account.profileId) return session;
    if (session.diagnosticsChallenge !== undefined && !sameAttempt(session)) return session;
    // Acceptance on another device hides the challenge in /me. The server can
    // still match our original challenge to this exact session at revocation.
    const { ok } = await api<{ ok: boolean }>('account/logout', { challenge }, signal);
    if (!ok) throw new RequestError(500, shellText.sessionFailed);
    return { account: null };
  }
  async function recover(error: unknown, logoutFailed: boolean): Promise<AccountSession> {
    // A lost response may hide a successful save. Never resubmit the old choice.
    let current: AccountSession;
    try {
      current = await api<AccountSession>('account/me', undefined, signal);
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 401) return { account: null };
      if (failure instanceof RequestError && failure.status === 503) throw failure;
      throw error;
    }
    if (sameAttempt(current)) throw error;
    if (
      logoutFailed &&
      current.account?.profileId === account.profileId &&
      current.diagnosticsChallenge === undefined
    )
      throw error;
    return current;
  }
  async function finish(action: 'confirm' | 'logout') {
    let session: AccountSession;
    let stale = false;
    try {
      session =
        action === 'logout'
          ? await logout()
          : await api<AccountSession>(
              'account/diagnostics',
              { challenge, diagnosticsAccepted: true },
              signal,
            );
    } catch (e) {
      if (signal.aborted) return;
      if (action === 'logout' && e instanceof RequestError && e.status === 503) throw e;
      stale = e instanceof RequestError && e.status === 409;
      session = await recover(e, action === 'logout' && !stale);
    }
    if (signal.aborted) return;
    const resumeRoom =
      action === 'confirm' &&
      !stale &&
      session.account?.profileId === account.profileId &&
      session.diagnosticsChallenge === undefined;
    await done(session, resumeRoom);
  }
  async function submit(action: 'confirm' | 'logout') {
    if (busy || (action === 'confirm' && !accepted)) return;
    busy = true;
    error = '';
    try {
      // Keep cookie changes ordered through the automatic room join, too.
      await withSessionLock(signal, () => finish(action));
    } catch (e) {
      if (!signal.aborted) error = describeError(e);
    } finally {
      busy = false;
    }
  }
</script>

<section class="panel account-card">
  <h1 class="display-title">{shellText.confirmSignIn}</h1>
  <LanguagePicker disabled={busy} />
  <p><strong>{account.nick}</strong> · @{account.login}</p>
  <form
    method="post"
    onsubmit={(event) => {
      event.preventDefault();
      void submit('confirm');
    }}
  >
    <DiagnosticsConsent bind:checked={accepted} disabled={busy} />
    <button class="btn btn-primary" disabled={busy || !accepted}>{shellText.signIn}</button>
  </form>
  <button class="btn" disabled={busy} onclick={() => submit('logout')}>{shellText.signOut}</button>
  {#if error}<p role="alert">{error}</p>{/if}
</section>
