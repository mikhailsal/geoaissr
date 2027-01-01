<script lang="ts">
  import { resultText } from '../i18n/results';

  import type { Snippet } from 'svelte';
  import type { ClientViewState } from '$shared/protocol';
  import StatisticsButton from './StatisticsButton.svelte';
  import Statistics from '../screens/Statistics.svelte';
  import HeaderProfile from '../accounts/HeaderProfile.svelte';
  import RoomMenu from './RoomMenu.svelte';
  import AppHeader from './AppHeader.svelte';
  import HostMenu from './HostMenu.svelte';
  let {
    roomActions,
    profileToken,
    view,
    onEditProfile,
    onEndMatch,
  }: {
    roomActions?: Snippet;
    profileToken?: string;
    view: ClientViewState;
    onEditProfile: (event: MouseEvent) => void;
    onEndMatch?: () => void;
  } = $props();
  const me = $derived(view.players.find((p) => p.id === view.viewerId));
  let statsOpen = $state(false);
</script>

<AppHeader>
  {#if roomActions}<RoomMenu {roomActions} />{/if}
  {#if profileToken}<StatisticsButton
      onclick={() => {
        statsOpen = true;
      }}
    />{/if}
  <HostMenu
    fakeMode={view.fakeMode}
    viewerIsHost={view.viewerIsHost}
    phase={view.phase}
    inviteUrl={view.tunnel.inviteUrl}
    roundNumber={view.roundNumber}
    totalRounds={view.totalRounds}
    goal={view}
    {onEndMatch}
  />
  {#if me}<HeaderProfile player={me} {onEditProfile} editable={view.phase === 'FINAL'} />{/if}
</AppHeader>
{#if statsOpen && profileToken}
  <Statistics
    {profileToken}
    player={me}
    editable={view.phase === 'FINAL'}
    {onEditProfile}
    backLabel={view.phase === 'FINAL' ? resultText.backFinal : resultText.backRound}
    onClose={() => {
      statsOpen = false;
    }}
  />
{/if}
