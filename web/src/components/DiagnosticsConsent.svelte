<script lang="ts">
  import { diagnosticText as defaultText } from '../i18n/shell';
  import { Info } from '@lucide/svelte';
  import DiagnosticsInfo from './DiagnosticsInfo.svelte';

  let {
    checked = $bindable(),
    disabled = false,
    diagnosticText = defaultText,
  }: {
    checked: boolean;
    disabled?: boolean;
    diagnosticText?: typeof defaultText;
  } = $props();
  const tipId = $props.id();
  let open = $state(false);
  let trigger: HTMLButtonElement;

  function show(): void {
    open = true;
  }

  function dismiss(): void {
    open = false;
  }
</script>

<svelte:window
  onkeydown={(event: KeyboardEvent) => {
    if (event.key === 'Escape') dismiss();
  }}
  onpointerdown={(event: PointerEvent) => {
    if (!trigger.contains(event.target as Node)) dismiss();
  }}
/>

<div class="consent">
  <div class="row">
    <label>
      <input type="checkbox" data-testid="diagnostics-consent" required {disabled} bind:checked />
      {diagnosticText.consent}
    </label>
    <button
      bind:this={trigger}
      type="button"
      aria-label={diagnosticText.about}
      aria-describedby={tipId}
      onmouseenter={show}
      onmouseleave={() => {
        if (document.activeElement !== trigger) dismiss();
      }}
      onfocus={show}
      onblur={dismiss}
      onclick={show}
    >
      <Info size={21} aria-hidden="true" />
    </button>
    <div id={tipId} role="tooltip" hidden={!open}>
      {diagnosticText.summary}
    </div>
  </div>
  <DiagnosticsInfo beforeEntry {diagnosticText} />
</div>

<style>
  .consent {
    min-width: 0;
    color: var(--paper);
    font-size: var(--text-xs);
    line-height: 1.4;
    text-align: left;
  }
  .row,
  label {
    display: flex;
    gap: var(--sp-2);
    align-items: center;
  }
  .row {
    position: relative;
  }
  label {
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    min-width: 0;
    overflow-wrap: anywhere;
    cursor: pointer;
    font-weight: 600;
  }
  input {
    flex-shrink: 0;
    width: 20px;
    height: 20px;
    margin: 0;
    accent-color: var(--paint);
    cursor: pointer;
  }
  button {
    flex: 0 0 var(--control-h);
    height: var(--control-h);
    display: grid;
    place-items: center;
    color: var(--paint);
    background: transparent;
    border: 0;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  button:hover,
  button:focus-visible {
    background: var(--asphalt-700);
  }
  [role='tooltip'] {
    position: absolute;
    z-index: 2;
    bottom: calc(100% + var(--sp-1));
    inset-inline: 0;
    background: var(--asphalt-900);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-panel);
    padding: var(--sp-3);
  }
</style>
