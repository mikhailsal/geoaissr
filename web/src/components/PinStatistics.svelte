<script lang="ts">
  import type { PinStatistics } from '$shared/statistics';
  import { formatDistanceRu, formatRoundsRu } from '../i18n/format';

  let { changes }: { changes: PinStatistics } = $props();
  const number = new Intl.NumberFormat('ru', {
    signDisplay: 'exceptZero',
    maximumFractionDigits: 1,
  });

  function distance(delta: number): string {
    return `${delta < 0 ? '−' : delta > 0 ? '+' : ''}${formatDistanceRu(Math.abs(delta))}`;
  }
</script>

<section class="panel" aria-label="Перемещения метки">
  <h2>Перемещения метки</h2>
  {#if changes.averageDistanceChangeKm === null}
    <p class="muted">Пока нет раундов с записанным перемещением метки.</p>
  {:else}
    <p>От первой метки до итоговой в среднем:</p>
    <ul>
      <li>
        Расстояние: <strong>{distance(changes.averageDistanceChangeKm)}</strong> ({formatRoundsRu(
          changes.rounds,
        )})
      </li>
      {#if changes.averagePointsChange !== null}
        <li>
          Очки по правилам партии: <strong>{number.format(changes.averagePointsChange)}</strong>
        </li>
        <li>
          Очков стало больше: <strong
            >{Math.round((100 * changes.pointsImproved) / changes.pointRounds)}%</strong
          >
          ({changes.pointsImproved} из {changes.pointRounds})
        </li>
      {/if}
    </ul>
    {#if changes.pointRounds < changes.rounds}
      <p class="muted">Изменение очков доступно не для всех прошлых раундов.</p>
    {/if}
  {/if}
</section>

<style>
  section {
    padding: var(--sp-4);
  }
  h2,
  ul,
  p {
    margin-block: var(--sp-2);
  }
</style>
