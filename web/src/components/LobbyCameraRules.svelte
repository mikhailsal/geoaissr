<script lang="ts">
  import { CAMERA_MODES, selectedCameraModes, type CameraMode } from '$shared/camera';
  import type { ClientViewState, LobbySettingsPatch } from '$shared/protocol';
  import { RU } from '../i18n/ru';
  import { readLobbyNumber } from '../lib/lobby-number';

  interface Props {
    view: ClientViewState;
    canEdit: boolean;
    onUpdateLobby: (patch: LobbySettingsPatch) => void;
  }

  let { view, canEdit, onUpdateLobby }: Props = $props();
  const uid = $props.id();
  const labels = {
    moving: RU.lobby.cameraMoving,
    stationary: RU.lobby.cameraStationary,
    nmpz: RU.lobby.cameraNmpz,
    blink: RU.lobby.cameraBlink,
  };
  const hints = {
    moving: RU.lobby.cameraMovingHint,
    stationary: RU.lobby.cameraStationaryHint,
    nmpz: RU.lobby.cameraNmpzHint,
    blink: RU.lobby.cameraBlinkHint,
  };
  const selected = $derived(
    selectedCameraModes({ ...view, blink: view.blinkSeconds !== undefined }),
  );
  const blinkModes = ['moving', 'stationary', 'nmpz'] as const;
  const blinkMode = $derived(
    view.blinkNmpz ? 'nmpz' : view.blinkMoveEnabled === false ? 'stationary' : 'moving',
  );
  const single = $derived(selected.length === 1 ? selected[0] : undefined);
  const cycle = $derived(selected.map((mode) => labels[mode]).join(' → '));

  function toggle(mode: CameraMode, checked: boolean): void {
    const cameraModes = CAMERA_MODES.filter((id) =>
      id === mode ? checked : selected.includes(id),
    );
    if (cameraModes.length) onUpdateLobby({ cameraModes });
  }
</script>

<fieldset
  class="camera"
  disabled={!canEdit}
  aria-describedby={single ? `${uid}-single` : undefined}
>
  <legend>{RU.lobby.cameraMode}</legend>
  <div class="choices">
    {#each CAMERA_MODES as mode (mode)}
      <label class="option">
        <input
          type="checkbox"
          name={`${uid}-camera-mode`}
          value={mode}
          checked={selected.includes(mode)}
          disabled={single === mode}
          onchange={(e) => {
            toggle(mode, e.currentTarget.checked);
          }}
        />
        <span>{labels[mode]}</span>
      </label>
    {/each}
  </div>
  {#if single}
    <div class="hint" id={`${uid}-single`}>
      {#if single !== 'blink'}<p>{hints[single]}</p>{/if}
      {#if canEdit}
        <p>Чтобы сменить режим, сначала отметьте другой.</p>
      {:else if single === 'blink'}
        <p>Выбран один режим на всю партию.</p>
      {/if}
    </div>
  {:else}
    <fieldset class="order" aria-describedby={`${uid}-hint`}>
      <legend>Порядок раундов</legend>
      <div class="row">
        {#each [false, true] as shuffle (shuffle)}
          <label class="option">
            <input
              type="radio"
              name={`${uid}-order`}
              checked={(view.cameraShuffle ?? false) === shuffle}
              onchange={() => {
                onUpdateLobby({ cameraShuffle: shuffle });
              }}
            />
            <span>{shuffle ? 'В случайном порядке' : 'По очереди'}</span>
          </label>
        {/each}
      </div>
    </fieldset>
    <p class="hint" id={`${uid}-hint`}>
      {#if view.cameraShuffle}
        Каждый режим по разу, затем перемешиваем заново. Два одинаковых подряд не выпадут.
      {:else}
        По очереди: {cycle}. Затем сначала.
      {/if}
    </p>
    <details class="hint">
      <summary>Как работают режимы</summary>
      {#each CAMERA_MODES as mode (mode)}
        {#if mode !== 'blink' || !selected.includes('blink')}
          <p><strong>{labels[mode]}</strong> — {hints[mode]}</p>
        {/if}
      {/each}
    </details>
  {/if}
  {#if selected.includes('blink') && view.blinkSeconds !== undefined}
    {@const seconds = view.blinkSeconds}
    <fieldset class="blink" aria-describedby={`${uid}-blink`}>
      <legend>{RU.lobby.cameraBlink}</legend>
      <label class="duration">
        <span>{RU.lobby.blinkSeconds}</span>
        <input
          type="number"
          class="field-input"
          min={1}
          max={view.roundDurationSec - 1}
          value={seconds}
          onchange={(e) => {
            const value = readLobbyNumber(e.currentTarget, seconds, true);
            if (value !== null) onUpdateLobby({ blinkSeconds: value });
          }}
        />
      </label>
      <div class="row">
        {#each blinkModes as mode (mode)}
          <label class="option">
            <input
              type="radio"
              name={`${uid}-blink-mode`}
              value={mode}
              checked={blinkMode === mode}
              onchange={() => {
                onUpdateLobby({ blinkMoveEnabled: mode === 'moving', blinkNmpz: mode === 'nmpz' });
              }}
            />
            <span>{labels[mode]}</span>
          </label>
        {/each}
      </div>
      <p class="hint" id={`${uid}-blink`}>
        {#if blinkMode === 'nmpz'}
          Все увидят один неподвижный кадр. Когда он исчезнет, по-прежнему можно ставить точку и
          отвечать.
        {:else}
          {RU.lobby.cameraBlinkHint}
        {/if}
      </p>
    </fieldset>
  {/if}
</fieldset>

<style>
  fieldset {
    min-inline-size: 0;
    border: 0;
    margin: 0;
    padding: 0;
  }

  .camera {
    grid-column: 1 / -1;
  }

  legend,
  .hint {
    margin: 0;
    padding: 0;
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }

  .hint p {
    margin: 0;
  }

  summary {
    min-height: var(--control-h);
    align-content: center;
    color: var(--paper);
    font-weight: 650;
    cursor: pointer;
  }

  summary:focus-visible {
    outline: 2px solid var(--paint);
    outline-offset: 2px;
  }

  details p + p {
    margin-top: var(--sp-2);
  }

  .choices {
    display: grid;
    grid-template-columns: 3fr 3fr 2fr 2fr;
    gap: var(--sp-2);
    margin: var(--sp-2) 0;
  }

  .option,
  .duration {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: var(--control-h);
  }

  .option input {
    accent-color: var(--paint);
    margin: 0;
    min-height: 0;
    width: 1rem;
    height: 1rem;
    flex-shrink: 0;
  }

  .choices .option {
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 0 var(--sp-2);
  }

  .choices .option:has(:checked) {
    border-color: var(--paint);
    background: var(--asphalt-900);
    color: var(--paint);
  }

  .order,
  .blink {
    margin-top: var(--sp-3);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--sp-4);
  }

  .blink {
    border-top: 1px solid var(--line);
    padding-top: var(--sp-1);
  }

  .blink legend {
    padding-right: var(--sp-2);
  }

  .duration input {
    width: 5rem;
    flex-shrink: 0;
  }

  .blink .hint {
    margin-top: var(--sp-1);
  }

  @media (max-width: 580px) {
    .choices {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .option,
    .duration {
      font-size: var(--text-xs);
    }
  }
</style>
