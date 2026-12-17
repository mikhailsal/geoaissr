<script lang="ts">
  import { formatPointsRu } from '../i18n/format';

  let { gain }: { gain: number } = $props();
</script>

<p class="muted" data-testid="pin-feedback">
  Одна из ваших прежних меток принесла бы на {formatPointsRu(gain)} больше.
</p>
