import { SvelteMap } from 'svelte/reactivity';
import type { ParticipantColorId } from '$shared/colors';
import type { DifficultyPreset } from '$shared/bot-tools';
import type { FinalBotCardMessage } from '$shared/final-results';
import type {
  AckResult,
  ClientViewState,
  LobbySettingsPatch,
  RoundResultEntryView,
} from '$shared/protocol';
import type { HarnessId } from '$shared/storage-schemas';
import type { GeoWsClient } from './ws-client';

const RESULTS_ACTION_TIMEOUT_MS = 10_000;

export abstract class GameCommands {
  protected abstract get client(): GeoWsClient;
  resultsAction = $state<'idle' | 'pending' | 'failed'>('idle');
  returningToLobby = $state(false);
  private resultsActionSeq: number | null = null;
  private resultsActionTimer: number | null = null;
  private pendingCards = new SvelteMap<number, (entry: RoundResultEntryView | null) => void>();

  private clearResultsAction(state: 'idle' | 'failed' = 'idle'): void {
    if (this.resultsActionTimer !== null) window.clearTimeout(this.resultsActionTimer);
    this.resultsActionTimer = null;
    this.resultsActionSeq = null;
    this.resultsAction = state;
  }

  protected onResultsAck(seq: number, result: AckResult): void {
    if (seq !== this.resultsActionSeq) return;
    this.clearResultsAction(result === 'ok' ? 'idle' : 'failed');
  }

  protected onResultsView(prev: ClientViewState | null, view: ClientViewState): void {
    if (prev?.phase !== view.phase) {
      this.returningToLobby = prev?.phase === 'FINAL' && view.phase === 'LOBBY';
      this.clearPendingCards();
    }
    if (this.resultsAction === 'idle') return;
    const readyIds = view.results?.readyIds ?? view.final?.readyIds;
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
      }, RESULTS_ACTION_TIMEOUT_MS);
      this.pendingCards.set(seq, finish);
    });
  }

  private sendResultsAction(
    type: 'next_round' | 'ready_next' | 'play_again' | 'ready_lobby',
    fields: Record<string, unknown>,
  ): void {
    if (this.resultsAction === 'pending') return;
    const { sent, seq } = this.client.sendSequencedWithSeq(type, fields);
    if (!sent) {
      this.clearResultsAction('failed');
      return;
    }
    this.resultsActionSeq = seq;
    this.resultsAction = 'pending';
    this.resultsActionTimer = window.setTimeout(() => {
      if (this.resultsActionSeq === seq) this.clearResultsAction('failed');
    }, RESULTS_ACTION_TIMEOUT_MS);
  }

  resetBotWins(botId: string): void {
    this.client.sendSequenced('reset_bot_wins', { botId });
  }

  updateLobby(patch: LobbySettingsPatch): void {
    this.client.sendSequenced('update_lobby', { patch });
  }

  addBot(): void {
    this.client.sendSequenced('add_bot');
  }

  removeBot(botId: string): void {
    this.client.sendSequenced('remove_bot', { botId });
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
    this.client.sendSequenced('update_bot', { botId, patch });
  }

  applyBotPreset(botId: string, preset: Exclude<DifficultyPreset, 'custom'>): void {
    this.client.sendSequenced('apply_bot_preset', { botId, preset });
  }

  confirmQuotaReset(): void {
    this.client.sendSequenced('confirm_quota_reset');
  }

  endMatch(): void {
    this.client.sendSequenced('end_match');
  }

  retryRound(gen: number): void {
    this.client.sendSequenced('retry_round', { gen });
  }

  /** `force`: the host has been asked about the players who are not ready. */
  nextRound(roundNumber: number, force: boolean): void {
    this.sendResultsAction('next_round', { roundNumber, force });
  }

  readyNext(roundNumber: number, matchId: string): void {
    this.sendResultsAction('ready_next', { roundNumber, matchId });
  }

  /** `force`: the host has been asked about the players who are not ready. */
  playAgain(force: boolean): void {
    this.sendResultsAction('play_again', { force });
  }

  /** `gen`: the final screen clicked on; the server drops a click on an earlier one. */
  readyLobby(gen: number): void {
    this.sendResultsAction('ready_lobby', { gen });
  }
}
