<script lang="ts">
  import { untrack } from 'svelte';
  import type { FinalRoundEntryView } from '$shared/final-results';
  import type { RoundResultEntryView } from '$shared/protocol';
  import { RU } from '../i18n/ru';
  import BotCard from './BotCard.svelte';

  let {
    entry,
    roundNumber,
    loadBotCard,
    onClose,
  }: {
    entry: FinalRoundEntryView;
    roundNumber: number;
    loadBotCard: (roundNumber: number, botId: string) => Promise<RoundResultEntryView | null>;
    onClose: () => void;
  } = $props();

  const botId = $derived(entry.id);
  let card = $state<Promise<RoundResultEntryView | null>>();

  function requestCard(round: number, id: string): void {
    card = loadBotCard(round, id);
  }

  $effect(() => {
    const round = roundNumber;
    const id = botId;
    untrack(() => {
      requestCard(round, id);
    });
  });
</script>

{#snippet dismiss()}
  <button type="button" class="btn" onclick={onClose}>{RU.results.hideWhyBtn}</button>
{/snippet}

{#await card}
  <p role="status">{RU.final.botCardPending}</p>
  {@render dismiss()}
{:then details}
  {#if details}
    <BotCard entry={{ ...details, ...entry }} {roundNumber} {onClose} />
  {:else if card}
    <p role="status">{RU.final.botCardFailed}</p>
    <button
      type="button"
      class="btn"
      onclick={() => {
        requestCard(roundNumber, botId);
      }}>Повторить</button
    >
    {@render dismiss()}
  {/if}
{/await}
