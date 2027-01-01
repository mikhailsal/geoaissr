<script lang="ts">
  import { Languages } from '@lucide/svelte';
  import { useAccount } from '../accounts/context';
  import { language, setLanguage, type Language } from '../i18n/locale';
  import { languageTextFor } from '../i18n/shell';
  import { bindRoomProfile } from '../lib/account-room';

  let {
    disabled = false,
    current = language,
    onBeforeChange,
    onTicketChange,
  }: {
    disabled?: boolean;
    current?: Language;
    onBeforeChange?: () => boolean;
    onTicketChange?: (next: Language) => void;
  } = $props();
  const session = useAccount();
  const languageText = $derived(languageTextFor(current));
  const id = $props.id();
  let failed = $state(false);

  function switchLanguage(select: HTMLSelectElement) {
    const next = select.value;
    if (next === current || (next !== 'en' && next !== 'ru')) return;
    if (onBeforeChange?.() === false) {
      select.value = current;
      return;
    }
    if (setLanguage(next)) {
      failed = false;
      if (onTicketChange) {
        onTicketChange(next);
        return;
      }
      try {
        if (session?.account) bindRoomProfile(session.account.profileId);
        location.reload();
        return;
      } catch {
        // Stay on the current page if the browser blocked navigation.
        setLanguage(current);
      }
    }
    select.value = current;
    failed = true;
  }
</script>

<div class="picker">
  <Languages size={18} aria-hidden="true" />
  <div>
    <label for={id}>{languageText.label}</label>
    <small id="{id}-hint">{onTicketChange ? languageText.afterForm : languageText.reload}</small>
  </div>
  <select
    {id}
    class="field-select"
    {disabled}
    aria-describedby="{id}-hint"
    value={current}
    onchange={(event) => {
      switchLanguage(event.currentTarget);
    }}
  >
    <option value="en" lang="en">{languageText.english}</option>
    <option value="ru" lang="ru">{languageText.russian}</option>
  </select>
  {#if failed}<p role="alert">{languageText.failed}</p>{/if}
</div>

<style>
  .picker {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
    align-items: center;
    text-align: start;
    font-size: var(--text-sm);
    min-width: 0;
    overflow-wrap: anywhere;
  }
  small {
    display: block;
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  select {
    width: auto;
    max-width: 100%;
    margin-inline-start: auto;
    cursor: pointer;
  }
  p {
    flex-basis: 100%;
    margin: 0;
    color: var(--signal);
  }
</style>
