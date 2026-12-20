<script lang="ts">
  import CountryName from './CountryName.svelte';
  import { getParticipantColor } from '$shared/colors';
  import type { OpponentComparison, RoundComparison, StatisticsPlayer } from '$shared/statistics';
  import { formatNumberRu, formatRoundsRu } from '../i18n/format';

  let { comparisons, players }: { comparisons: OpponentComparison[]; players: StatisticsPlayer[] } =
    $props();
  const groups = [
    { id: 'all', name: 'Все соперники' },
    { id: 'people', name: 'Только люди' },
    { id: 'bots', name: 'Только ИИ' },
  ];
  const options = $derived.by(() => {
    const available = new Set(comparisons.map((c) => c.opponentId));
    const peers = players.filter((p) => available.has(p.id));
    const label = (p: StatisticsPlayer) => (p.isAi ? `${p.name} · ИИ` : p.name);
    const labels = peers.map((p) => {
      const name = label(p);
      const matches = peers.filter((other) => label(other) === name);
      if (matches.length === 1 && !groups.some((group) => group.name === name))
        return { id: p.id, name };
      const color = getParticipantColor(p.color).labelRu;
      const same = matches.filter((other) => other.color === p.color);
      const suffix = same.length > 1 ? ` №${same.indexOf(p) + 1}` : '';
      return { id: p.id, name: `${name} · ${color}${suffix}` };
    });
    return [...groups.filter((g) => available.has(g.id)), ...labels];
  });
  let selected = $state('all');
  const current = $derived(comparisons.find((row) => row.opponentId === selected));
  const countries = $derived(
    [...(current?.countries ?? [])].sort(
      (a, b) =>
        sortableDifference(b) - sortableDifference(a) ||
        b.rounds - a.rounds ||
        (a.country || '').localeCompare(b.country || '', 'ru'),
    ),
  );
  const ranked = $derived(countries.filter((c) => c.rounds >= 3));
  let expanded = $state(false);
  const visible = $derived(expanded ? countries : ranked);
  const leads = $derived(visible.filter((c) => difference(c) > 0));
  const trails = $derived(visible.filter((c) => difference(c) < 0).reverse());
  const ties = $derived(countries.filter((c) => difference(c) === 0));
  const unavailable = $derived(countries.filter((c) => !Number.isFinite(difference(c))));
  const signed = new Intl.NumberFormat('ru', {
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  });
  function difference(row: RoundComparison) {
    if (!Number.isFinite(row.myAverage) || !Number.isFinite(row.theirAverage)) return NaN;
    return row.myAverage - row.theirAverage;
  }
  function sortableDifference(row: RoundComparison) {
    const gap = difference(row);
    return Number.isFinite(gap) ? gap : 0;
  }
  function delta(row: RoundComparison) {
    const gap = difference(row);
    if (!Number.isFinite(gap)) return '—';
    return Math.abs(gap) > 0 && Math.abs(gap) < 0.1
      ? gap < 0
        ? '−<0,1'
        : '+<0,1'
      : signed.format(gap);
  }
</script>

{#snippet rows(list: OpponentComparison['countries'])}
  <ul>
    {#each list as row (row.country)}
      <li>
        <span
          ><CountryName name={row.country || 'Страна неизвестна'} /><small
            >{formatRoundsRu(row.rounds)}</small
          ></span
        >
        <strong class:positive={difference(row) > 0} class:negative={difference(row) < 0}
          >{delta(row)} очк.</strong
        >
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet rankings()}
  <div class="rankings">
    {#if leads.length}
      <div>
        <h3>Где вы впереди</h3>
        {@render rows(expanded ? leads : leads.slice(0, 3))}
      </div>
    {/if}
    {#if trails.length}
      <div class="trails">
        <h3>Где вы отстаёте</h3>
        {@render rows(expanded ? trails : trails.slice(0, 3))}
      </div>
    {/if}
    {#if expanded && ties.length}
      <div class="neutral">
        <h3>Поровну</h3>
        {@render rows(ties)}
      </div>
    {/if}
    {#if expanded && unavailable.length}
      <div class="neutral">
        <h3>Нет данных для сравнения</h3>
        {@render rows(unavailable)}
      </div>
    {/if}
  </div>
{/snippet}

<section class="panel" aria-label="Сравнение с соперниками">
  <header>
    <h2>Вы и соперники</h2>
    {#if current}
      <label
        >С кем сравнить
        <select bind:value={selected}>
          {#each options as option (option.id)}<option value={option.id}>{option.name}</option
            >{/each}
        </select>
      </label>
    {/if}
  </header>
  {#if current}
    <p>Сравниваем очки за точность в одних и тех же раундах. Без бонусов и роста.</p>
    <div aria-live="polite" aria-atomic="true">
      <div class="numbers">
        <div>
          Разница за раунд<strong
            class:positive={difference(current) > 0}
            class:negative={difference(current) < 0}>{delta(current)} очк.</strong
          >
        </div>
        <div>Вы в среднем<strong>{formatNumberRu(current.myAverage)}</strong></div>
        <div>
          {groups.some((g) => g.id === selected)
            ? 'Соперники в среднем'
            : 'Соперник в среднем'}<strong>{formatNumberRu(current.theirAverage)}</strong>
        </div>
      </div>
      <p class="rounds">
        Общих раундов: <b>{current.rounds}</b> · Вы впереди: <b>{current.ahead}</b> · Поровну:
        <b>{current.rounds - current.ahead - current.behind}</b>
        · Вы позади: <b>{current.behind}</b>
      </p>
    </div>
    <p>
      Берём только раунды, где ответили вы и хотя бы один выбранный соперник. Если их несколько,
      сравниваем со средним за этот раунд.
    </p>
    {#if !expanded}
      {#if leads.length || trails.length}
        {@render rankings()}
        <small>Разница в среднем за раунд. В подборках — от 3 общих раундов в стране.</small>
      {:else if !ranked.length}
        <p>Чтобы выделить сильные стороны, нужно хотя бы 3 общих раунда в одной стране.</p>
      {:else if ranked.every((row) => difference(row) === 0)}<p>
          В странах с 3 и более общими раундами средний результат одинаковый.
        </p>{/if}
    {/if}
    <details bind:open={expanded}>
      <summary>Разница по всем странам ({countries.length})</summary>
      {#if expanded}
        <small>Разница в среднем за раунд.</small>
        {@render rankings()}
      {/if}
    </details>
  {:else}
    <p>
      Сравнение появится, когда вы и соперник поставите метки в одном раунде и завершите партию.
    </p>
  {/if}
</section>

<style>
  section {
    padding: clamp(16px, 2vw, 24px);
    margin-block: var(--sp-8);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  header,
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
  }
  header {
    flex-wrap: wrap;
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
  label,
  small,
  p,
  .numbers {
    color: var(--paper-dim);
  }
  small,
  label,
  .numbers {
    font-size: var(--text-xs);
    display: block;
  }
  label {
    max-width: 100%;
  }
  select {
    display: block;
    width: 100%;
    max-width: 19rem;
    min-height: var(--control-h);
    margin-top: var(--sp-1);
    border: 1px solid var(--line);
    background: var(--asphalt-700);
    color: var(--paper);
    font: 500 var(--text-base) var(--font-ui);
    padding: var(--sp-2);
    border-radius: var(--radius-sm);
  }
  p {
    margin-top: var(--sp-2);
  }
  .numbers,
  .rankings {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--sp-4);
    margin-block: var(--sp-3);
  }
  .numbers {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    padding: var(--sp-3);
    background: var(--asphalt-700);
    border-radius: var(--radius-sm);
  }
  .numbers strong {
    display: block;
    color: var(--paper);
    font: 650 var(--text-lg)/1.4 var(--font-display);
  }
  strong.positive {
    color: var(--ok);
  }
  strong.negative {
    color: var(--signal);
  }
  .rounds b {
    color: var(--paper);
  }
  ul {
    padding: 0;
    list-style: none;
  }
  li,
  details {
    border-top: 1px solid var(--line);
  }
  li {
    padding-block: var(--sp-2);
  }
  li:first-child {
    margin-top: var(--sp-2);
  }
  li strong {
    flex: none;
  }
  summary {
    min-height: var(--control-h);
    align-content: center;
    cursor: pointer;
  }
  details {
    margin-top: var(--sp-3);
  }
  .trails {
    grid-column: -2 / -1;
  }
  .neutral,
  section > .rankings > :only-child {
    grid-column: 1/-1;
  }
  @media (max-width: 760px) {
    .numbers {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--sp-2);
    }
    .numbers > div:first-child {
      grid-column: 1/-1;
    }
    .numbers strong {
      font-size: var(--text-base);
    }
    .rankings {
      grid-template-columns: 1fr;
    }
    label,
    select {
      width: 100%;
      max-width: 100%;
    }
  }
</style>
