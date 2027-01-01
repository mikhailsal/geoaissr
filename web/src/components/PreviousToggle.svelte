<script lang="ts">
  import { previousCopy } from '../i18n/round';
  let { checked = $bindable() }: { checked: boolean } = $props();
</script>

<label>
  <input type="checkbox" bind:checked />
  {previousCopy.toggle}
</label>

<style>
  label {
    display: inline-flex;
    align-items: center;
    min-height: var(--control-h);
    gap: var(--sp-2);
    cursor: pointer;
    font-size: var(--text-xs);
    white-space: nowrap;
  }
  input {
    cursor: pointer;
    accent-color: var(--paint);
    width: 1.125rem;
    height: 1.125rem;
    margin: 0;
  }
</style>
