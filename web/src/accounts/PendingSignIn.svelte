<script lang="ts">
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
    done: (session: AccountSession) => Promise<void>;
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
    if (!sameAttempt(session)) return { account: null };
    const { ok } = await api<{ ok: boolean }>('account/logout', {}, signal);
    if (!ok) throw new RequestError(500, 'Не удалось завершить сеанс.');
    return { account: null };
  }
  async function submit(action: 'confirm' | 'logout') {
    if (busy || (action === 'confirm' && !accepted)) return;
    busy = true;
    error = '';
    try {
      const session = await withSessionLock(signal, () =>
        action === 'logout'
          ? logout()
          : api<AccountSession>(
              'account/diagnostics',
              { challenge, diagnosticsAccepted: true },
              signal,
            ),
      );
      if (!signal.aborted) await done(session);
    } catch (e) {
      if (signal.aborted) return;
      // Re-read the shared cookie after a stale challenge or a lost response.
      // Never resubmit a previous player's choice against a refreshed challenge.
      try {
        const current = await withSessionLock(signal, () =>
          api<AccountSession>('account/me', undefined, signal),
        );
        if (!signal.aborted && !sameAttempt(current)) {
          await done(action === 'logout' ? { account: null } : current);
          return;
        }
      } catch (failure) {
        if (!signal.aborted && failure instanceof RequestError && failure.status === 401) {
          await done({ account: null });
          return;
        }
      }
      error = describeError(e);
    } finally {
      busy = false;
    }
  }
</script>

<section class="panel account-card">
  <h1 class="display-title">Подтвердите вход</h1>
  <p><strong>{account.nick}</strong> · @{account.login}</p>
  <form
    method="post"
    onsubmit={(event) => {
      event.preventDefault();
      void submit('confirm');
    }}
  >
    <DiagnosticsConsent bind:checked={accepted} disabled={busy} />
    <button class="btn btn-primary" disabled={busy || !accepted}>Войти</button>
  </form>
  <button class="btn" disabled={busy} onclick={() => submit('logout')}>Выйти</button>
  {#if error}<p role="alert">{error}</p>{/if}
</section>
