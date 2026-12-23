<script lang="ts">
  import type { CountryBonusDisplay } from '../lib/country-bonus';
  import type { ParticipantColorId } from '$shared/colors';
  import { formatDistanceRu } from '../i18n/format';
  import type { ReplayStanding } from '../lib/replay-standings';
  import Avatar from './Avatar.svelte';
  import CountryBonus from './CountryBonus.svelte';
  import ReplayPlace from './ReplayPlace.svelte';
  import ReplayScore from './ReplayScore.svelte';

  let {
    id,
    player,
    answer,
    standing,
    selected,
    onclick,
  }: {
    id: string;
    player: { name: string; color: ParticipantColorId; isAi: boolean };
    answer?: CountryBonusDisplay & {
      lat: number | null;
      lng: number | null;
      roundScore: number;
      distanceKm: number | null;
    };
    standing?: ReplayStanding;
    selected: boolean;
    onclick: () => void;
  } = $props();

  const canInspect = $derived(
    answer && (player.isAi || (answer.lat !== null && answer.lng !== null)),
  );
</script>

<button type="button" class="answer" {id} disabled={!canInspect} aria-pressed={selected} {onclick}>
  <span class="identity">
    <Avatar name={player.name} colorId={player.color} isAi={player.isAi} size="sm" />
    <span class="who">
      <strong>{player.name}</strong>
      <small>
        {#if player.isAi}ИИ ·
        {:else}<span class="sr-only">Игрок </span>{/if}
        {#if !answer}
          Данные раунда не сохранились
        {:else if answer.distanceKm === null}
          Без ответа
        {:else}
          {formatDistanceRu(answer.distanceKm)}
        {/if}
      </small>
      <CountryBonus entry={answer} />
    </span>
  </span>
  <span class="place"><ReplayPlace {standing} /></span>
  <ReplayScore total={standing?.totalScore} earned={answer?.roundScore} />
</button>

<style>
  .answer {
    display: grid;
    grid-template-columns: 3rem minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--sp-2);
    width: 100%;
    min-height: var(--control-h);
    padding: var(--sp-2);
    border: 1px solid transparent;
    border-bottom-color: var(--line);
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    text-align: start;
    cursor: pointer;
  }
  .answer:hover:enabled,
  .answer[aria-pressed='true'] {
    background: var(--asphalt-700);
  }
  .answer:disabled {
    cursor: default;
  }
  .answer[aria-pressed='true'] {
    border-color: var(--paper-dim);
  }
  .identity {
    grid-area: 1 / 2;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-width: 0;
  }
  .place {
    grid-area: 1 / 1;
  }
  .who {
    overflow-wrap: anywhere;
  }
  small {
    display: block;
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
</style>
