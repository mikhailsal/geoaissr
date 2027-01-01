<script lang="ts">
  import { lobby } from '../i18n/lobby';
  import { Settings2 } from '@lucide/svelte';
  import type { ClientViewState, ConfirmedReaders } from '$shared/protocol';
  import { regionLabel } from '../i18n/geography';
  import { getRegionLabel } from '$shared/regions';
  import { formatRounds, formatSecondsOnly } from '../i18n/format';
  import { mapTitle as mapLabel } from '../lib/ghost';
  import { goalLabel } from '../lib/match-goal';
  import { UI } from '../i18n/messages';
  import CountryName from './CountryName.svelte';
  import LobbyReadyFooter from './LobbyReadyFooter.svelte';

  let {
    view,
    connected,
    starting,
    readyAction,
    prompted,
    onOpenSettings,
    onStart,
    onReady,
  }: {
    view: ClientViewState;
    connected: boolean;
    starting: boolean;
    readyAction: 'idle' | 'pending' | 'failed';
    prompted: boolean;
    onOpenSettings: () => void;
    onStart: (confirmed?: ConfirmedReaders) => void;
    onReady: () => void;
  } = $props();

  const formatId = $props.id();
  const mapTitle = $derived(`${mapLabel(view)} · ${regionLabel(view.region)}`);
  const gameFormat = $derived(
    `${goalLabel(view) || formatRounds(view.totalRounds)} · ${formatSecondsOnly(view.roundDurationSec)}`,
  );
</script>

<div class="match-actions">
  <!-- Takes focus while the primary button cannot, see lib/stage-focus.ts. -->
  <div
    class="action-area"
    class:guest={!view.viewerIsHost}
    role="group"
    aria-label={UI.lobby.actionArea}
    tabindex="-1"
  >
    <button
      type="button"
      class="btn match-settings"
      aria-haspopup="dialog"
      aria-label={lobby.settings}
      aria-describedby={formatId}
      title={lobby.settings}
      onclick={onOpenSettings}
    >
      <Settings2 size={18} aria-hidden="true" />
      <span id={formatId}
        ><strong title={mapTitle}
          >{mapLabel(view)} · <CountryName name={getRegionLabel(view.region)} /></strong
        ><small title={gameFormat}>{gameFormat}</small></span
      >
    </button>
    <LobbyReadyFooter {view} {connected} {starting} {readyAction} {prompted} {onStart} {onReady} />
  </div>
</div>

<style>
  .match-actions {
    container-type: inline-size;
    min-width: 0;
  }
  /* The footer's status and button are items of this grid: a fixed place for the main action. */
  .action-area {
    --action-h: 64px;
    display: grid;
    grid-template: 'status settings' auto 'status action' var(--action-h) / minmax(0, 1fr) 260px;
    gap: var(--sp-1) var(--sp-3);
    align-items: center;
  }
  .match-settings {
    grid-area: settings;
    justify-content: start;
    min-width: 0;
    padding-block: var(--sp-1);
    text-align: start;
  }
  .match-settings :global(svg) {
    flex: none;
  }
  .match-settings span {
    min-width: 0;
  }
  .match-settings strong,
  .match-settings small {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: 1.2;
  }
  .match-settings small {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  /* Too narrow beside the gestures for a readable status column. */
  @container (max-width: 379px) {
    .action-area {
      grid-template: 'settings' auto 'action' var(--action-h) 'status' auto / 260px;
      justify-content: end;
    }
  }
  @media (max-width: 1080px) {
    .action-area {
      --action-h: 48px;
      grid-template: 'settings status action' var(--action-h) / minmax(0, 24rem) auto 200px;
      justify-content: end;
    }
  }
  @media (max-width: 700px) and (orientation: portrait),
    (orientation: landscape) and (max-height: 480px) {
    .action-area {
      --action-h: 44px;
      grid-template: 'settings status action' var(--action-h) / minmax(0, 1fr) min-content 104px;
      gap: var(--sp-1) var(--sp-2);
    }
    /* Guests have no AI tools above, which leaves them a second row. */
    .action-area.guest {
      --action-h: 48px;
      grid-template:
        'settings settings' auto 'status action' var(--action-h) / minmax(0, 1fr)
        minmax(0, 1fr);
    }
  }
  @media (max-width: 700px) {
    .match-settings {
      padding-inline: var(--sp-2);
      font-size: var(--text-xs);
    }
  }
  @media (orientation: landscape) and (max-height: 480px) {
    .match-settings {
      gap: var(--sp-1);
    }
    .action-area.guest {
      --action-h: 44px;
    }
  }
</style>
