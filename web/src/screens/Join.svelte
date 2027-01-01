<script lang="ts">
  import { participantColorLabel } from '../i18n/wardrobe';
  import LanguagePicker from '../components/LanguagePicker.svelte';
  import { entryText, shellText } from '../i18n/shell';
  import DiagnosticsConsent from '../components/DiagnosticsConsent.svelte';
  import { hasTerminalControlCharacters } from '$shared/display-name';
  import { untrack } from 'svelte';
  import { PARTICIPANT_COLORS, type ParticipantColorId } from '$shared/colors';
  import type { ServerMessage } from '$shared/protocol';
  import type { AuthScreenError } from '../lib/game-store.svelte';
  import type { SavedUserProfile } from '../lib/profile';
  import InlineState from '../components/InlineState.svelte';
  import VersionMeter from '../components/VersionMeter.svelte';
  import { normalizeProfileToken } from '../lib/profile';
  import { UI } from '../i18n/messages';

  interface Props {
    role: 'host' | 'guest' | null;
    authState: 'checking' | 'error' | 'ready';
    authError: AuthScreenError | null;
    fakeMode: boolean;
    challenge: Extract<ServerMessage, { type: 'diagnostics_required' }> | null;
    onAccept: (challenge: string) => void;
    joinPending: boolean;
    joinError: { code: string; message: string } | null;
    savedProfile: SavedUserProfile | null;
    sessionActive: boolean;
    onLogout: () => void;
    onRetry: () => void;
    onLogin: (code: string) => void;
    canRegister: boolean;
    onNewProfile: () => void;
    onCodeLogin: () => void;
    onJoin: (nick: string, color: ParticipantColorId) => void;
  }

  let {
    role,
    authState,
    authError,
    fakeMode,
    challenge,
    onAccept,
    joinPending,
    joinError,
    savedProfile,
    sessionActive,
    onLogout,
    onRetry,
    onLogin,
    canRegister,
    onNewProfile,
    onCodeLogin,
    onJoin,
  }: Props = $props();

  let nick = $state(untrack(() => savedProfile?.nick ?? ''));
  let selectedColor = $state<ParticipantColorId>(untrack(() => savedProfile?.color ?? 'p-1'));
  let dismissNarrow = $state(false);
  let viewportNarrow = $state(typeof window !== 'undefined' ? window.innerWidth < 900 : false);
  let nickInput = $state<HTMLInputElement | null>(null);

  let profileCode = $state('');
  let accepted = $state(false);
  let confirmTitle = $state<HTMLElement>();
  let hasRegistrationDraft = $state(false);
  const loginMode = $derived(
    authState === 'error' &&
      authError !== 'replaced_tab' &&
      authError !== 'update_required' &&
      !sessionActive,
  );
  const trimNick = $derived(nick.trim());
  const invalidName = $derived(hasTerminalControlCharacters(nick));

  $effect(() => {
    accepted = false;
    if (challenge) {
      profileCode = '';
      confirmTitle?.focus();
    } else if (authState === 'ready') {
      nickInput?.focus();
    }
  });

  $effect(() => {
    const onResize = (): void => {
      viewportNarrow = window.innerWidth < 900;
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
    };
  });

  const authErrorText = $derived.by(() => {
    switch (authError) {
      case 'host_required':
        return entryText.hostRequired;
      case 'no_token':
        return '';
      case 'invalid_profile_token':
        return entryText.invalidCode;
      case 'profile_store_unavailable':
        return entryText.unavailable;
      case 'update_required':
        return entryText.refresh;
      case 'invalid_token':
        return UI.join.invalidLink;
      case 'replaced_tab':
        return UI.connection.replacedTab;
      case 'room_full':
        return UI.join.roomFull;
      default:
        return UI.join.serverUnreachable;
    }
  });

  function handleConfirmation(event: Event): void {
    event.preventDefault();
    if (challenge && accepted && !joinPending) onAccept(challenge.challenge);
  }

  function handleSubmit(event: Event): void {
    event.preventDefault();
    if (!accepted || !trimNick || invalidName || joinPending) return;
    onJoin(trimNick, selectedColor);
  }
</script>

<main class="join-page">
  <section class="join-card panel" aria-labelledby="join-title">
    <header class="brand-head">
      <div>
        <h1 id="join-title" class="display-title brand">{UI.appName}</h1>
        <VersionMeter />
      </div>
      {#if fakeMode}
        <span class="fake-tag">{UI.fakeModeBadge}</span>
      {/if}
    </header>
    <LanguagePicker disabled={joinPending || authState === 'checking' || !!challenge} />

    {#if viewportNarrow && !dismissNarrow}
      <div class="narrow-box" role="note">
        <p>{UI.join.narrowWarning}</p>
        <button type="button" class="btn" onclick={() => (dismissNarrow = true)}>
          {UI.join.enterAnyway}
        </button>
      </div>
    {:else if challenge}
      {#key challenge.challenge}
        <h2 tabindex="-1" bind:this={confirmTitle}>{shellText.confirmSignIn}</h2>
        <p class="identity">{entryText.name} <strong>{challenge.nick}</strong></p>
        <form class="join-form" onsubmit={handleConfirmation}>
          {#if joinError}<p class="err-msg" role="alert">{joinError.message}</p>{/if}
          <DiagnosticsConsent bind:checked={accepted} disabled={joinPending} />
          <button type="submit" class="btn btn-primary" disabled={!accepted || joinPending}>
            {joinPending ? UI.join.submitting : UI.join.submitEnter}
          </button>
        </form>
        <button type="button" class="btn" disabled={joinPending} onclick={onLogout}
          >{shellText.signOut}</button
        >
      {/key}
    {:else if authState === 'checking'}
      <InlineState variant="loading" message={UI.join.checkingLink} />
    {:else if loginMode}
      <h2>{entryText.codeLogin}</h2>
      {#if savedProfile}<button class="btn" onclick={onLogout}>{shellText.signOut}</button>{/if}
      {#if joinError}<p role="alert">{joinError.message}</p>{/if}
      <p>
        {canRegister && authError !== 'invalid_token'
          ? entryText.returnToProfile
          : entryText.savedCode}
      </p>
      {#if authErrorText}<p class="err-msg" role="alert">{authErrorText}</p>{/if}
      <form
        class="join-form"
        onsubmit={(event) => {
          event.preventDefault();
          if (normalizeProfileToken(profileCode)) onLogin(profileCode);
        }}
      >
        <label class="field"
          ><span class="lbl">{shellText.profileCode}</span><input
            class="field-input"
            type="text"
            autocomplete="off"
            spellcheck="false"
            bind:value={profileCode}
            required
          /></label
        >
        {#if profileCode && !normalizeProfileToken(profileCode)}<p class="err-msg">
            {entryText.codeLength}
          </p>{/if}
        <button class="btn btn-primary" disabled={!normalizeProfileToken(profileCode)}
          >{entryText.codeLogin}</button
        >
      </form>
      {#if canRegister && authError !== 'invalid_token'}
        <button
          type="button"
          class="btn"
          onclick={() => {
            if (!hasRegistrationDraft) {
              nick = '';
              selectedColor = 'p-1';
            }
            profileCode = '';
            hasRegistrationDraft = false;
            onNewProfile();
          }}>{hasRegistrationDraft ? entryText.backToProfile : entryText.newProfile}</button
        >
      {/if}
      {#if authError === 'unreachable' || authError === 'profile_store_unavailable' || authError === 'room_full'}<button
          class="btn"
          onclick={onRetry}>{entryText.retry}</button
        >{/if}
    {:else if authState === 'error'}
      <InlineState
        variant="error"
        message={authErrorText}
        actionLabel={['unreachable', 'profile_store_unavailable', 'room_full'].includes(
          authError ?? '',
        )
          ? UI.join.retry
          : undefined}
        onAction={onRetry}
      />
    {:else}
      {#if role === 'host'}
        <h2>{entryText.hostSignIn}</h2>
        <p>{entryText.codeHint}</p>
      {:else}
        <h2>{entryText.newProfile}</h2>
      {/if}
      <form class="join-form" onsubmit={handleSubmit}>
        <label class="field">
          <span class="lbl">{UI.join.nameLabel}</span>
          <input
            bind:this={nickInput}
            type="text"
            class="field-input"
            maxlength={20}
            required
            aria-invalid={invalidName}
            aria-describedby="join-name-hint"
            placeholder={entryText.placeholder}
            bind:value={nick}
          />
          <span id="join-name-hint" class="hint"
            >{invalidName ? UI.join.invalidName : UI.join.nameHint}</span
          >
        </label>

        <fieldset class="color-group">
          <legend class="lbl">{UI.join.colorLabel}</legend>
          <div class="swatches" role="radiogroup" aria-label={UI.join.colorLabel}>
            {#each PARTICIPANT_COLORS as c (c.id)}
              <button
                type="button"
                class="swatch"
                class:selected={selectedColor === c.id}
                style="background-color: var({c.cssVar}); color: var({c.inkToken});"
                role="radio"
                aria-checked={selectedColor === c.id}
                aria-label={participantColorLabel(c.id)}
                onclick={() => (selectedColor = c.id)}
              >
                {#if selectedColor === c.id}✓{/if}
              </button>
            {/each}
          </div>
        </fieldset>

        {#if joinError}
          <p class="err-msg" role="alert">{joinError.message}</p>
        {/if}

        <DiagnosticsConsent bind:checked={accepted} disabled={joinPending} />
        <button
          type="submit"
          class="btn btn-primary submit-btn"
          disabled={!accepted || !trimNick || invalidName || joinPending}
        >
          {#if joinPending}
            {UI.join.submitting}
          {:else}
            {UI.join.submitEnter}
          {/if}
        </button>
      </form>
      <button
        class="btn"
        disabled={joinPending}
        onclick={() => {
          hasRegistrationDraft = true;
          accepted = false;
          onCodeLogin();
        }}>{entryText.codeLogin}</button
      >
    {/if}
  </section>
</main>

<style>
  .join-page {
    min-height: 100dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--sp-4);
  }

  .join-card {
    width: 100%;
    max-width: 440px;
    padding: 1.75rem;
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
  }

  .brand-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
  }

  .brand {
    font-size: 2rem;
    color: var(--paint);
  }

  .fake-tag {
    padding: 0.25rem 0.6rem;
    border-radius: 999px;
    border: 1px solid var(--paint);
    color: var(--paint);
    font-size: 0.78rem;
    font-weight: 700;
  }

  .identity {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .hint {
    margin: 0;
    color: var(--paper-dim);
    font-size: 0.88rem;
  }

  .narrow-box {
    margin: 0;
    padding: var(--sp-3);
    border-radius: var(--radius-sm);
    border: 1px solid var(--paint);
    background-color: var(--asphalt-900);
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
  }

  .narrow-box p {
    margin: 0;
  }

  .join-form {
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .lbl {
    font-size: 0.9rem;
    font-weight: 600;
  }

  .color-group {
    border: 0;
    padding: 0;
    margin: 0;
  }

  .swatches {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.5rem;
    margin-top: 0.45rem;
  }

  .swatch {
    height: var(--control-h);
    border-radius: var(--radius-sm);
    border: 2px solid transparent;
    font-weight: 700;
    cursor: pointer;
  }

  .swatch.selected {
    border-color: var(--paper);
    outline: 2px solid var(--paint);
  }

  .swatch:disabled {
    opacity: 0.25;
    cursor: not-allowed;
  }

  .err-msg {
    margin: 0;
    color: var(--signal);
    font-weight: 600;
  }

  .submit-btn {
    width: 100%;
    font-size: 1rem;
  }
</style>
