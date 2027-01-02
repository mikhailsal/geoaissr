import { menuText } from '../i18n/shell';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import type { CameraSelection } from '$shared/camera';
import type { ParticipantColorId } from '$shared/colors';
import type { DifficultyPreset } from '$shared/bot-tools';
import type { FinalBotCardMessage } from '$shared/final-results';
import type {
  AckResult,
  ClientViewState,
  LobbySettingsPatch,
  RoundResultEntryView,
  ServerMessage,
} from '$shared/protocol';
import type { HarnessId } from '$shared/storage-schemas';
import { pendingAvailability } from './dejavu-availability';
import type { GeoWsClient } from './ws-client';

type PendingRules = CameraSelection & Pick<LobbySettingsPatch, 'dejavuFilters'>;

const ACTION_TIMEOUT_MS = 10_000;
// The server can wait 60 seconds for the vision process after accepting the request.
const VISION_RESULT_TIMEOUT_MS = 75_000;

export type BotAction =
  | { type: 'add_bot' }
  | { type: 'copy_bot' | 'remove_bot'; botId: string }
  | { type: 'update_bot'; botId: string; patch: { enabled: boolean } };

export abstract class GameCommands {
  protected abstract get client(): GeoWsClient;
  resultsAction = $state<'idle' | 'pending' | 'failed'>('idle');
  returningToLobby = $state(false);
  // Retain the requested outcome after timeout so a delayed snapshot can clear the error.
  private lobbyRequest: { seq: number; ready: boolean } | null = null;
  private resultsActionSeq: number | null = null;
  private resultsActionTimer: number | null = null;
  protected pendingRules = new SvelteMap<number, PendingRules>();
  protected filterError = $state(false);
  private pendingCards = new SvelteMap<number, (entry: RoundResultEntryView | null) => void>();

  private clearResultsAction(state: 'idle' | 'failed' = 'idle'): void {
    if (this.resultsActionTimer !== null) window.clearTimeout(this.resultsActionTimer);
    this.lobbyRequest = null;
    this.resultsActionTimer = null;
    this.resultsActionSeq = null;
    this.resultsAction = state;
  }

  protected onResultsAck(seq: number, result: AckResult): void {
    if (seq !== this.resultsActionSeq) return;
    this.clearResultsAction(result === 'ok' ? 'idle' : 'failed');
  }

  protected onResultsView(
    prev: ClientViewState | null,
    view: ClientViewState,
    lobbySeq?: number,
  ): void {
    if (prev?.phase !== view.phase) {
      this.returningToLobby = prev?.phase === 'FINAL' && view.phase === 'LOBBY';
      this.clearPendingCards();
    }
    if (this.resultsAction === 'idle') return;
    if (view.phase === 'LOBBY') {
      // Broadcasts from other sockets and previous attempts can update the roster, but
      // cannot release the buttons while this attempt is still in flight.
      if (
        prev?.phase !== view.phase ||
        prev.gen !== view.gen ||
        prev.viewerId !== view.viewerId ||
        prev.viewerIsHost !== view.viewerIsHost ||
        (this.lobbyRequest !== null &&
          this.lobbyRequest.seq === lobbySeq &&
          this.lobbyRequest.ready === Boolean(view.lobbyReadyIds?.includes(view.viewerId)))
      )
        this.clearResultsAction();
      return;
    }
    const readyIds = view.results?.readyIds;
    if (
      prev?.phase !== view.phase ||
      prev.roundNumber !== view.roundNumber ||
      readyIds?.includes(view.viewerId)
    ) {
      this.clearResultsAction();
    }
  }

  protected resetResults(): void {
    this.clearResultsAction();
    this.clearPendingCards();
  }

  private clearPendingCards(): void {
    for (const finish of this.pendingCards.values()) finish(null);
  }

  protected onFinalBotCard({ seq, entry }: FinalBotCardMessage): void {
    this.pendingCards.get(seq)?.(entry);
  }

  loadFinalBotCard(
    gen: number,
    roundNumber: number,
    botId: string,
  ): Promise<RoundResultEntryView | null> {
    const { sent, seq } = this.client.sendSequencedWithSeq('get_final_bot_card', {
      gen,
      roundNumber,
      botId,
    });
    if (!sent) return Promise.resolve(null);
    return new Promise((resolve) => {
      const finish = (entry: RoundResultEntryView | null): void => {
        window.clearTimeout(timer);
        this.pendingCards.delete(seq);
        resolve(entry);
      };
      const timer = window.setTimeout(() => {
        finish(null);
      }, ACTION_TIMEOUT_MS);
      this.pendingCards.set(seq, finish);
    });
  }

  private sendResultsAction(
    type: 'next_round' | 'ready_next' | 'play_again' | 'lobby_ready' | 'lobby_unready',
    fields: Record<string, unknown>,
  ): void {
    if (this.resultsAction === 'pending') return;
    const { sent, seq } = this.client.sendSequencedWithSeq(type, fields);
    if (!sent) {
      this.clearResultsAction('failed');
      return;
    }
    const request =
      type === 'lobby_ready' || type === 'lobby_unready'
        ? { seq, ready: type === 'lobby_ready' }
        : null;
    this.lobbyRequest = request;
    this.resultsActionSeq = seq;
    this.resultsAction = 'pending';
    this.resultsActionTimer = window.setTimeout(() => {
      if (this.resultsActionSeq !== seq) return;
      this.clearResultsAction('failed');
      this.lobbyRequest = request;
    }, ACTION_TIMEOUT_MS);
  }

  // Autosaved editor actions can overlap; never serialize typing behind an earlier ack.
  protected readonly pendingBotEdits = new SvelteSet<number>();

  private sendBotEdit(type: string, fields: Record<string, unknown>): void {
    const { sent, seq } = this.client.sendSequencedWithSeq(type, fields);
    this.botActionError = sent ? null : menuText.offline;
    if (sent) this.pendingBotEdits.add(seq);
  }

  resetBotWins(botId: string): void {
    this.sendBotEdit('reset_bot_wins', { botId });
  }

  // Lobby dispatch publishes state before acknowledging the action on the same socket.
  // Keep each edit over older snapshots until its own ack, even if the dialog reopens.
  lobbyView(view: ClientViewState): ClientViewState {
    if (!view.viewerIsHost || (!this.pendingRules.size && !this.filterError)) return view;
    const draft = { ...view, ...(this.pendingRules.size ? pendingAvailability(view) : {}) };
    for (const edit of this.pendingRules.values()) Object.assign(draft, edit);
    if (this.filterError && view.map === 'dejavu' && !view.ghostMode)
      draft.settingsNotice = menuText.filters;
    return draft;
  }

  changeGhost(choice: { token: string } | { ghostId: string }): void {
    this.client.sendSequenced('token' in choice ? 'add_ghost' : 'remove_ghost', choice);
  }

  updateLobby(patch: LobbySettingsPatch): void {
    const { sent, seq } = this.client.sendSequencedWithSeq('update_lobby', { patch });
    if (!sent) return;
    const edit: PendingRules = {};
    if (patch.dejavuFilters || patch.map || patch.ghostMode !== undefined) this.filterError = false;
    if (patch.dejavuFilters) edit.dejavuFilters = patch.dejavuFilters;
    if (patch.cameraModes) edit.cameraModes = patch.cameraModes;
    if (patch.cameraShuffle !== undefined) edit.cameraShuffle = patch.cameraShuffle;
    if (patch.blinkMoveEnabled !== undefined) edit.blinkMoveEnabled = patch.blinkMoveEnabled;
    if (patch.blinkNmpz !== undefined) edit.blinkNmpz = patch.blinkNmpz;
    if (Object.keys(edit).length) this.pendingRules.set(seq, edit);
  }

  readonly checkingVisionBotIds = new SvelteMap<string, { seq: number; timer: number }>();

  protected clearVisionCheck(botId: string): void {
    const check = this.checkingVisionBotIds.get(botId);
    if (!check) return;
    window.clearTimeout(check.timer);
    this.checkingVisionBotIds.delete(botId);
  }

  protected syncVisionChecks(view?: ClientViewState): void {
    const bots = view?.viewerIsHost && view.phase === 'LOBBY' ? view.bots : [];
    for (const id of this.checkingVisionBotIds.keys()) {
      if (!bots.some((bot) => bot.id === id)) this.clearVisionCheck(id);
    }
  }

  private waitForVision(botId: string, seq: number, timeout: number): void {
    const timer = window.setTimeout(() => {
      if (this.checkingVisionBotIds.get(botId)?.seq === seq) this.clearVisionCheck(botId);
    }, timeout);
    this.checkingVisionBotIds.set(botId, { seq, timer });
  }

  protected startVisionCheck(botId: string, view: ClientViewState | null): boolean {
    if (this.checkingVisionBotIds.has(botId)) return false;
    const bot = view?.bots.find((slot) => slot.id === botId);
    let apiCheckId: string | undefined;
    if (bot?.harness === 'api') {
      const api = view?.availableHarnesses.find((entry) => entry.id === 'api');
      apiCheckId = api?.apiModels?.find((model) => model.id === bot.model)?.checkId;
      if (!apiCheckId) return false;
    }
    const payload = apiCheckId ? { botId, apiCheckId } : { botId };
    const { sent, seq } = this.client.sendSequencedWithSeq('check_bot_vision', payload);
    this.botActionError = sent ? null : menuText.offline;
    if (sent) this.waitForVision(botId, seq, ACTION_TIMEOUT_MS);
    return sent;
  }

  private botActionSeq = $state<number | null>(null);
  botActionError = $state<string | null>(null);
  private botActionTimer: number | null = null;

  get botActionPending(): boolean {
    return this.botActionSeq !== null;
  }

  protected syncBotActions(
    prevPhase: ClientViewState['phase'] | undefined,
    view: ClientViewState,
  ): void {
    const { phase, viewerIsHost } = view;
    if (viewerIsHost && prevPhase === phase && (phase === 'LOBBY' || phase === 'FINAL')) return;
    // Ignore late edit acknowledgements after leaving the host controls.
    this.pendingBotEdits.clear();
    this.clearBotAction();
  }

  protected clearBotAction(error: string | null = null): void {
    if (this.botActionTimer !== null) window.clearTimeout(this.botActionTimer);
    this.botActionTimer = null;
    this.botActionSeq = null;
    this.botActionError = error;
  }

  protected onBotAck(msg: Extract<ServerMessage, { type: 'ack' }>): void {
    if (this.pendingBotEdits.delete(msg.seq)) {
      if (msg.result !== 'ok') this.botActionError = msg.message || menuText.botFailed;
      return;
    }
    for (const [id, check] of this.checkingVisionBotIds) {
      if (msg.seq !== check.seq) continue;
      this.clearVisionCheck(id);
      if (msg.result === 'ok') this.waitForVision(id, msg.seq, VISION_RESULT_TIMEOUT_MS);
      else if (msg.message) this.botActionError = msg.message;
      return;
    }
    if (msg.seq !== this.botActionSeq) return;
    this.clearBotAction(msg.result === 'ok' ? null : msg.message || menuText.botFailed);
  }

  manageBot({ type, ...fields }: BotAction): void {
    if (this.botActionPending) return;
    const { sent, seq } = this.client.sendSequencedWithSeq(type, fields);
    if (!sent) {
      this.clearBotAction(menuText.offline);
      return;
    }
    this.botActionError = null;
    this.botActionSeq = seq;
    this.botActionTimer = window.setTimeout(() => {
      this.clearBotAction(menuText.timeout);
    }, ACTION_TIMEOUT_MS);
  }

  releaseGuestSeat(playerId: string): void {
    this.client.sendSequenced('release_guest_seat', { playerId });
  }

  updateBot(
    botId: string,
    patch: {
      name?: string;
      color?: ParticipantColorId;
      enabled?: boolean;
      harness?: HarnessId;
      model?: string;
      effort?: 'low' | 'medium' | 'high';
      moveLimit?: number;
      imageSize?: 256 | 400 | 640;
      budgetSec?: number;
      personalityPreset?: 'neutral' | 'braggart' | 'humble' | 'scientist';
      personalityText?: string;
    },
  ): void {
    this.sendBotEdit('update_bot', { botId, patch });
  }

  applyBotPreset(botId: string, preset: Exclude<DifficultyPreset, 'custom'>): void {
    this.sendBotEdit('apply_bot_preset', { botId, preset });
  }

  confirmQuotaReset(): void {
    this.client.sendSequenced('confirm_quota_reset');
  }

  endMatch(): void {
    this.client.sendSequenced('end_match');
  }

  sendMapLoaded(kind: 'guess' | 'results'): void {
    this.client.sendMapLoadedOnce(kind);
  }

  retryRound(gen: number): void {
    this.client.sendSequenced('retry_round', { gen });
  }

  /** `force`: the host has been asked about the players who are not ready. */
  nextRound(roundNumber: number, force: boolean): void {
    this.sendResultsAction('next_round', { roundNumber, force });
  }

  lobbyReady(gen: number, ready = true): void {
    this.sendResultsAction(ready ? 'lobby_ready' : 'lobby_unready', { gen });
  }

  readyNext(roundNumber: number, matchId: string): void {
    this.sendResultsAction('ready_next', { roundNumber, matchId });
  }

  /** `gen`: the final screen clicked on; the server drops a click on an earlier one. */
  playAgain(gen: number): void {
    this.sendResultsAction('play_again', { gen });
  }
}
