<script lang="ts">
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
  import { RU } from '../i18n/ru';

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
        return 'Для входа хоста нужен код профиля хоста или личная ссылка из терминала сервера.';
      case 'no_token':
        return '';
      case 'invalid_profile_token':
        return 'Неверный код профиля.';
      case 'profile_store_unavailable':
        return 'Профили временно недоступны. Попробуйте позже.';
      case 'update_required':
        return 'Обновите страницу, чтобы продолжить вход.';
      case 'invalid_token':
        return RU.join.invalidLink;
      case 'replaced_tab':
        return RU.connection.replacedTab;
      case 'room_full':
        return RU.join.roomFull;
      default:
        return RU.join.serverUnreachable;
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
        <h1 id="join-title" class="display-title brand">{RU.appName}</h1>
        <VersionMeter />
      </div>
      {#if fakeMode}
        <span class="fake-tag">{RU.fakeModeBadge}</span>
      {/if}
    </header>

    {#if viewportNarrow && !dismissNarrow}
      <div class="narrow-box" role="note">
        <p>{RU.join.narrowWarning}</p>
        <button type="button" class="btn" onclick={() => (dismissNarrow = true)}>
          {RU.join.enterAnyway}
        </button>
      </div>
    {:else if challenge}
      {#key challenge.challenge}
        <h2 tabindex="-1" bind:this={confirmTitle}>Подтвердите вход</h2>
        <p class="identity">Игровое имя: <strong>{challenge.nick}</strong></p>
        <form class="join-form" onsubmit={handleConfirmation}>
          {#if joinError}<p class="err-msg" role="alert">{joinError.message}</p>{/if}
          <DiagnosticsConsent bind:checked={accepted} disabled={joinPending} />
          <button type="submit" class="btn btn-primary" disabled={!accepted || joinPending}>
            {joinPending ? RU.join.submitting : RU.join.submitEnter}
          </button>
        </form>
        <button type="button" class="btn" disabled={joinPending} onclick={onLogout}>Выйти</button>
      {/key}
    {:else if authState === 'checking'}
      <InlineState variant="loading" message={RU.join.checkingLink} />
    {:else if loginMode}
      <h2>Войти по коду</h2>
      {#if savedProfile}<button class="btn" onclick={onLogout}>Выйти</button>{/if}
      {#if joinError}<p role="alert">{joinError.message}</p>{/if}
      <p>
        {canRegister && authError !== 'invalid_token'
          ? 'Введите код, если хотите вернуться в свой профиль.'
          : 'Введите сохранённый код профиля. Для нового профиля откройте ссылку приглашения.'}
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
          ><span class="lbl">Код профиля</span><input
            class="field-input"
            type="text"
            autocomplete="off"
            spellcheck="false"
            bind:value={profileCode}
            required
          /></label
        >
        {#if profileCode && !normalizeProfileToken(profileCode)}<p class="err-msg">
            Введите 32 шестнадцатеричных символа кода.
          </p>{/if}
        <button class="btn btn-primary" disabled={!normalizeProfileToken(profileCode)}
          >Войти по коду</button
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
          }}>{hasRegistrationDraft ? 'Назад к созданию профиля' : 'Создать новый профиль'}</button
        >
      {/if}
      {#if authError === 'unreachable' || authError === 'profile_store_unavailable' || authError === 'room_full'}<button
          class="btn"
          onclick={onRetry}>Попробовать снова</button
        >{/if}
    {:else if authState === 'error'}
      <InlineState
        variant="error"
        message={authErrorText}
        actionLabel={['unreachable', 'profile_store_unavailable', 'room_full'].includes(
          authError ?? '',
        )
          ? RU.join.retry
          : undefined}
        onAction={onRetry}
      />
    {:else}
      {#if role === 'host'}
        <h2>Вход для хоста</h2>
        <p>Код нужен только для входа в существующий профиль.</p>
      {:else}
        <h2>Создать новый профиль</h2>
      {/if}
      <form class="join-form" onsubmit={handleSubmit}>
        <label class="field">
          <span class="lbl">{RU.join.nameLabel}</span>
          <input
            bind:this={nickInput}
            type="text"
            class="field-input"
            maxlength={20}
            required
            aria-invalid={invalidName}
            aria-describedby="join-name-hint"
            placeholder="Например, Оля"
            bind:value={nick}
          />
          <span id="join-name-hint" class="hint"
            >{invalidName ? RU.join.invalidName : RU.join.nameHint}</span
          >
        </label>

        <fieldset class="color-group">
          <legend class="lbl">{RU.join.colorLabel}</legend>
          <div class="swatches" role="radiogroup" aria-label={RU.join.colorLabel}>
            {#each PARTICIPANT_COLORS as c (c.id)}
              <button
                type="button"
                class="swatch"
                class:selected={selectedColor === c.id}
                style="background-color: var({c.cssVar}); color: var({c.inkToken});"
                role="radio"
                aria-checked={selectedColor === c.id}
                aria-label={c.labelRu}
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
            {RU.join.submitting}
          {:else}
            {RU.join.submitEnter}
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
        }}>Войти по коду</button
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
