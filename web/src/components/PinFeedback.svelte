<script lang="ts">
  import { resultText } from '../i18n/results';

  import { formatPoints } from '../i18n/format';

  let { gain }: { gain: number } = $props();
</script>

<p class="muted" data-testid="pin-feedback">
  {resultText.pinFeedback(formatPoints(gain))}
</p>
