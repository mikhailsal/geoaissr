<script lang="ts">
  import { resultText } from '../i18n/results';
</script>

<span data-testid="ghost-badge">{resultText.ghost}</span>

<style>
  span {
    display: inline-block;
    flex: none;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.35;
    padding-inline: var(--sp-1);
    color: var(--paper);
    background: var(--asphalt-700);
    border: 1px dashed var(--paper-dim);
    border-radius: var(--radius-sm);
  }
</style>
