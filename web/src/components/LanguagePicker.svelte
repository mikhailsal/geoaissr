<script lang="ts">
  import { Languages } from '@lucide/svelte';
  import { language, setLanguage } from '../i18n/locale';
  import { languageText } from '../i18n/shell';

  let { disabled = false, beforeReload }: { disabled?: boolean; beforeReload?: () => void } =
    $props();
  const id = $props.id();
  let failed = $state(false);

  function switchLanguage(select: HTMLSelectElement) {
    const next = select.value;
    if (next === language || (next !== 'en' && next !== 'ru')) return;
    if (setLanguage(next)) {
      const originalUrl = location.href;
      try {
        beforeReload?.();
        location.reload();
        return;
      } catch {
        // Stay on the current page if the browser blocked navigation.
        setLanguage(language);
        // Remove any ticket fragment restored for the failed reload.
        if (location.href !== originalUrl) history.replaceState(history.state, '', originalUrl);
      }
    }
    select.value = language;
    failed = true;
  }
</script>

<div class="picker">
  <Languages size={18} aria-hidden="true" />
  <div>
    <label for={id}>{languageText.label}</label>
    <small id="{id}-hint">{languageText.reload}</small>
  </div>
  <select
    {id}
    class="field-select"
    {disabled}
    aria-describedby="{id}-hint"
    value={language}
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
