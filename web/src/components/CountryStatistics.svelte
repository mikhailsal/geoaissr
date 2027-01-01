<script lang="ts">
  import { stats } from '../i18n/statistics';
  import { compareCountries } from '../lib/statistics';

  import CountryName from './CountryName.svelte';
  import type { CountryStatistics } from '$shared/statistics';
  import { formatDistance, formatNumber } from '../i18n/format';
  let { countries, isSelf }: { countries: CountryStatistics[]; isSelf: boolean } = $props();
  const sorted = $derived(
    [...countries].sort(
      (a, b) =>
        (b.averageScore ?? 0) - (a.averageScore ?? 0) || compareCountries(a.country, b.country),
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
      .sort(
        (a, b) =>
          b.count - a.count ||
          compareCountries(a.target, b.target) ||
          compareCountries(a.country, b.country),
      ),
  );
</script>

{#snippet table(rows: CountryStatistics[])}
  <table>
    <thead
      ><tr
        ><th scope="col">{stats.country}</th><th scope="col">{stats.appearances}</th><th scope="col"
          >{stats.countryCorrect}</th
        ><th scope="col">{stats.medianError}</th><th scope="col">{stats.pointsPerRound}</th></tr
      ></thead
    >
    <tbody>
      {#each rows as row (row.country)}
        <tr>
          <th scope="row"><CountryName name={row.country} /></th>
          <td><span>{stats.appearances}</span>{stats.times(row.rounds)}</td>
          <td
            ><span>{stats.countryCorrect}</span>{#if row.countryAttempts}{formatNumber(
                row.countryHits,
              )}
              {stats.outOf}
              {formatNumber(row.countryAttempts)}
              · {Math.round(
                (100 * row.countryHits) / row.countryAttempts,
              )}%{:else}{stats.noData}{/if}</td
          >
          <td
            ><span>{stats.medianError}</span>{row.medianDistanceKm === null
              ? '—'
              : formatDistance(row.medianDistanceKm)}</td
          >
          <td
            ><span>{stats.pointsPerRound}</span><strong
              >{row.averageScore === null ? '—' : formatNumber(row.averageScore)}</strong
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
        ><span>{formatNumber(item.count)} {stats.outOf} {formatNumber(item.attempts)}</span>
      </li>
    {/each}
  </ul>
{/snippet}

<section aria-label={stats.countryResults}>
  <h2>{stats.byCountry}</h2>
  <p>
    {stats.appearancesNote}
  </p>
  {#if strong.length}
    <p>
      {stats.countryScores}
    </p>
    <section class="panel">
      <h3>{stats.strongCountries}</h3>
      {@render table(strong)}
    </section>
    {#if weak.length}<section class="panel">
        <h3>{stats.weakCountries}</h3>
        {@render table(weak)}
      </section>{/if}
  {:else}
    <p>{stats.countryThreshold}</p>
  {/if}
  {#if sorted.length}
    <details class="panel">
      <summary>{stats.allCountries} ({sorted.length})</summary>{@render table(sorted)}
    </details>
  {/if}
  {#if isSelf && mixups.length}
    <section class="panel">
      <h3>{stats.mixups}</h3>
      <p>
        {stats.mixupNote}
      </p>
      {@render mistakes(mixups.slice(0, 3))}
      {#if mixups.length > 3}<details>
          <summary>{stats.more(mixups.length - 3)}</summary>{@render mistakes(mixups.slice(3))}
        </details>{/if}
      <small>{stats.ambiguous}</small>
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
