<script lang="ts">
  import { lobby } from '../i18n/lobby';
  import type { GhostAction } from '../lib/ghost';
  import RoomMenu from '../components/RoomMenu.svelte';
  import { tick, type Snippet } from 'svelte';
  import { lobbyAppearance, type AvatarAppearance } from '$shared/avatar';
  import type { LobbyAvatars } from '../lib/lobby-avatars.svelte';
  import ProfileEditor from '../components/ProfileEditor.svelte';
  import AvatarWardrobe from '../components/AvatarWardrobe.svelte';
  import LobbyDialog from '../components/LobbyDialog.svelte';
  import LobbyStage from '../components/LobbyStage.svelte';
  import type { DifficultyPreset } from '$shared/bot-tools';
  import type { ParticipantColorId } from '$shared/colors';
  import type { ClientViewState, ConfirmedReaders, LobbySettingsPatch } from '$shared/protocol';
  import type { BotAction } from '../lib/game-commands.svelte';
  import { lobbyCapacity } from '../lib/lobby-number';
  import BotList from '../components/BotList.svelte';
  import BotSlotEditor from '../components/BotSlotEditor.svelte';
  import HostMenu from '../components/HostMenu.svelte';
  import LobbySettingsPanel from '../components/LobbySettingsPanel.svelte';
  import DiagnosticsInfo from '../components/DiagnosticsInfo.svelte';
  import type { VisionToast } from '../lib/game-store.svelte';
  import Statistics from './Statistics.svelte';

  interface Props {
    statusBanner: Snippet<[ClientViewState]>;
    profileNotice: Snippet | undefined;
    roomActions?: Snippet;
    view: ClientViewState;
    avatars: LobbyAvatars;
    connected: boolean;
    returning: boolean;
    profile: Snippet<[() => void]>;
    onResetBotWins: (id: string) => void;
    starting: boolean;
    startError: string | null;
    checkingVisionBotIds: ReadonlyMap<string, unknown>;
    visionToastByBot: Record<string, VisionToast | undefined>;
    onGhost: GhostAction;
    onUpdateLobby: (patch: LobbySettingsPatch) => void;
    onManageBot: (action: BotAction) => void;
    botPending: boolean;
    botError: string | null;
    onDismissBotError: () => void;
    onReleaseGuestSeat: (playerId: string) => void;
    onUpdateBot: (botId: string, patch: Record<string, unknown>) => void;
    onApplyBotPreset: (botId: string, preset: Exclude<DifficultyPreset, 'custom'>) => void;
    onCheckBotVision: (botId: string) => void;
    onConfirmQuotaReset: () => void;
    onStartMatch: (confirmedReaders?: ConfirmedReaders) => void;
    onReady: () => void;
    readyAction: 'idle' | 'pending' | 'failed';
    profileToken: string | undefined;
  }

  let {
    statusBanner,
    profileNotice,
    roomActions,
    view,
    avatars,
    connected,
    returning,
    profile,
    onResetBotWins,
    starting,
    startError,
    checkingVisionBotIds,
    visionToastByBot,
    onGhost,
    onUpdateLobby,
    onManageBot,
    botPending,
    botError,
    onDismissBotError,
    onReleaseGuestSeat,
    onUpdateBot,
    onApplyBotPreset,
    onCheckBotVision,
    onConfirmQuotaReset,
    onStartMatch,
    onReady,
    readyAction,
    profileToken,
  }: Props = $props();

  type CharacterTab = 'appearance' | 'profile' | 'bot';
  let roomDialog = $state<'settings' | 'statistics' | 'bots' | null>(null);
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
        : roomDialog === 'bots'
          ? null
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
      appearance: lobbyAppearance(member, bot),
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
    if (!view.viewerIsHost && roomDialog === 'bots') {
      roomDialog = null;
      if (editing?.bot) closeWardrobe();
    }
    if (connected && editing && !editing.self && !person) closeWardrobe();
  });
  const usedColors = $derived<ParticipantColorId[]>([
    ...view.players.map((p) => p.color),
    ...(view.ghosts ?? []).map((seat) => seat.color),
    ...view.bots.filter((b) => b.enabled).map((b) => b.color),
  ]);
  const capacity = $derived(lobbyCapacity(view.players.length, view.bots, view.ghosts?.length));
  const minDurationSec = $derived(capacity.playing > 0 ? 60 : 30);
</script>

{#snippet botFailure()}
  <p class="panel" role="alert">{botError}</p>
{/snippet}
<main bind:this={stageRoot}>
  <LobbyStage
    {statusBanner}
    {view}
    {avatars}
    {connected}
    {returning}
    {starting}
    {startError}
    onEdit={openWardrobe}
    onStart={onStartMatch}
    {onReady}
    {readyAction}
    onOpenBots={() => {
      roomDialog = 'bots';
    }}
    onOpenSettings={() => {
      roomDialog = 'settings';
    }}
    onOpenStatistics={profileToken
      ? () => {
          roomDialog = 'statistics';
        }
      : undefined}
    profileNotice={botError && !editing && roomDialog !== 'bots' ? botFailure : profileNotice}
  >
    {#snippet menu()}
      {#if roomActions}
        <RoomMenu {roomActions} />
      {/if}
      <HostMenu
        fakeMode={view.fakeMode}
        viewerIsHost={view.viewerIsHost}
        phase={view.phase}
        inviteUrl={view.tunnel.inviteUrl}
        roundNumber={view.roundNumber}
        totalRounds={view.totalRounds}
      />
    {/snippet}
  </LobbyStage>
</main>

{#if roomDialog === 'settings'}
  <LobbyDialog
    title={lobby.settings}
    onClose={() => {
      roomDialog = null;
    }}
  >
    <LobbySettingsPanel
      {view}
      {minDurationSec}
      {connected}
      {onGhost}
      {onUpdateLobby}
      {onConfirmQuotaReset}
    />
    {#if !roomActions}<DiagnosticsInfo />{/if}
  </LobbyDialog>
{:else if roomDialog === 'bots' && view.viewerIsHost}
  <BotList
    {view}
    {connected}
    {checkingVisionBotIds}
    pending={botPending}
    error={botError}
    onClose={() => {
      roomDialog = null;
      onDismissBotError();
    }}
    onEdit={(event: MouseEvent, botId: string) => {
      openWardrobe(event, botId, true);
    }}
    onAdd={() => {
      onManageBot({ type: 'add_bot' });
    }}
    onCopy={(botId: string) => {
      onManageBot({ type: 'copy_bot', botId });
    }}
    onToggle={(botId: string, enabled: boolean) => {
      onManageBot({ type: 'update_bot', botId, patch: { enabled } });
    }}
    onRemove={(botId: string) => {
      onManageBot({ type: 'remove_bot', botId });
    }}
  />
{:else if roomDialog === 'statistics' && profileToken}
  <Statistics
    player={view.players.find((p) => p.id === view.viewerId)}
    onEditProfile={openProfile}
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
      <p class="seat-note" role="status">{lobby.playerOffline}</p>
      {#if view.viewerIsHost && !person.isHost}
        {@const id = person.id}
        <button
          type="button"
          class="btn"
          aria-label={`${lobby.freeSeat}: ${person.name}`}
          disabled={!connected}
          onclick={() => {
            onReleaseGuestSeat(id);
          }}>{lobby.freeSeat}</button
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
      enableBlocked={capacity.enableBlocked}
      isCheckingVision={checkingVisionBotIds.has(bot.id)}
      visionToast={visionToastByBot[bot.id]}
      isHost={view.viewerIsHost && connected && !botPending}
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
        // Closing invalidates activeBot, including the reactive snippet binding above.
        onManageBot({ type: 'remove_bot', botId: bot.id });
        closeWardrobe();
      }}
    />
  {/if}
{/snippet}
{#if editing}
  <AvatarWardrobe
    name={person?.name ?? editing.name}
    appearance={person?.avatar ?? editing.appearance}
    initialTab={editing.tab}
    readOnly={!canEdit || (editing.bot && (!connected || botPending))}
    profile={editing.bot ? undefined : participantProfile}
    botSettings={activeBot ? botSettings : undefined}
    pending={savePending}
    error={saveError ?? (editing.bot ? botError : null)}
    onSave={(appearance: AvatarAppearance) => {
      void saveWardrobe(appearance);
    }}
    onClose={closeWardrobe}
  />
{/if}

<style>
  .seat-note {
    margin-block: var(--sp-2);
    color: var(--paper-dim);
  }
</style>
