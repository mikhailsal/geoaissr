<script lang="ts">
  import type { ClientViewState } from '$shared/protocol';
  import AppHeader from './AppHeader.svelte';
  import HostMenu from './HostMenu.svelte';
  let {
    view,
    onEditProfile,
    onEndMatch,
  }: {
    view: ClientViewState;
    onEditProfile: (event: MouseEvent) => void;
    onEndMatch: () => void;
  } = $props();
</script>

<AppHeader game>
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
