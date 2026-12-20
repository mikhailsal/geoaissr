<script lang="ts">
  import type { ParticipantColorId } from '$shared/colors';
  import ProfileButton from '../components/ProfileButton.svelte';
  import { useAccount } from './context';
  import Settings from './Settings.svelte';

  let {
    player,
    onEditProfile,
    editable = true,
    directory = false,
  }: {
    player?: { name: string; color: ParticipantColorId };
    onEditProfile?: (event: MouseEvent) => void;
    editable?: boolean;
    directory?: boolean;
  } = $props();
  const session = useAccount();
</script>

{#if session?.account}
  <Settings account={session.account} {player} {onEditProfile} {editable} compact={!directory} />
{:else if player && onEditProfile}
  <ProfileButton name={player.name} color={player.color} onclick={onEditProfile} />
{/if}
