<script lang="ts">
  import { unavailableHarness } from '../i18n/bots';

  import type { HarnessCatalogEntry } from '$shared/protocol';
  import { EFFORT_LEVELS } from '$shared/bot-tools';
  import { eyesEffortOf } from '$shared/play-style';
  import type { BotSlotConfig } from '$shared/storage-schemas';
  import { EFFORT_LABELS, UI } from '../i18n/messages';

  /** Where the eyes of a Detective run: on the brain's model, or on a harness and model of their own. */
  interface Props {
    config: BotSlotConfig;
    availableHarnesses: readonly HarnessCatalogEntry[];
    isHost: boolean;
    onUpdate: (patch: Record<string, unknown>) => void;
  }

  let { config: slot, availableHarnesses, isHost, onUpdate }: Props = $props();

  const SAME_AS_BRAIN = '__brain__';
  const harnessValue = $derived(slot.eyes?.harness ?? SAME_AS_BRAIN);
  const catalogModels = $derived(
    availableHarnesses.find((h) => h.id !== 'api' && h.id === slot.eyes?.harness)?.models ?? [],
  );
  // A model the catalog no longer lists stays selectable while the eyes still use it.
  const modelChoices = $derived(
    slot.eyes && !catalogModels.includes(slot.eyes.model)
      ? [slot.eyes.model, ...catalogModels]
      : catalogModels,
  );
</script>

<fieldset class="eyes slot-group">
  <legend class="slot-label">{UI.playStyle.eyesLegend}</legend>
  <div class="slot-row">
    <label class="slot-field">
      <span class="slot-label">{UI.playStyle.eyesHarness}</span>
      <select
        class="field-select"
        disabled={!isHost}
        value={harnessValue}
        onchange={(e) => {
          const value = e.currentTarget.value;
          onUpdate({ eyes: value === SAME_AS_BRAIN ? null : { harness: value } });
        }}
      >
        <option value={SAME_AS_BRAIN}
          >{UI.playStyle.eyesSameAsBrain(slot.harness, slot.model)}</option
        >
        {#each availableHarnesses.filter((entry) => entry.id !== 'api') as h (h.id)}
          <option value={h.id} disabled={!h.available}>
            {h.id}{h.available ? '' : unavailableHarness(h.reason)}
          </option>
        {/each}
      </select>
    </label>

    {#if slot.eyes && slot.eyes.harness !== 'api'}
      {@const eyes = slot.eyes}
      <label class="slot-field">
        <span class="slot-label">{UI.playStyle.eyesModel}</span>
        <select
          class="field-select"
          disabled={!isHost}
          value={eyes.model}
          onchange={(e) => {
            onUpdate({ eyes: { harness: eyes.harness, model: e.currentTarget.value } });
          }}
        >
          {#each modelChoices as m (m)}
            <option value={m}>{m}</option>
          {/each}
        </select>
      </label>
    {/if}

    <label class="slot-field">
      <span class="slot-label">{UI.playStyle.eyesEffort}</span>
      <select
        class="field-select"
        disabled={!isHost}
        value={eyesEffortOf(slot)}
        onchange={(e) => {
          onUpdate({ eyesEffort: e.currentTarget.value });
        }}
      >
        {#each EFFORT_LEVELS as lvl (lvl)}
          <option value={lvl}>{EFFORT_LABELS[lvl]}</option>
        {/each}
      </select>
    </label>
  </div>
  <span class="slot-hint">{UI.playStyle.eyesHint}</span>
</fieldset>

<style>
  .eyes {
    margin: 0;
    padding: var(--sp-2) var(--sp-3) var(--sp-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
  }
</style>
