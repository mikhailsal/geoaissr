<script lang="ts">
  import { resultText } from '../i18n/results';
  import { countryLabel } from '../i18n/geography';

  import GhostBadge from './GhostBadge.svelte';
  import { Flag } from '@lucide/svelte';
  import type { MatchResults } from '../lib/match-results';
  import type { RoundGrowthSettings } from '$shared/storage-schemas';
  import type { ReplayStandings } from '../lib/replay-standings';
  import { countryFlag } from '../lib/country-flags';
  import { formatNumber } from '../i18n/format';
  import { formatRoundCamera } from '../i18n/messages';
  import DamageResult from './DamageResult.svelte';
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
    fin: MatchResults;
    roundNums: number[];
    replayStandings: ReplayStandings;
    growth?: RoundGrowthSettings;
    onInspect: (trigger: HTMLButtonElement, roundNumber: number, id: string) => void;
    onReplay: (round: number) => void;
  } = $props();
  function cellsByRound(row: MatchResults['standings'][number]) {
    return new Map(row.perRound.map((cell) => [cell.roundNumber, cell]));
  }

  const damageMode = $derived(fin.winCondition === 'damage');
  const rounds = $derived(new Map(fin.rounds.map((round) => [round.roundNumber, round])));
  const hasBonus = $derived(
    fin.rounds.some((r) => r.entries.some((entry) => entry.countryBonusPoints !== undefined)),
  );
</script>

<section class="panel matrix-wrap" aria-label={resultText.matrix}>
  <header>
    <h2>{resultText.matrix}</h2>
    {#if damageMode}<span class="explanation">{resultText.survival}</span>{/if}
    {#if hasBonus}<small><Flag size={14} aria-hidden="true" /> {resultText.bonus}</small>{/if}
  </header>
  <div class="table-scroll" class:dense={fin.standings.length > 6}>
    <table class="rounds-matrix" style:--count={roundNums.length}>
      <colgroup>
        <col class="person" />
        {#each roundNums as rn (rn)}<col class="round" />{/each}
        <col class="result" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col" class="sticky-col">{resultText.player}</th>
          {#each roundNums as rn (rn)}
            {@const round = rounds.get(rn)}
            {@const flag = round && countryFlag(round.countryName)}
            {@const camera = round?.camera && formatRoundCamera(round.camera)}
            <th
              scope="col"
              aria-label={camera
                ? `${resultText.round} ${rn} · ${camera}`
                : `${resultText.round} ${rn}`}
            >
              {#if round}
                {@const country = countryLabel(round.countryName)}
                <button
                  class="round-link"
                  title={country}
                  aria-label={resultText.openReplay(country, rn)}
                  onclick={() => {
                    onReplay(rn);
                  }}
                >
                  {#if flag}<img data-country-flag src={flag} alt="" width="20" height="15" />{/if}
                  {resultText.shortRound}{rn}
                </button>
                {#if camera}<div class="camera">{camera}</div>{/if}
              {:else}{resultText.shortRound}{rn}{/if}
              <div class="growth">
                <RoundGrowthTag compact roundNumber={rn} settings={growth} />
              </div>
            </th>
          {/each}
          <th scope="col">{resultText.sum}</th>
        </tr>
      </thead>
      <tbody>
        {#each fin.standings as row (row.id)}
          {@const seat = fin.damage?.find(({ id }) => id === row.id)}
          {@const cells = cellsByRound(row)}
          <tr>
            <td class="sticky-col">
              <div class="who">
                {#if !damageMode || seat}<span class="rk">#{row.rank}</span>{/if}
                <Avatar
                  dimmed={row.isGhost}
                  wins6h={row.isGhost ? undefined : row.wins6h}
                  name={row.name}
                  colorId={row.color}
                  isAi={row.isAi}
                  size="sm"
                />
                <span class="participant-name" title={row.name}
                  >{#if row.isGhost}<GhostBadge /><br />{/if}{row.name}
                  <b class="mobile-total">{formatNumber(row.totalScore)}</b></span
                >
              </div>
              {#if damageMode}
                <DamageResult
                  {seat}
                  maximum={fin.startingHealth}
                  total={row.totalScore}
                  contestScore={seat?.score}
                />
              {/if}
            </td>
            {#each roundNums as rn (rn)}
              {@const cell = cells.get(rn)}
              {@const standing = replayStandings.get(rn)?.get(row.id)}
              {@const result = rounds.get(rn)?.entries.find((e) => e.id === row.id)}
              {#snippet score()}
                <ReplayScore total={standing?.totalScore} earned={cell?.score ?? undefined} />
                {#if !damageMode || seat}<ReplayPlace {standing} />{/if}
                {#if standing?.damage}
                  {@const health = standing.damage}
                  <span class="hp">{formatNumber(health.health)} HP</span>
                  {#if health.damage}<span class="loss">−{formatNumber(health.damage)} HP</span
                    >{/if}
                  {#if health.eliminatedRound === rn}<span class="loss"
                      >{health.forfeitedRound ? resultText.left : resultText.knockout}</span
                    >{/if}
                {/if}
                <CountryBonus compact entry={result} />
              {/snippet}
              <td class:best={result?.rank === 1}>
                {#if row.isAi && result && cell?.score != null}
                  <button
                    type="button"
                    class="cell-btn"
                    aria-haspopup="dialog"
                    title={resultText.openThoughts}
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
            <td><strong>{formatNumber(row.totalScore)}</strong></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .matrix-wrap {
    min-width: 0;
    container-type: inline-size;
    padding: var(--sp-3);
    --replay-score-size: var(--text-xs);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--sp-2);
    padding: var(--sp-2);
  }
  h2 {
    margin: 0;
    font: 650 var(--text-lg) / 1.3 var(--font-display);
  }
  small {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    color: var(--ok);
    font-size: var(--text-xs);
  }
  .explanation,
  .hp,
  .loss {
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  .loss {
    color: var(--signal);
    white-space: nowrap;
  }
  .table-scroll {
    overflow-x: auto;
  }
  /* The same matrix is used for the live final and the statistics archive. */
  .dense {
    max-height: max(260px, 72dvh);
    scroll-padding-top: 6rem;
  }
  .dense th {
    position: sticky;
    top: 0;
    z-index: 3;
    background-color: var(--asphalt-800);
  }
  .dense th.sticky-col {
    z-index: 4;
  }
  .rounds-matrix {
    --person: clamp(160px, 17cqi, 240px);
    --result: clamp(82px, 8cqi, 120px);
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    font-variant-numeric: tabular-nums;
  }
  col.person {
    width: var(--person);
  }
  col.result {
    width: var(--result);
  }
  col.round {
    width: calc((100% - var(--person) - var(--result)) / var(--count));
  }
  th,
  td {
    padding: var(--sp-3) var(--sp-1);
    border-bottom: 1px solid var(--line);
    text-align: center;
    vertical-align: top;
  }
  th {
    padding-block: var(--sp-1) var(--sp-2);
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  th:first-child,
  th:last-child {
    padding-top: var(--sp-4);
  }
  .sticky-col {
    position: sticky;
    left: 0;
    background-color: var(--asphalt-800);
    text-align: left;
    z-index: 2;
  }
  td:first-child,
  td:last-child {
    vertical-align: middle;
  }
  th:last-child,
  td:last-child {
    text-align: right;
    padding-right: var(--sp-2);
    white-space: nowrap;
  }
  td:last-child {
    font: 650 var(--text-base)/1.3 var(--font-display);
  }
  .who {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
    max-width: var(--person);
    font-weight: 650;
  }
  .participant-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rk {
    color: var(--paint);
    white-space: nowrap;
  }
  .cell-static,
  .cell-btn {
    display: inline-grid;
    justify-items: center;
    vertical-align: top;
    gap: 3px;
    padding: var(--sp-1) 2px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
  }
  button {
    background: none;
    color: var(--paper);
    font-size: var(--text-xs);
  }
  .cell-btn {
    min-width: var(--control-h);
    border-color: var(--line);
  }
  .cell-btn:hover,
  .round-link:hover {
    border-color: var(--paint);
    background: var(--asphalt-700);
  }
  .round-link {
    display: inline-flex;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    align-items: center;
    justify-content: center;
    gap: var(--sp-1);
    padding: 0 var(--sp-1);
    white-space: nowrap;
    font-weight: 650;
  }
  .round-link img {
    border-radius: 2px;
  }
  .camera {
    text-wrap: balance;
    line-height: 1.3;
    padding-block: var(--sp-1);
  }
  .growth {
    font-size: var(--text-xs);
    font-weight: 500;
  }
  .mobile-total {
    display: none;
  }
  td :global(.scores) {
    text-align: center;
    gap: 3px;
  }
  td :global(.total) {
    font-weight: 400;
    color: var(--paper-dim);
  }
  td :global(.earned) {
    order: -1;
    font-size: var(--text-base);
    font-weight: 700;
    color: var(--paper);
  }
  td.best :global(.earned) {
    color: var(--paint);
  }
  @container (max-width: 960px) {
    .rounds-matrix {
      --person: 124px;
      --result: 70px;
    }
    .who {
      flex-wrap: wrap;
    }
    .participant-name {
      width: 100%;
      font-size: var(--text-xs);
    }
    th,
    td {
      padding-inline: 2px;
    }
    td:last-child {
      font-family: var(--font-ui);
    }
  }
  @container (max-width: 680px) {
    .rounds-matrix {
      --person: 100px;
      --result: 54px;
    }
    .mobile-total {
      display: block;
    }
    td:last-child,
    th:last-child {
      padding-right: 2px;
      font-size: var(--text-xs);
    }
    header {
      padding-inline: var(--sp-1);
    }
  }
  @media (max-width: 680px) {
    .matrix-wrap {
      padding: var(--sp-2);
    }
  }
</style>
