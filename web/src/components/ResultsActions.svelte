<script lang="ts">
  import type { Snippet } from 'svelte';
  let { children }: { children: Snippet } = $props();
</script>

<div class="actions">
  {@render children()}
</div>

<style>
  .actions {
    position: sticky;
    bottom: 0;
    z-index: 15;
    grid-column: 1/-1;
    flex: none;
    background: var(--asphalt-900);
    border-top: 1px solid var(--line);
    padding-block: var(--sp-2) max(var(--sp-2), env(safe-area-inset-bottom));
  }
</style>
