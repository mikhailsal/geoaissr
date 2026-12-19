<script lang="ts">
  import { DoorOpen } from '@lucide/svelte';
  import { tick, type Snippet } from 'svelte';
  import { defaultAvatar, type AvatarAppearance } from '$shared/avatar';
  import type { LobbyAvatars } from '../lib/lobby-avatars.svelte';
  import ProfileEditor from '../components/ProfileEditor.svelte';
  import AvatarWardrobe from '../components/AvatarWardrobe.svelte';
  import LobbyDialog from '../components/LobbyDialog.svelte';
  import LobbyStage from '../components/LobbyStage.svelte';
  import type { DifficultyPreset } from '$shared/bot-tools';
  import type { ParticipantColorId } from '$shared/colors';
  import type { ClientViewState, ConfirmedReaders, LobbySettingsPatch } from '$shared/protocol';
  import BotSlotEditor from '../components/BotSlotEditor.svelte';
  import HostMenu from '../components/HostMenu.svelte';
  import LobbySettingsPanel from '../components/LobbySettingsPanel.svelte';
  import type { VisionToast } from '../lib/game-store.svelte';
  import Statistics from './Statistics.svelte';

  interface Props {
    headerHeight?: number;
    profileNotice: Snippet;
    roomActions?: Snippet;
    view: ClientViewState;
    avatars: LobbyAvatars;
    connected: boolean;
    returning: boolean;
    profile: Snippet<[() => void]>;
    onResetBotWins: (id: string) => void;
    starting: boolean;
    checkingVisionBotId: string | null;
    visionToastByBot: Record<string, VisionToast | undefined>;
    onUpdateLobby: (patch: LobbySettingsPatch) => void;
    onAddBot: () => void;
    onRemoveBot: (botId: string) => void;
    onReleaseGuestSeat: (playerId: string) => void;
    onUpdateBot: (botId: string, patch: Record<string, unknown>) => void;
    onApplyBotPreset: (botId: string, preset: Exclude<DifficultyPreset, 'custom'>) => void;
    onCheckBotVision: (botId: string) => void;
    onConfirmQuotaReset: () => void;
    onStartMatch: (confirmedReaders?: ConfirmedReaders) => void;
    onReady: () => void;
    readyAction: 'idle' | 'pending' | 'failed';
    onEndMatch: () => void;
    profileToken: string | undefined;
  }

  let {
    headerHeight = $bindable(0),
    profileNotice,
    roomActions,
    view,
    avatars,
    connected,
    returning,
    profile,
    onResetBotWins,
    starting,
    checkingVisionBotId,
    visionToastByBot,
    onUpdateLobby,
    onAddBot,
    onRemoveBot,
    onReleaseGuestSeat,
    onUpdateBot,
    onApplyBotPreset,
    onCheckBotVision,
    onConfirmQuotaReset,
    onStartMatch,
    onReady,
    readyAction,
    onEndMatch,
    profileToken,
  }: Props = $props();

  type CharacterTab = 'appearance' | 'profile' | 'bot';
  let roomDialog = $state<'settings' | 'statistics' | 'room' | null>(null);
  interface OpenCharacter {
    id: string;
    bot: boolean;
    self: boolean;
    tab: CharacterTab;
    name: string;
    appearance: AvatarAppearance;
  }
  let editing = $state<OpenCharacter | null>(null);
  const activeBot = $derived(
    editing?.bot ? view.bots.find((b) => b.id === editing?.id) : undefined,
  );
  const person = $derived(
    editing?.bot
      ? activeBot
      : view.players.find((p) => p.id === (editing?.self ? view.viewerId : editing?.id)),
  );
  const ownProfile = $derived(editing?.self === true);
  const canEdit = $derived(ownProfile || Boolean(activeBot && view.viewerIsHost));
  let savePending = $state(false);
  let saveError = $state<string | null>(null);
  let stageRoot: HTMLElement | null = null;
  let wardrobeTrigger: HTMLElement | null = null;

  function closeWardrobe(): void {
    editing = null;
    void tick().then(() => {
      if (editing) return;
      const target = wardrobeTrigger?.isConnected
        ? wardrobeTrigger
        : stageRoot?.querySelector<HTMLElement>('.nameplate');
      target?.focus({ preventScroll: true });
    });
  }
  function openWardrobe(
    event: MouseEvent,
    id = view.viewerId,
    bot = false,
    tab?: CharacterTab,
  ): void {
    const member = bot ? view.bots.find((b) => b.id === id) : view.players.find((p) => p.id === id);
    if (!member) return;
    wardrobeTrigger = event.currentTarget as HTMLElement;
    saveError = null;
    editing = {
      id,
      bot,
      self: !bot && id === view.viewerId,
      tab:
        tab ??
        (bot
          ? 'bot'
          : 'connected' in member && id !== view.viewerId && !member.connected
            ? 'profile'
            : 'appearance'),
      name: member.name,
      appearance: member.avatar ?? defaultAvatar(bot),
    };
  }
  export function openProfile(event: MouseEvent): void {
    openWardrobe(event, view.viewerId, false, 'profile');
  }
  async function saveWardrobe(appearance: AvatarAppearance): Promise<void> {
    const participant = editing;
    if (!participant || !canEdit || savePending) return;
    savePending = true;
    const error = await avatars.save(
      view,
      appearance,
      participant.bot ? participant.id : undefined,
    );
    savePending = false;
    if (editing !== participant) return;
    saveError = error;
    if (!error) closeWardrobe();
  }

  $effect(() => {
    if (connected && editing && !editing.self && !person) closeWardrobe();
  });
  const usedColors = $derived<ParticipantColorId[]>([
    ...view.players.map((p) => p.color),
    ...view.bots.map((b) => b.color),
  ]);
  const enabledBotsCount = $derived(view.bots.filter((b) => b.enabled).length);
  const minDurationSec = $derived(enabledBotsCount > 0 ? 60 : 30);
</script>

<main bind:this={stageRoot}>
  <LobbyStage
    bind:headerHeight
    {view}
    {avatars}
    {connected}
    {returning}
    {starting}
    onEdit={openWardrobe}
    onStart={onStartMatch}
    {onReady}
    {readyAction}
    {onAddBot}
    onOpenSettings={() => {
      roomDialog = 'settings';
    }}
    onOpenStatistics={profileToken
      ? () => {
          roomDialog = 'statistics';
        }
      : undefined}
    {profileNotice}
  >
    {#snippet menu()}
      {#if roomActions}
        <button
          type="button"
          class="btn room-trigger"
          aria-label="Комната"
          title="Комната"
          aria-haspopup="dialog"
          onclick={() => {
            roomDialog = 'room';
          }}><DoorOpen size={18} aria-hidden="true" /><span>Комната</span></button
        >
      {/if}
      <HostMenu
        fakeMode={view.fakeMode}
        viewerIsHost={view.viewerIsHost}
        phase={view.phase}
        inviteUrl={view.tunnel.inviteUrl}
        roundNumber={view.roundNumber}
        totalRounds={view.totalRounds}
        {onEndMatch}
      />
    {/snippet}
  </LobbyStage>
</main>

{#if roomDialog === 'room' && roomActions}
  <LobbyDialog
    title="Комната"
    onClose={() => {
      roomDialog = null;
    }}
  >
    {@render roomActions()}
  </LobbyDialog>
{:else if roomDialog === 'settings'}
  <LobbyDialog
    title="Настройки партии"
    onClose={() => {
      roomDialog = null;
    }}
  >
    <LobbySettingsPanel {view} {minDurationSec} {connected} {onUpdateLobby} {onConfirmQuotaReset} />
  </LobbyDialog>
{:else if roomDialog === 'statistics' && profileToken}
  <Statistics
    ownAvatar={view.players.find((player) => player.id === view.viewerId)?.avatar}
    {profileToken}
    onClose={() => {
      roomDialog = null;
    }}
  />
{/if}

{#snippet participantProfile()}
  {#if ownProfile}
    {@render profile(closeWardrobe)}
    {#if person && 'mapsError' in person && person.mapsError}
      <p class="seat-note" role="status">{person.mapsError}</p>
    {/if}
  {:else if person && 'connected' in person}
    <ProfileEditor publicOnly name={person.name} color={person.color} />
    {#if !person.connected}
      <p class="seat-note" role="status">Игрок не в сети</p>
      {#if view.viewerIsHost && !person.isHost}
        {@const id = person.id}
        <button
          type="button"
          class="btn"
          aria-label={'Освободить место: ' + person.name}
          disabled={!connected}
          onclick={() => {
            onReleaseGuestSeat(id);
          }}>Освободить место</button
        >
      {/if}
    {/if}
    {#if person.mapsError}<p class="seat-note" role="status">{person.mapsError}</p>{/if}
  {/if}
{/snippet}
{#snippet botSettings()}
  {#if activeBot}
    {@const bot = activeBot}
    <BotSlotEditor
      config={bot}
      availableHarnesses={view.availableHarnesses}
      {usedColors}
      isCheckingVision={checkingVisionBotId === bot.id}
      visionToast={visionToastByBot[bot.id]}
      isHost={view.viewerIsHost && connected}
      roundDurationSec={view.roundDurationSec}
      nmpz={view.nmpz}
      onResetWins={() => {
        onResetBotWins(bot.id);
      }}
      onUpdate={(patch: Record<string, unknown>) => {
        onUpdateBot(bot.id, patch);
      }}
      onApplyPreset={(preset: Exclude<DifficultyPreset, 'custom'>) => {
        onApplyBotPreset(bot.id, preset);
      }}
      onCheckVision={() => {
        onCheckBotVision(bot.id);
      }}
      onRemove={() => {
        closeWardrobe();
        onRemoveBot(bot.id);
      }}
    />
  {/if}
{/snippet}
{#if editing}
  <AvatarWardrobe
    name={person?.name ?? editing.name}
    appearance={person?.avatar ?? editing.appearance}
    initialTab={editing.tab}
    readOnly={!canEdit}
    profile={editing.bot ? undefined : participantProfile}
    botSettings={activeBot ? botSettings : undefined}
    pending={savePending}
    error={saveError}
    onSave={(appearance: AvatarAppearance) => {
      void saveWardrobe(appearance);
    }}
    onClose={closeWardrobe}
  />
{/if}

<style>
  @media (max-width: 1080px) {
    .room-trigger {
      width: var(--control-h);
      padding: 0;
    }
    .room-trigger span {
      display: none;
    }
  }
  .seat-note {
    margin-block: var(--sp-2);
    color: var(--paper-dim);
  }
</style>
