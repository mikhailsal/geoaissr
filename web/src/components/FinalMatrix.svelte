<script lang="ts">
  import type { ClientViewState } from '$shared/protocol';
  import type { RoundGrowthSettings } from '$shared/storage-schemas';
  import type { ReplayStandings } from '../lib/replay-standings';
  import { countryFlag } from '../lib/country-flags';
  import { formatNumberRu, formatRoundsRu } from '../i18n/format';
  import Avatar from './Avatar.svelte';
  import ReplayPlace from './ReplayPlace.svelte';
  import ReplayScore from './ReplayScore.svelte';
  import CountryBonus from './CountryBonus.svelte';
  import RoundGrowthTag from './RoundGrowthTag.svelte';

  let {
    fin,
    roundNums,
    replayStandings,
    growth,
    onInspect,
    onReplay,
  }: {
    fin: NonNullable<ClientViewState['final']>;
    roundNums: number[];
    replayStandings: ReplayStandings;
    growth: RoundGrowthSettings;
    onInspect: (trigger: HTMLButtonElement, roundNumber: number, id: string) => void;
    onReplay: (round: number) => void;
  } = $props();
  let cumulative = $state(false);
  const rounds = $derived(new Map(fin.rounds.map((round) => [round.roundNumber, round])));
</script>

<section class="panel matrix-wrap" aria-label="Очки по раундам">
  <header class="matrix-heading">
    <h2>Очки по раундам</h2>
    <div class="tabs" role="group" aria-label="Основной счёт">
      <button
        aria-pressed={!cumulative}
        onclick={() => {
          cumulative = false;
        }}>По раундам</button
      >
      <button
        aria-pressed={cumulative}
        onclick={() => {
          cumulative = true;
        }}>Накопительно</button
      >
    </div>
    <p>Счёт после раунда · + за раунд · место и его изменение</p>
  </header>
  <div class="table-scroll">
    <table class="rounds-matrix" class:by-round={!cumulative}>
      <thead>
        <tr>
          <th scope="col" class="sticky-col">Участник</th>
          {#each roundNums as rn (rn)}
            {@const round = rounds.get(rn)}
            {@const flag = round && countryFlag(round.countryNameRu)}
            <th scope="col" aria-label={`Раунд ${rn}`}>
              {#if round}
                <button
                  class="round-link"
                  title={round.countryNameRu}
                  aria-label={`Открыть разбор · ${round.countryNameRu} · Р${rn}`}
                  onclick={() => {
                    onReplay(rn);
                  }}
                >
                  {#if flag}<img src={flag} alt="" width="20" height="15" />{/if}
                  Р{rn}
                </button>
              {:else}Р{rn}{/if}
              <div class="growth"><RoundGrowthTag roundNumber={rn} settings={growth} /></div>
            </th>
          {/each}
          <th scope="col">Итого</th>
        </tr>
      </thead>
      <tbody>
        {#each fin.standings as row (row.id)}
          <tr>
            <td class="sticky-col">
              <div class="who">
                <span class="rk">#{row.rank}</span>
                <Avatar
                  wins6h={row.wins6h}
                  name={row.name}
                  colorId={row.color}
                  isAi={row.isAi}
                  size="sm"
                />
                <span class="participant-name"
                  >{row.name}<small>{formatRoundsRu(row.answeredRounds)} с ответом</small>
                  <b class="mobile-total">{formatNumberRu(row.totalScore)}</b></span
                >
              </div>
            </td>
            {#each roundNums as rn (rn)}
              {@const cell = row.perRound.find((pr) => pr.roundNumber === rn)}
              {@const standing = replayStandings.get(rn)?.get(row.id)}
              {@const result = rounds.get(rn)?.entries.find((e) => e.id === row.id)}
              {#snippet score()}
                <ReplayScore total={standing?.totalScore} earned={cell?.score ?? undefined} />
                <ReplayPlace {standing} />
                <CountryBonus points={result?.countryBonusPoints} />
              {/snippet}
              <td class:best={cumulative ? standing?.rank === 1 : result?.rank === 1}>
                {#if row.isAi && cell?.played && cell.score !== null}
                  <button
                    type="button"
                    class="cell-btn"
                    title="Открыть мысли бота в этом раунде"
                    onclick={(e) => {
                      onInspect(e.currentTarget, rn, row.id);
                    }}
                  >
                    {@render score()}
                  </button>
                {:else}
                  <div class="cell-static">{@render score()}</div>
                {/if}
              </td>
            {/each}
            <td><strong>{formatNumberRu(row.totalScore)}</strong></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .matrix-wrap {
    padding: var(--sp-3);
    --replay-score-size: var(--text-base);
  }

  .matrix-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--sp-2);
    padding: var(--sp-1) var(--sp-2) var(--sp-2);
  }

  .matrix-heading h2 {
    margin: 0;
    font: 650 var(--text-lg) / 1.3 var(--font-display);
  }

  .matrix-heading p {
    flex-basis: 100%;
    margin: var(--sp-1) 0 0;
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }

  .table-scroll {
    overflow-x: auto;
  }

  .rounds-matrix {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
  }

  .rounds-matrix th,
  .rounds-matrix td {
    padding: var(--sp-2);
    border-bottom: 1px solid var(--line);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .rounds-matrix th:first-child,
  .rounds-matrix td:first-child {
    text-align: left;
  }

  .sticky-col {
    position: sticky;
    left: 0;
    background-color: var(--asphalt-800);
    z-index: 2;
  }

  .who {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
  }

  .participant-name {
    min-inline-size: 4ch;
    font-weight: 650;
    overflow-wrap: anywhere;
  }

  .rk {
    font-family: var(--font-display);
    color: var(--paint);
    white-space: nowrap;
  }

  .cell-static,
  .cell-btn {
    display: inline-grid;
    justify-items: end;
    gap: 2px;
    background: transparent;
    border: 0;
    border-radius: var(--radius-sm);
  }

  .cell-btn {
    min-height: var(--control-h);
    min-width: var(--control-h);
    padding: var(--sp-1);
    cursor: pointer;
    border: 1px solid var(--line);
  }

  .cell-btn:hover {
    border-color: var(--paint);
  }

  .tabs {
    display: flex;
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--asphalt-900);
    padding: 2px;
  }
  button {
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    font-size: var(--text-xs);
  }
  .tabs button:hover,
  button[aria-pressed='true'],
  .round-link:hover {
    background: var(--asphalt-700);
  }
  .tabs button {
    padding-inline: var(--sp-3);
  }
  .round-link {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
  }
  .round-link img {
    border-radius: 2px;
  }
  .growth,
  small {
    display: block;
    font-size: var(--text-xs);
    color: var(--paper-dim);
    font-weight: 400;
  }
  .mobile-total {
    display: none;
  }
  .best :global(.total) {
    color: var(--paint);
  }
  .by-round td :global(.total) {
    font-size: var(--text-xs);
    font-weight: 400;
    color: var(--paper-dim);
  }
  .by-round td :global(.earned) {
    order: -1;
    font-size: var(--text-base);
    font-weight: 700;
    color: var(--paper);
  }
  .by-round td.best :global(.earned) {
    color: var(--paint);
  }
  .cell-btn {
    color: var(--paper);
  }
  .rounds-matrix td:last-child {
    font-family: var(--font-display);
  }
  @media (max-width: 680px) {
    .matrix-wrap {
      padding: var(--sp-2);
    }
    .mobile-total {
      display: block;
    }
    .sticky-col {
      max-width: 135px;
    }
    .who {
      flex-wrap: wrap;
    }
    .participant-name {
      width: 100%;
    }
    .rounds-matrix td:last-child {
      font-family: var(--font-ui);
    }
    .rounds-matrix td :global(.bonus) {
      max-width: 5.2em;
      flex-direction: column;
      align-items: end;
      gap: 0;
      overflow-wrap: anywhere;
    }
    .rounds-matrix td :global(.bonus svg) {
      display: none;
    }
    .growth {
      white-space: normal;
    }
  }
  @media (max-width: 420px) {
    .matrix-heading,
    .rounds-matrix th,
    .rounds-matrix td {
      padding-inline: var(--sp-1);
    }
  }
</style>
