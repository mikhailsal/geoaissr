<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { ClientViewState } from '$shared/protocol';
  import RoomMenu from './RoomMenu.svelte';
  import AppHeader from './AppHeader.svelte';
  import HostMenu from './HostMenu.svelte';
  let {
    roomActions,
    view,
    onEditProfile,
    onEndMatch,
  }: {
    roomActions?: Snippet;
    view: ClientViewState;
    onEditProfile: (event: MouseEvent) => void;
    onEndMatch: () => void;
  } = $props();
</script>

<AppHeader game>
  {#if roomActions}<RoomMenu {roomActions} />{/if}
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
</AppHeader>
