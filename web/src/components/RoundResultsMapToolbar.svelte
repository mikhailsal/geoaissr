<script lang="ts">
  import CountryName from './CountryName.svelte';
  import type { ClientViewState } from '$shared/protocol';
  import { RU } from '../i18n/ru';
  import HostMenu from './HostMenu.svelte';
  import ReplayLocationLinks from './ReplayLocationLinks.svelte';

  let {
    view,
    result,
    onEditProfile,
    onEndMatch,
    showLocation = true,
  }: {
    view: ClientViewState;
    result: NonNullable<ClientViewState['results']>;
    onEditProfile: (event: MouseEvent) => void;
    onEndMatch: () => void;
    showLocation?: boolean;
  } = $props();
</script>

<header>
  <div class="top-bar">
    {#if showLocation}<strong
        >{RU.results.correctCountry} <CountryName name={result.countryNameRu} /></strong
      >{/if}
    <HostMenu
      onOpenProfile={onEditProfile}
      fakeMode={view.fakeMode}
      viewerIsHost={view.viewerIsHost}
      phase={view.phase}
      inviteUrl={view.tunnel.inviteUrl}
      roundNumber={view.roundNumber}
      totalRounds={view.totalRounds}
      {onEndMatch}
    />
  </div>
  {#if showLocation}<ReplayLocationLinks lat={result.targetLat} lng={result.targetLng} />{/if}
</header>

<style>
  header {
    position: relative;
    z-index: 20;
    padding: var(--sp-2) var(--sp-3) 0;
    border-bottom: 1px solid var(--line);
    background-color: var(--asphalt-800);
  }

  .top-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }

  .top-bar > :global(.host-menu-bar) {
    margin-inline-start: auto;
    justify-content: flex-end;
  }

  strong {
    overflow-wrap: anywhere;
  }
</style>
