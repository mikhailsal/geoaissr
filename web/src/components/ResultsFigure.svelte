<script lang="ts">
  import { defaultAvatar, type AvatarAppearance } from '$shared/avatar';
  import { getParticipantColor, type ParticipantColorId } from '$shared/colors';
  import OrbitAvatar from './OrbitAvatar.svelte';
  let {
    player,
    appearance,
  }: {
    player: { name: string; isAi: boolean; color: ParticipantColorId };
    appearance?: AvatarAppearance;
  } = $props();
  const color = $derived(getParticipantColor(player.color));
  const figure = $derived(appearance ?? { ...defaultAvatar(player.isAi), color: color.hex });
</script>

<div style:--orbit-pedestal={`var(${color.cssVar})`}>
  <OrbitAvatar still appearance={figure} label={player.name} />
</div>

<style>
  div {
    height: 100%;
    width: 100%;
    overflow: hidden;
  }
</style>
