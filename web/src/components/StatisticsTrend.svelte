<script module lang="ts">
  export interface TrendRange {
    limit: number;
    loading: boolean;
    error: boolean;
    select: (count: number) => void;
  }
</script>

<script lang="ts">
  import SegmentedControl from './SegmentedControl.svelte';
  import type { StatisticsMatch, CountryStatistics } from '$shared/statistics';
  import { formatNumberRu, formatDistanceRu, pluralizeRu, formatRoundsRu } from '../i18n/format';
  import { formatMatchDate, formatStatsMode } from '../lib/statistics';
  import { getRegionLabelRu } from '$shared/regions';
  import CountryName from './CountryName.svelte';

  let {
    matches,
    total,
    range,
    countries,
    onOpen,
  }: {
    matches: StatisticsMatch[];
    total: number;
    range: TrendRange;
    countries: CountryStatistics[];
    onOpen: (id: string) => void;
  } = $props();
  const metrics = ['Очки', 'Дистанция', 'Страны'].map((label, value) => ({ label, value }));
  const descriptions = ['Очков за раунд', 'Средняя дистанция', 'В нужной стране'];
  let metric = $state(0);
  const choices = $derived([5, 12, 30, 50].filter((size) => size < total));
  const games = $derived(matches.slice(0, range.limit).reverse());
  const expanding = $derived(range.limit > matches.length && matches.length < total);
  const leaders = $derived(
    countries
      .filter((c) => c.rounds >= 3 && c.averageScore !== null)
      .sort(
        (a, b) =>
          (b.averageScore ?? 0) - (a.averageScore ?? 0) || a.country.localeCompare(b.country, 'ru'),
      )
      .slice(0, 5),
  );
  const highest = $derived(Math.max(1, ...leaders.map((c) => c.averageScore ?? 0)));
  function measure(game: StatisticsMatch, index: number) {
    const m = game.metrics;
    if (!m) return null;
    if (index === 0) return m.averageScore;
    if (index === 1) return m.averageDistanceKm;
    return m.countryAttempts ? (100 * m.countryHits) / m.countryAttempts : null;
  }
  function format(value: number) {
    if (metric === 1) return formatDistanceRu(value);
    return formatNumberRu(value) + (metric === 2 ? '%' : '');
  }
  const latest = $derived(games.at(-1));
  const oldest = $derived(games[0]);
  const values = $derived(games.map((g) => measure(g, metric)));
  const high = $derived(
    metric === 2 ? 100 : values.reduce<number>((max, v) => Math.max(max, v ?? 0), 1),
  );
  const points = $derived(
    games.map((game, i) => {
      const value = values[i] ?? null;
      return {
        game,
        x: games.length === 1 ? 50 : 5 + (90 * i) / (games.length - 1),
        y: value === null ? null : 90 - (80 * value) / high,
        label: value === null ? 'Нет данных' : format(value),
      };
    }),
  );
</script>

<div class="charts">
  <section class="panel" aria-label="Динамика результатов">
    <header>
      <div class="range">
        <h2>Динамика</h2>
        {#if choices.length}
          <select
            class="field-select"
            aria-label="Количество игр на графике"
            value={Math.min(range.limit, total)}
            disabled={range.loading}
            onchange={(e) => range.select(Number(e.currentTarget.value))}
          >
            {#each choices as size (size)}
              <option value={size}>Последние {size} игр</option>
            {/each}
            <option value={total}>Все игры ({total})</option>
          </select>
        {:else}
          <small>{pluralizeRu(total, 'игра', 'игры', 'игр')}</small>
        {/if}
      </div>
      <SegmentedControl label="Показатель графика" options={metrics} bind:value={metric} />
    </header>
    {#if expanding && range.loading}
      <p role="status">Загружаем игры…</p>
    {:else if expanding && range.error}
      <p role="alert">
        Не удалось загрузить игры.
        <button class="btn" onclick={() => range.select(range.limit)}>Повторить</button>
      </p>
    {/if}
    <div class="sub">
      {descriptions[metric]}{#if metric === 0}
        · с бонусами за страну и пропусками{/if}
    </div>
    {#if values.some((v) => v !== null)}
      <div class="plot">
        <div class="axis" aria-hidden="true">
          {#each [high, high / 2, 0] as tick, i (i)}<span>{format(tick)}</span>{/each}
        </div>
        <div
          class="graph"
          class:dense={games.length > 20}
          style:--spacing={90 / Math.max(1, games.length - 1) + '%'}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {#each [10, 50, 90] as y (y)}
              <line x1="0" x2="100" y1={y} y2={y} />
            {/each}
            {#each points as point, i (point.game.id)}
              {@const prev = points[i - 1]}
              {#if prev && prev.y !== null && point.y !== null}
                <line class="segment" x1={prev.x} y1={prev.y} x2={point.x} y2={point.y} />
              {/if}
            {/each}
          </svg>
          {#each points as point, i (point.game.id)}
            {#if point.y !== null}
              {@const date = formatMatchDate(point.game.endedAt)}
              <button
                class="point"
                style:left={`${point.x}%`}
                style:top={`${point.y}%`}
                class:last={i === points.length - 1}
                aria-label={`Открыть игру ${date} · ${descriptions[metric]} · ${point.label}`}
                onclick={() => {
                  onOpen(point.game.id);
                }}
              >
                <span class="tip" class:right={point.x > 50}>{date}<br />{point.label}</span>
              </button>
            {/if}
          {/each}
        </div>
      </div>
      <div class="dates">
        {#if oldest && games.length > 1}<span>{formatMatchDate(oldest.endedAt)}</span>{/if}
        {#if latest}<span>{formatMatchDate(latest.endedAt)} · <b>{points.at(-1)?.label}</b></span
          >{/if}
      </div>
    {:else}<p>Для этого показателя нет данных.</p>{/if}
  </section>
  <section class="panel">
    <header>
      <h2>Лучшие страны</h2>
      <small>Очков за раунд</small>
    </header>
    {#each leaders as country (country.country)}
      <div class="country">
        <strong><CountryName name={country.country} /></strong>
        <small>{formatRoundsRu(country.rounds)}</small>
        <div class="bar">
          <i style:width={`${(100 * (country.averageScore ?? 0)) / highest}%`}></i>
        </div>
        <b>{formatNumberRu(country.averageScore ?? 0)}</b>
      </div>
    {:else}<p>Рейтинг появится после трёх раундов в одной стране.</p>{/each}
    {#if leaders.length}<small>От 3 раундов · с бонусами и пропусками</small>{/if}
  </section>
</div>

<section class="recent" aria-label="Недавние партии">
  <h2>Недавние партии</h2>
  <div class="cards">
    {#each matches.slice(0, 4) as game (game.id)}
      <button
        class="panel card"
        onclick={() => {
          onOpen(game.id);
        }}
      >
        <span class="art"></span>
        <span class="info">
          <small>{formatMatchDate(game.endedAt)}</small>
          <strong
            >{formatStatsMode(game)} · <CountryName name={getRegionLabelRu(game.region)} /></strong
          >
          <span
            >{formatRoundsRu(game.playedRounds)}{game.playedRounds < game.plannedRounds
              ? ` из ${game.plannedRounds}`
              : ''}</span
          >
          <span
            ><b>{formatNumberRu(game.score)}</b> · {game.rank}-е место{game.roundGrowth
              ? ' · с ростом очков'
              : ''}</span
          >
        </span>
      </button>
    {/each}
  </div>
</section>

<style>
  .recent {
    padding: 0;
    margin-bottom: var(--sp-8);
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 238px), 1fr));
    gap: var(--sp-3);
    margin-top: var(--sp-3);
  }
  button.card {
    display: block;
    overflow: hidden;
    padding: 0;
    text-align: left;
    border: 1px solid var(--line);
    background: var(--asphalt-800);
    border-radius: var(--radius-md);
  }
  .card:hover {
    border-color: var(--paint);
  }
  .art {
    display: block;
    height: 104px;
    background: url('../assets/rooms/sunset.svg') center/cover;
  }
  .card:nth-child(2) .art {
    background-image: url('../assets/rooms/canyon.svg');
  }
  .card:nth-child(3) .art {
    background-image: url('../assets/rooms/aurora.svg');
  }
  .card:nth-child(4) .art {
    background-image: url('../assets/rooms/coast.svg');
  }
  .info {
    padding: var(--sp-3);
    display: grid;
    gap: var(--sp-1);
    overflow-wrap: anywhere;
  }
  .info strong {
    font-size: var(--text-base);
  }
  .info b {
    color: var(--paint);
  }
  @container (max-width:500px) {
    .cards {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .art {
      height: 76px;
    }
    .info {
      padding: var(--sp-2);
    }
    .info strong {
      font-size: var(--text-xs);
    }
  }

  .charts {
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
    gap: var(--sp-6);
    margin-bottom: var(--sp-8);
  }
  section {
    min-width: 0;
    padding: clamp(12px, 2vw, 24px);
    container-type: inline-size;
  }
  header,
  .range,
  .dates,
  .country {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
  }
  header,
  .dates {
    flex-wrap: wrap;
  }
  h2 {
    margin: 0;
    font: 650 var(--text-lg)/1.3 var(--font-display);
    letter-spacing: -0.035em;
  }
  small,
  .sub,
  .dates,
  .axis,
  p {
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  .range {
    flex-wrap: wrap;
    gap: var(--sp-3);
  }
  .field-select {
    width: auto;
    font-size: var(--text-xs);
    font-weight: 600;
  }
  .sub {
    margin: var(--sp-3) 0 var(--sp-1);
  }
  button {
    border: 0;
    border-radius: var(--radius-sm);
    font-size: var(--text-xs);
    background: transparent;
    padding-inline: var(--sp-3);
  }
  .plot {
    display: flex;
    gap: var(--sp-3);
    height: 180px;
  }
  .axis {
    display: flex;
    justify-content: space-between;
    flex-direction: column;
    text-align: end;
    padding: 8px 0;
  }
  .graph {
    position: relative;
    flex: 1;
  }
  svg {
    width: 100%;
    height: 100%;
  }
  line {
    stroke: var(--line);
    stroke-dasharray: 4 4;
    vector-effect: non-scaling-stroke;
  }
  .segment {
    stroke: var(--paint);
    stroke-width: 3;
    stroke-dasharray: none;
  }
  .point {
    position: absolute;
    transform: translate(-50%, -50%);
    width: min(var(--spacing), 44px);
    padding: 0;
    display: grid;
    place-items: center;
  }
  .point:before {
    content: '';
    box-sizing: border-box;
    width: 13px;
    height: 13px;
    background: var(--paint);
    border: 2px solid var(--asphalt-800);
    border-radius: 50%;
  }
  .dense .point:before {
    width: clamp(4px, 90%, 10px);
    height: auto;
    aspect-ratio: 1;
    border-width: 1px;
  }
  .dense .segment {
    stroke-width: 2;
  }
  .point:is(:hover, :focus-visible):before,
  .last:before {
    width: 17px;
    height: 17px;
  }
  .tip {
    display: none;
    position: absolute;
    left: 30%;
    top: 85%;
    width: max-content;
    max-width: 160px;
    color: var(--paper);
    background: var(--asphalt-900);
    border: 1px solid var(--line);
    padding: var(--sp-2);
    border-radius: var(--radius-sm);
  }
  .tip.right {
    left: auto;
    right: 30%;
  }
  .point:is(:hover, :focus-visible) {
    z-index: 1;
  }
  .point:is(:hover, :focus-visible) .tip {
    display: block;
  }
  .dates b {
    color: var(--paper);
  }
  .country {
    padding-block: var(--sp-3);
    border-bottom: 1px solid var(--line);
  }
  .country:last-of-type {
    margin-bottom: var(--sp-3);
  }
  .country strong {
    flex: 1;
    overflow-wrap: anywhere;
  }
  .country b {
    text-align: right;
    min-width: 5ch;
  }
  .bar {
    width: 22%;
    background: var(--line);
    height: 6px;
    border-radius: var(--radius-sm);
  }
  i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--ok);
  }
  @media (max-width: 900px), (min-width: 1000px) and (max-width: 1210px) {
    .charts {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @container (max-width:360px) {
    .bar {
      display: none;
    }
  }
</style>
