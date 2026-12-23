<script lang="ts">
  import type { WinTableRow } from '$shared/statistics';
  import { formatNumberRu, formatScorePercentRu } from '../i18n/format';

  let { rows }: { rows: WinTableRow[] } = $props();
  const titleId = $props.id();
</script>

<section aria-labelledby={titleId}>
  <header>
    <h2 id={titleId}>Таблица побед</h2>
    <p>Ваши сохранённые партии за всё время.</p>
    <p>
      Учитываем завершённые партии с двумя и более участниками. За первое место — одна победа
      независимо от числа соперников.
    </p>
    <p>Если первое место разделили, партия идёт в зачёт, но победу не получает никто.</p>
    <p>Если несколько ботов играли на одной модели ИИ, для неё это одна партия.</p>
  </header>
  {#if rows.length}
    <table class="panel" aria-labelledby={titleId}>
      <thead>
        <tr>
          <th scope="col">Участник</th>
          <th scope="col" aria-sort="descending">Победы</th>
          <th scope="col">Игры</th>
          <th scope="col">% побед</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as row, index (index)}
          <tr>
            <th scope="row">
              <bdi>{row.name}</bdi>
              {#if row.isAi || row.isSelf}
                <span>{row.isAi ? 'ИИ' : 'Вы'}</span>
              {/if}
            </th>
            <td class="wins">{formatNumberRu(row.wins)}</td>
            <td>{formatNumberRu(row.games)}</td>
            <td>{formatScorePercentRu(row.wins, row.games)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="panel empty">Пока нет завершённых партий с соперниками.</p>
  {/if}
</section>

<style>
  section {
    display: grid;
    grid-template-columns: clamp(244px, 21vw, 320px) minmax(0, 1fr);
    align-items: start;
    gap: clamp(16px, 2vw, 32px);
  }
  h2 {
    font: 650 var(--text-lg)/1.3 var(--font-display);
    margin: 0;
  }
  p {
    margin: var(--sp-4) 0 0;
    color: var(--paper-dim);
    line-height: 1.45;
  }
  p:first-of-type {
    color: var(--paper);
  }
  .empty {
    margin: 0;
    padding: var(--sp-6);
    text-align: center;
  }
  table {
    width: 100%;
    border-spacing: 0;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    text-align: right;
    padding: var(--sp-4) var(--sp-6);
  }
  th {
    font-weight: 600;
  }
  th:first-child {
    width: 52%;
    text-align: left;
    overflow-wrap: anywhere;
  }
  thead th {
    position: sticky;
    top: 0;
    background: var(--asphalt-700);
    color: var(--paper-dim);
    font-size: var(--text-xs);
    white-space: nowrap;
  }
  thead th:first-child {
    border-top-left-radius: var(--radius-md);
  }
  thead th:last-child {
    border-top-right-radius: var(--radius-md);
  }
  tbody :is(th, td) {
    border-top: 1px solid var(--line);
  }
  tbody tr:hover {
    background: var(--asphalt-700);
  }
  .wins {
    font: 650 var(--text-lg)/1.2 var(--font-display);
  }
  span {
    display: inline-block;
    white-space: nowrap;
    padding: 0 var(--sp-1);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  @media (max-width: 999px) {
    section {
      grid-template-columns: minmax(0, 1fr);
    }
    p {
      font-size: var(--text-xs);
      margin-top: var(--sp-2);
    }
    th,
    td {
      padding: var(--sp-3) var(--sp-1);
    }
    .wins {
      font-size: 1rem;
    }
  }
</style>
