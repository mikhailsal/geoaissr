import { accountText } from '../i18n/shell';
import type { ParticipantColorId } from '$shared/colors';
import type { ClientViewState, ServerMessage } from '$shared/protocol';
import { UI } from '../i18n/messages';
import {
  getOrCreateProfileId,
  loadSavedProfile,
  saveProfile,
  type SavedUserProfile,
} from './profile';
import type { StoredProfile } from '$shared/storage-schemas';
import type { GeoWsClient } from './ws-client';
import {
  audioProfileAck,
  bindAudioProfile,
  clearAudioProfile,
  disconnectAudioProfile,
} from './audio-settings.svelte';

/** Coordinates profile persistence with join state and acknowledged profile edits. */
export class ProfileSession {
  saved = $state<SavedUserProfile | null>(loadSavedProfile());
  error = $state<string | null>(null);
  canRegister = $state(false);
  pending = $state(false);
  joinPending = $state(false);
  joinError = $state<{ code: string; message: string } | null>(null);
  challenge = $state<Extract<ServerMessage, { type: 'diagnostics_required' }> | null>(null);
  private pendingEdit: (SavedUserProfile & { seq: number }) | null = null;
  private restoredProfileId: string | null = null;

  constructor(private readonly client: GeoWsClient) {}

  confirm(challenge: string): void {
    if (this.joinPending || this.challenge?.challenge !== challenge) return;
    this.joinPending = true;
    this.joinError = null;
    if (
      !this.client.sendRaw({ type: 'accept_diagnostics', challenge, diagnosticsAccepted: true })
    ) {
      this.joinFailed(UI.join.serverUnreachable);
    }
  }

  registerNew(): void {
    this.client.registerNewProfile();
  }

  accept(profile: StoredProfile): void {
    this.joinPending = false;
    this.joinError = null;
    this.saved = {
      version: 2,
      profileId: profile.profileId,
      profileToken: profile.profileToken,
      nick: profile.nick,
      color: profile.color,
    };
    saveProfile(this.saved);
    this.restoredProfileId = null;
    bindAudioProfile(profile, (preferences) =>
      this.client.sendSequencedWithSeq('update_audio_preferences', { preferences }),
    );
  }

  reset(preserveAudioPending: boolean): void {
    this.clearPending();
    clearAudioProfile(preserveAudioPending, this.saved?.profileId);
    this.saved = null;
    this.error = null;
  }

  join(nick: string, color: ParticipantColorId): void {
    if (this.joinPending || this.challenge) return;
    this.joinPending = true;
    this.joinError = null;
    if (!this.client.sendJoin(nick, color, loadSavedProfile()?.profileId)) {
      this.joinFailed(UI.join.serverUnreachable);
    }
  }

  joinFailed(message: string, code = 'entry'): void {
    this.joinPending = false;
    this.joinError = { code, message };
    if (code === 'profile_token_required') this.client.useCodeLogin();
  }

  restore(profileId: string): void {
    this.restoredProfileId = profileId;
  }

  onState(view: ClientViewState): void {
    const me = view.players.find((p) => p.id === view.viewerId);
    if (!me) return;
    const profileId = this.restoredProfileId;
    if (!profileId) return;
    this.saved = { ...this.saved, profileId, nick: me.name, color: me.preferredColor ?? me.color };
    saveProfile(this.saved);
    this.restoredProfileId = null;
  }

  update(nick: string, color: ParticipantColorId): void {
    this.error = null;
    const result = this.client.sendSequencedWithSeq('update_profile', { nick, color });
    if (!result.sent) {
      this.error = UI.join.serverUnreachable;
      return;
    }
    this.pending = true;
    this.pendingEdit = {
      ...this.saved,
      profileId: this.saved?.profileId ?? getOrCreateProfileId(),
      nick: nick.trim(),
      color,
      seq: result.seq,
    };
  }

  onAck(msg: Extract<ServerMessage, { type: 'ack' }>): void {
    audioProfileAck(msg);
    if (this.pendingEdit?.seq !== msg.seq) return;
    const edit = this.pendingEdit;
    this.pendingEdit = null;
    this.pending = false;
    if (msg.result === 'ok') {
      this.saved = { ...this.saved, profileId: edit.profileId, nick: edit.nick, color: edit.color };
      saveProfile(this.saved);
    } else this.error = msg.message || accountText.updateFailed;
  }

  clearPending(): void {
    this.joinPending = false;
    this.challenge = null;
    disconnectAudioProfile();
    if (this.pending) this.error = UI.join.serverUnreachable;
    this.pending = false;
    this.pendingEdit = null;
    this.restoredProfileId = null;
  }
}
