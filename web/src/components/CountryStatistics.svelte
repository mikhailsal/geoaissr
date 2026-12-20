<script lang="ts">
  import CountryName from './CountryName.svelte';
  import type { CountryStatistics } from '$shared/statistics';
  import { formatDistanceRu, formatNumberRu, pluralizeRu } from '../i18n/format';
  let { countries, isSelf }: { countries: CountryStatistics[]; isSelf: boolean } = $props();
  const sorted = $derived(
    [...countries].sort(
      (a, b) =>
        (b.averageScore ?? 0) - (a.averageScore ?? 0) || a.country.localeCompare(b.country, 'ru'),
    ),
  );
  const ranked = $derived(sorted.filter((c) => c.rounds >= 3));
  const strong = $derived(ranked.slice(0, Math.min(3, Math.ceil(ranked.length / 2))));
  const weak = $derived(ranked.slice(strong.length).reverse().slice(0, 3));
  const mixups = $derived(
    countries
      .flatMap((row) =>
        row.mixups.map((m) => ({ target: row.country, attempts: row.countryAttempts, ...m })),
      )
      .sort((a, b) => b.count - a.count || a.target.localeCompare(b.target, 'ru')),
  );
  function times(n: number) {
    return pluralizeRu(n, 'раз', 'раза', 'раз');
  }
</script>

{#snippet table(rows: CountryStatistics[])}
  <table>
    <thead
      ><tr
        ><th scope="col">Страна</th><th scope="col">Выпадала</th><th scope="col">Страна угадана</th
        ><th scope="col">Промах · медиана</th><th scope="col">Очков за раунд</th></tr
      ></thead
    >
    <tbody>
      {#each rows as row (row.country)}
        <tr>
          <th scope="row"><CountryName name={row.country} /></th>
          <td><span>Выпадала</span>{times(row.rounds)}</td>
          <td
            ><span>Страна угадана</span>{#if row.countryAttempts}{row.countryHits} из {row.countryAttempts}
              · {Math.round((100 * row.countryHits) / row.countryAttempts)}%{:else}Нет данных{/if}</td
          >
          <td
            ><span>Промах · медиана</span>{row.medianDistanceKm === null
              ? '—'
              : formatDistanceRu(row.medianDistanceKm)}</td
          >
          <td
            ><span>Очков за раунд</span><strong
              >{row.averageScore === null ? '—' : formatNumberRu(row.averageScore)}</strong
            ></td
          >
        </tr>
      {/each}
    </tbody>
  </table>
{/snippet}

{#snippet mistakes(list: typeof mixups)}
  <ul>
    {#each list as item (`${item.target}:${item.country}`)}
      <li>
        <span
          ><CountryName name={item.target} /> <span aria-hidden="true">→</span>
          <strong><CountryName name={item.country} /></strong></span
        ><span>{item.count} из {item.attempts}</span>
      </li>
    {/each}
  </ul>
{/snippet}

<section aria-label="Результаты по странам">
  <h2>По странам · личный результат</h2>
  <p>
    «Выпадала» — сколько раз цель была в этой стране, даже если ответа не было. Попадания — из
    ответов, для которых известен результат. Промах — по меткам на карте.
  </p>
  {#if strong.length}
    <p>
      Здесь важен ваш средний счёт, а не отрыв от соперников. Учитываем бонусы и пропуски, вычитаем
      известную надбавку за рост. В подборках — от 3 раундов.
    </p>
    <section class="panel">
      <h3>Сильные страны</h3>
      {@render table(strong)}
    </section>
    {#if weak.length}<section class="panel">
        <h3>Над чем поработать</h3>
        {@render table(weak)}
      </section>{/if}
  {:else}
    <p>Чтобы сравнить средние очки по странам, нужно хотя бы 3 раунда в одной стране.</p>
  {/if}
  {#if sorted.length}
    <details class="panel">
      <summary>Все страны ({sorted.length})</summary>{@render table(sorted)}
    </details>
  {/if}
  {#if isSelf && mixups.length}
    <section class="panel">
      <h3>Какие страны вы путаете</h3>
      <p>
        Слева — где была цель, справа — где оказалась ваша последняя метка. Показываем число таких
        ошибок из всех проверенных ответов по стране цели.
      </p>
      {@render mistakes(mixups.slice(0, 3))}
      {#if mixups.length > 3}<details>
          <summary>Ещё {mixups.length - 3}</summary>{@render mistakes(mixups.slice(3))}
        </details>{/if}
      <small>Не показываем метки в море и точки, где нельзя однозначно определить страну.</small>
    </section>
  {/if}
</section>

<style>
  section[aria-label] {
    margin-block: var(--sp-8);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .panel {
    margin-top: var(--sp-3);
    padding: clamp(16px, 2vw, 24px);
  }
  h2,
  h3,
  p,
  ul {
    margin: 0;
  }
  h2 {
    font: 650 var(--text-lg)/1.3 var(--font-display);
  }
  h3 {
    font-size: var(--text-base);
  }
  p,
  small,
  thead,
  td span {
    color: var(--paper-dim);
  }
  p,
  table,
  ul,
  small {
    margin-top: var(--sp-2);
  }
  small {
    display: block;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  td,
  th {
    padding-block: var(--sp-2);
    text-align: end;
  }
  thead,
  small {
    font-size: var(--text-xs);
  }
  th:first-child {
    text-align: start;
  }
  tbody tr,
  li {
    border-top: 1px solid var(--line);
  }
  td span {
    display: none;
  }
  summary {
    min-height: var(--control-h);
    align-content: center;
    cursor: pointer;
  }
  details.panel {
    padding-block: 0;
  }
  ul {
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    justify-content: space-between;
    gap: var(--sp-2);
    padding-block: var(--sp-2);
  }
  li span:last-child {
    flex: none;
  }
  @media (max-width: 880px) {
    table,
    tbody,
    tr,
    th {
      display: block;
    }
    thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    tr {
      padding-block: var(--sp-2);
    }
    td {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: var(--sp-1);
      padding-block: var(--sp-1);
    }
    td span {
      display: inline;
      text-align: start;
    }
  }
</style>
