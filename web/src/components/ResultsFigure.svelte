<script lang="ts">
  import type { AvatarAppearance } from '$shared/avatar';
  import Avatar from './Avatar.svelte';
  import { getParticipantColor, type ParticipantColorId } from '$shared/colors';
  import OrbitAvatar from './OrbitAvatar.svelte';
  let {
    player,
    appearance,
    celebrate = false,
  }: {
    player: { name: string; isAi: boolean; isGhost?: true; color: ParticipantColorId };
    appearance?: AvatarAppearance;
    celebrate?: boolean;
  } = $props();
  const color = $derived(getParticipantColor(player.color));
  const cheer = { kind: 'cheer', at: Date.now() } as const;
</script>

<div style:--orbit-pedestal={`var(${color.cssVar})`}>
  {#if appearance}
    <OrbitAvatar
      still={!celebrate}
      gesture={celebrate ? cheer : null}
      {appearance}
      label={player.name}
    />
  {:else}
    <Avatar
      dimmed={player.isGhost}
      name={player.name}
      colorId={player.color}
      isAi={player.isAi}
      size="lg"
    />
  {/if}
</div>

<style>
  div {
    display: grid;
    place-items: center;
    height: 100%;
    width: 100%;
    overflow: hidden;
  }
</style>
