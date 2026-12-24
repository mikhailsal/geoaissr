<script lang="ts">
  import type { GhostAnswer } from '$shared/ghost';
  import { ghostContext } from '../lib/previous-answer';

  let { answer }: { answer: GhostAnswer } = $props();
</script>

<span data-testid="ghost-answer">{ghostContext(answer)}</span>

<style>
  span {
    color: var(--paper-dim);
    font-size: 14px;
    overflow-wrap: anywhere;
  }
</style>
