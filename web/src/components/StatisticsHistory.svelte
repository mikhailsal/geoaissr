<script lang="ts">
  import { stats } from '../i18n/statistics';

  import StatisticsMatchMenu from './StatisticsMatchMenu.svelte';
  import type { StatisticsMatch, StatisticsUpdate } from '$shared/statistics';
  import { getRegionLabel } from '$shared/regions';
  import {
    formatMatchDate,
    formatStatsMode,
    formatStatsPlace,
    formatStatsRounds,
  } from '../lib/statistics';
  import { formatNumber, formatDistance } from '../i18n/format';
  import CountryName from './CountryName.svelte';
  let {
    matches,
    onOpen,
    excluded,
    disabled,
    onUpdate,
  }: {
    matches: StatisticsMatch[];
    onOpen: (id: string) => void;
    excluded: boolean;
    disabled: boolean;
    onUpdate: (update: StatisticsUpdate) => void;
  } = $props();
</script>

<section class="panel" aria-label={stats.results}>
  <table>
    <thead
      ><tr
        ><th scope="col">{stats.date}</th><th scope="col">{stats.mode}</th><th scope="col"
          >{stats.rounds}</th
        >
        <th scope="col">{stats.rank}</th><th scope="col">{stats.points}</th><th scope="col"
          >{stats.avgDistance}</th
        ><th scope="col">{stats.countryHits}</th>
        <th scope="col"><span class="sr-only">{stats.actions}</span></th></tr
      ></thead
    >
    <tbody>
      {#each matches as game (game.id)}
        {@const m = game.metrics}
        <tr>
          <th scope="row"
            ><button
              onclick={() => {
                onOpen(game.id);
              }}>{formatMatchDate(game.endedAt)}</button
            ></th
          >
          <td
            >{formatStatsMode(game)}<small><CountryName name={getRegionLabel(game.region)} /></small
            ></td
          >
          <td>{formatStatsRounds(game, 'count')}</td>
          <td>{formatStatsPlace(game)}</td>
          <td><strong>{formatNumber(game.score)}</strong></td>
          <td>{m?.averageDistanceKm != null ? formatDistance(m.averageDistanceKm) : '—'}</td>
          <td
            >{m?.countryAttempts
              ? `${formatNumber(m.countryHits)} ${stats.outOf} ${formatNumber(m.countryAttempts)}`
              : '—'}</td
          >
          <td><StatisticsMatchMenu {game} {excluded} {disabled} {onUpdate} /></td>
        </tr>
      {/each}
    </tbody>
  </table>
</section>

<style>
  section {
    overflow-x: auto;
    padding: var(--sp-2) var(--sp-4);
  }
  table {
    border-collapse: collapse;
    width: 100%;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    padding: var(--sp-3) var(--sp-2);
    border-bottom: 1px solid var(--line);
  }
  th:first-child,
  th:nth-child(2),
  td:nth-child(2) {
    text-align: left;
  }
  thead,
  small {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  small {
    display: block;
  }
  button {
    background: transparent;
    border: 0;
    text-align: left;
    padding: 0;
    font-weight: 600;
  }
  button:hover,
  strong {
    color: var(--paint);
  }
  tbody tr:last-child > * {
    border: 0;
  }
  @media (max-width: 999px) {
    section {
      display: none;
    }
  }
</style>
