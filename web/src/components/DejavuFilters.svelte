<script lang="ts">
  import { dejavu } from '../i18n/lobby';
  import { CAMERA_MODES } from '$shared/camera';
  import { dejavuFiltersSchema, practicePresets, type DejavuFilters } from '$shared/dejavu';
  import { mapLabel } from '../i18n/geography';
  import { MAP_IDS } from '$shared/maps';
  import type { LobbySettingsPatch } from '$shared/protocol';
  import { UI } from '../i18n/messages';
  import { ghostTitle } from '../lib/ghost';

  interface Props {
    filters: DejavuFilters;
    group: boolean;
    canEdit: boolean;
    onUpdateLobby: (patch: LobbySettingsPatch) => void;
  }
  let { filters, group, canEdit, onUpdateLobby }: Props = $props();
  const labels = UI.historyFilters;
  const modes = {
    moving: UI.lobby.cameraMoving,
    stationary: UI.lobby.cameraStationary,
    nmpz: UI.lobby.cameraNmpz,
    blink: UI.lobby.cameraBlink,
  };
  const maps = [...MAP_IDS, 'ghost'] as const;
  const fields = ['minDays', 'missOverKm', 'confirmAfterSec', 'encounters'] as const;
  const groups = ['any', 'majority', 'all'] as const;
  let invalid = $state(false);

  function replace(dejavuFilters: DejavuFilters) {
    invalid = false;
    onUpdateLobby({ dejavuFilters });
  }

  function commit(field: (typeof fields)[number], input: HTMLInputElement) {
    const { [field]: _current, ...rest } = filters;
    const next = input.value === '' ? rest : { ...rest, [field]: input.valueAsNumber };
    if (!input.validity.valid || !dejavuFiltersSchema.safeParse(next).success) {
      input.value = String(filters[field] ?? '');
      invalid = true;
      return;
    }
    replace(next);
  }
</script>

<details data-testid="dejavu-filters">
  <summary>{labels.title}</summary>
  <fieldset class="rules" disabled={!canEdit}>
    {#if canEdit}
      <div class="choices">
        {#each Object.entries(practicePresets) as [name, preset] (name)}
          <button
            type="button"
            class="btn"
            onclick={() => {
              replace(preset);
            }}>{dejavu.preset(name)}</button
          >
        {/each}
        <button
          type="button"
          class="btn"
          onclick={() => {
            replace({});
          }}>{labels.reset}</button
        >
      </div>
    {/if}
    <p class="hint">{labels.hint}</p>
    {#if invalid}<p class="err-msg" role="alert">{labels.invalid}</p>{/if}
    <div class="numbers">
      {#each fields as field (field)}
        {@const integer = field === 'minDays' || field === 'encounters'}
        <label class="field">
          <span class="lbl">{labels[field]}</span>
          <input
            class="field-input"
            type="number"
            min={integer ? 1 : 0}
            step={integer ? 1 : 'any'}
            placeholder="—"
            value={filters[field] ?? ''}
            onchange={(e) => {
              commit(field, e.currentTarget);
            }}
            onblur={(e) => {
              if (e.currentTarget.validity.badInput) commit(field, e.currentTarget);
            }}
          />
        </label>
      {/each}
    </div>
    <label
      ><input
        type="checkbox"
        checked={filters.wrongCountry ?? false}
        onchange={(e) => {
          replace({ ...filters, wrongCountry: e.currentTarget.checked });
        }}
      />
      {labels.wrongCountry}</label
    >
    <fieldset>
      <legend>{labels.modes}</legend>
      <div class="choices">
        {#each CAMERA_MODES as mode (mode)}
          <label
            ><input
              type="checkbox"
              checked={filters.modes?.includes(mode) ?? false}
              onchange={(e) => {
                const checked = e.currentTarget.checked;
                replace({
                  ...filters,
                  modes: CAMERA_MODES.filter((id) =>
                    id === mode ? checked : filters.modes?.includes(id),
                  ),
                });
              }}
            />
            {modes[mode]}</label
          >
        {/each}
      </div>
    </fieldset>
    <fieldset>
      <legend>{labels.maps}</legend>
      <div class="choices">
        {#each maps as map (map)}
          <label
            ><input
              type="checkbox"
              checked={filters.maps?.includes(map) ?? false}
              onchange={(e) => {
                const checked = e.currentTarget.checked;
                replace({
                  ...filters,
                  maps: maps.filter((id) => (id === map ? checked : filters.maps?.includes(id))),
                });
              }}
            />
            {map === 'ghost' ? ghostTitle : mapLabel(map)}</label
          >
        {/each}
      </div>
    </fieldset>
    {#if group}
      <label class="field">
        <span class="lbl">{labels.people}</span>
        <select
          class="field-select"
          value={filters.people ?? 'any'}
          onchange={(e) => {
            const people = groups.find((id) => id === e.currentTarget.value);
            replace({ ...filters, people });
          }}
        >
          {#each groups as id (id)}<option value={id}>{labels[id]}</option>{/each}
        </select>
      </label>
    {/if}
  </fieldset>
</details>

<style>
  summary {
    cursor: pointer;
    font-weight: 600;
  }
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .rules {
    display: grid;
    gap: 14px;
    padding-top: 12px;
  }
  .numbers {
    display: grid;
    gap: 10px;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 14px;
  }
  legend {
    padding: 0 0 6px;
    font-weight: 600;
  }
  .btn {
    height: auto;
    white-space: normal;
  }
</style>
