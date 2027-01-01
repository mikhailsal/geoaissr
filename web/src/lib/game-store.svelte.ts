import { accountRoomId } from './account-room';
import { LobbyAvatars } from './lobby-avatars.svelte';
import { GameCommands } from './game-commands.svelte';
import type { ClientViewState, ConfirmedReaders, ServerMessage } from '$shared/protocol';
import { LockedMount, OpeningOutbox, type Opening } from './opening-view';
import { ServerClock } from './clock';
import {
  clearProfile,
  getOrCreateProfileId,
  isProfileLogout,
  loadSavedProfile,
  publishLogout,
  profileStorageKey,
} from './profile';
import { ProfileSession } from './profile-session.svelte';
import { subscribeMapsAuthFailure } from './maps-loader';
import { GeoWsClient, type WsClientCallbacks } from './ws-client';
import { UI } from '../i18n/messages';
export type AuthScreenError =
  | 'no_token'
  | 'update_required'
  | 'invalid_token'
  | 'replaced_tab'
  | 'room_full'
  | 'unreachable'
  | 'invalid_profile_token'
  | 'host_required'
  | 'profile_store_unavailable';
export interface VisionToast {
  passed: boolean;
  elapsedMs: number;
  message: string;
}
export class GameStore extends GameCommands {
  protected get client(): GeoWsClient {
    return this.wsClient;
  }
  authState = $state<'checking' | 'error' | 'ready'>('checking');
  authError = $state<AuthScreenError | null>(null);
  joined = $state(false);
  showCodeNotice = $state(false);
  role = $state<'host' | 'guest' | null>(null);
  browserMapsKey = $state<string | null>(null);
  fakeMode = $state(false);
  view = $state<ClientViewState | null>(null);
  connectionState = $state<'connecting' | 'connected' | 'reconnecting' | 'offline_failed'>(
    'connecting',
  );
  reconnectAttempt = $state(0);
  backOnline = $state(false);
  offlinePinWarning = $state(false);
  mapsJsFatalError = $state<string | null>(null);

  private startMatchSeq = $state<number | null>(null);
  readonly startMatchPending = $derived(this.startMatchSeq !== null);
  startMatchError = $state<string | null>(null);
  submittingGuess = $state(false);
  closingRoundGen = $state<number | null>(null);
  localPin = $state<{ roundNumber: number; lat: number; lng: number } | null>(null);
  visionToastByBot = $state<Record<string, VisionToast | undefined>>({});
  clockTick = $state(0);
  private readonly clock = new ServerClock();
  private readonly wsClient: GeoWsClient;
  readonly lockedMount = new LockedMount((fields) =>
    this.wsClient.sendSequencedWithSeq('reserve_locked_pano', fields),
  );
  private readonly openings = new OpeningOutbox((fields) =>
    this.wsClient.sendSequencedWithSeq('view_rendered', fields),
  );
  readonly profile: ProfileSession;
  readonly avatars: LobbyAvatars;
  private backOnlineTimer: number | null = null;
  private clockTimer: number | null = null;
  private unsubMapsAuth: (() => void) | null = null;
  private submitGuessSeq: number | null = null;
  private pinDirty = false;
  /** After a reconnect, re-send a pin the server may never have received. */
  private resendPinOnNextState = false;
  private unsentPanoLoaded: { roundNumber: number; countedLoad: boolean } | null = null;

  constructor(private readonly onGuessAccepted: () => void = () => undefined) {
    super();
    this.wsClient = new GeoWsClient(this.buildWsCallbacks());
    this.avatars = new LobbyAvatars(this.wsClient);
    this.profile = new ProfileSession(this.wsClient);
  }

  private handleHelloOk(msg: Extract<ServerMessage, { type: 'hello_ok' }>): void {
    this.clearTransientPending();
    this.clock.seed(msg.serverNow, Date.now());
    if (msg.profile) this.profile.accept(msg.profile);
    this.role = msg.role;
    this.browserMapsKey = msg.browserMapsKey;
    this.fakeMode = msg.fakeMode;
    this.joined = Boolean(msg.restoredPlayerId);
    if (msg.restoredPlayerId) this.profile.restore(msg.restoredProfileId ?? getOrCreateProfileId());
    this.resendPinOnNextState = true;
    this.authError = null;
    this.authState = 'ready';
    this.profile.joinError = null;
  }

  private handleAck(msg: Extract<ServerMessage, { type: 'ack' }>): void {
    const { seq } = msg;
    this.openings.acknowledge(seq);
    this.lockedMount.acknowledge(seq, msg.result === 'ok');
    if (this.pendingRules.get(seq)?.dejavuFilters) this.filterError = msg.result !== 'ok';
    this.pendingRules.delete(seq);
    this.onBotAck(msg);
    this.avatars.onAck(msg);
    this.profile.onAck(msg);
    this.onResultsAck(seq, msg.result);
    if (seq === this.submitGuessSeq) {
      if (msg.result === 'ok') this.onGuessAccepted();
      this.submittingGuess = false;
      this.submitGuessSeq = null;
    }
    if (seq === this.startMatchSeq) {
      this.startMatchSeq = null;
      this.startMatchError = msg.result === 'ok' ? null : (msg.message ?? null);
    }
  }

  private handleProfileLoginOk(msg: Extract<ServerMessage, { type: 'profile_login_ok' }>): void {
    this.handleHelloOk({
      ...msg,
      type: 'hello_ok',
      role: msg.profile.role,
      restoredPlayerId: msg.playerId,
      restoredProfileId: msg.profile.profileId,
    });
  }

  private requireDiagnostics(msg: Extract<ServerMessage, { type: 'diagnostics_required' }>): void {
    this.resetForHashToken();
    this.view = null;
    this.showCodeNotice = false;
    this.profile.challenge = msg;
  }

  private reconnectTimeout(): void {
    this.connectionState = 'offline_failed';
    this.clearTransientPending();
    if (!this.joined && this.authState === 'checking') {
      this.authState = 'error';
      this.authError = 'unreachable';
    }
  }

  private buildWsCallbacks(): WsClientCallbacks {
    return {
      onDiagnosticsRequired: this.requireDiagnostics.bind(this),
      onDiagnosticsError: (message) => {
        this.profile.joinFailed(message);
      },
      onNoToken: (reason) => {
        this.profile.canRegister = this.wsClient.hasInvitation;
        this.clearTransientPending();
        this.authState = 'error';
        this.authError = reason ?? 'no_token';
      },
      onHashToken: () => {
        this.resetForHashToken();
        if (this.clockTimer === null) this.startRuntime();
      },
      onSocketConnecting: () => {
        if (this.connectionState !== 'reconnecting') this.connectionState = 'connecting';
      },
      onSocketOpen: () => {
        this.offlinePinWarning = false;
      },
      onBackOnline: this.triggerBackOnline.bind(this),
      onReconnecting: (attempt) => {
        this.connectionState = 'reconnecting';
        this.reconnectAttempt = attempt;
        this.clearTransientPending();
      },
      onReconnectTimeout: this.reconnectTimeout.bind(this),
      onPong: (serverNow, clientNow) => {
        this.clock.recordPong(serverNow, clientNow, Date.now());
      },
      onHelloOk: this.handleHelloOk.bind(this),
      onHelloError: (msg) => {
        this.clearTransientPending();
        this.applyHelloError(msg.code);
      },
      onProfileLoginOk: this.handleProfileLoginOk.bind(this),
      onProfileLoginError: (msg) => {
        this.clearTransientPending();
        this.profile.canRegister = this.wsClient.hasInvitation;
        this.authState = 'error';
        this.authError = msg.code;
      },
      onJoinOk: (msg) => {
        this.profile.accept(msg.profile);
        this.showCodeNotice = true;
        this.joined = true;
        this.authState = 'ready';
      },
      onJoinError: (msg) => {
        this.profile.joinFailed(msg.message, msg.code);
      },
      onAck: this.handleAck.bind(this),
      onAvatarMotion: (msg) => {
        this.avatars.receive(msg);
      },
      onVisionCheckResult: (msg) => {
        this.clearVisionCheck(msg.botId);
        this.visionToastByBot = {
          ...this.visionToastByBot,
          [msg.botId]: { passed: msg.passed, elapsedMs: msg.elapsedMs, message: msg.message },
        };
      },
      onState: (msg) => {
        this.applyStateUpdate(msg.serverNow, msg.view, msg.lobbySeq);
      },
      onFinalBotCard: this.onFinalBotCard.bind(this),
      onRoundClosing: (gen) => {
        if (this.view?.phase !== 'ROUND_ACTIVE' || this.view.gen !== gen) return;
        this.closingRoundGen = gen;
        this.wsClient.sendSequenced('round_pins_sent', { gen });
      },
    };
  }
  private clearTransientPending(): void {
    this.pendingRules.clear();
    this.pendingBotEdits.clear();
    this.filterError = false;
    this.clearBotAction();
    this.resetResults();
    this.avatars.reset();
    this.profile.clearPending();
    this.syncVisionChecks();
    this.startMatchError = null;
    this.startMatchSeq = null;
    this.submittingGuess = false;
    this.submitGuessSeq = null;
  }

  private resetForHashToken(): void {
    this.openings.clear();
    this.authState = 'checking';
    this.authError = null;
    this.connectionState = 'connecting';
    this.reconnectAttempt = 0;
    this.joined = false;
    this.clearTransientPending();
    this.pinDirty = false;
    this.localPin = null;
    this.profile.joinError = null;
    this.backOnline = false;
  }

  private triggerBackOnline(): void {
    this.backOnline = true;
    if (this.backOnlineTimer !== null) window.clearTimeout(this.backOnlineTimer);
    this.backOnlineTimer = window.setTimeout(() => {
      this.backOnline = false;
    }, 2_000);
  }

  private applyHelloError(code: Extract<ServerMessage, { type: 'hello_error' }>['code']): void {
    this.authState = 'error';
    if (code === 'invalid_token' || code === 'update_required') this.authError = code;
    else if (code === 'replaced_by_new_tab') this.authError = 'replaced_tab';
    else if (code === 'room_full') this.authError = 'room_full';
    else this.authError = 'unreachable';
  }

  private applyStateUpdate(serverNow: number, view: ClientViewState, lobbySeq?: number): void {
    this.clock.seed(serverNow, Date.now());
    const prevRound = this.view?.roundNumber;
    const prevPhase = this.view?.phase;
    this.startMatchError = null;
    if (view.phase !== 'LOBBY' || !view.viewerIsHost) {
      this.clearBotAction();
      this.startMatchSeq = null;
    }
    this.syncVisionChecks(view);
    this.onResultsView(this.view, view, lobbySeq);
    this.view = view;
    this.connectionState = 'connected';
    this.reconnectAttempt = 0;
    this.profile.onState(view);
    this.joined = view.viewerId !== '__unjoined__';
    if (view.phase === 'LOBBY') this.avatars.syncBots(view.bots);
    else if (prevPhase === 'LOBBY') this.avatars.reset();
    if (prevRound !== view.roundNumber || prevPhase !== view.phase) {
      this.closingRoundGen = null;
      this.pinDirty = false;
      if (view.phase !== 'ROUND_ACTIVE') {
        this.localPin = null;
        this.submittingGuess = false;
        // The final answer may broadcast results before its acknowledgement arrives.
        if (prevRound !== view.roundNumber) this.submitGuessSeq = null;
      }
    }
    if (view.active?.myPin) {
      const sameRound = this.localPin?.roundNumber === view.roundNumber;
      if (!sameRound || !this.pinDirty) {
        this.localPin = {
          roundNumber: view.roundNumber,
          lat: view.active.myPin.lat,
          lng: view.active.myPin.lng,
        };
      }
    }
    if (this.resendPinOnNextState) {
      this.resendPinOnNextState = false;
      this.openings.reconnect(view, this.serverNow());
      this.lockedMount.reconnect(view);
      this.resendDirtyPin(view);
      this.resendUnsentPanoLoaded(view);
    }
    // A map that finished loading while the socket was down is reported once the room is past the
    // lobby: the server ignores map loads there. Kept outside the one-shot block above on purpose.
    if (this.joined && view.phase !== 'LOBBY') this.wsClient.flushPendingMapLoads();
  }

  private resendUnsentPanoLoaded(view: ClientViewState): void {
    const pending = this.unsentPanoLoaded;
    this.unsentPanoLoaded = null;
    if (!pending || pending.roundNumber !== view.roundNumber) return;
    if (view.phase !== 'ROUND_LOADING' && view.phase !== 'ROUND_ACTIVE') return;
    this.sendPanoLoaded(pending.roundNumber, pending.countedLoad);
  }

  private resendDirtyPin(view: ClientViewState): void {
    const pin = this.localPin;
    if (view.phase !== 'ROUND_ACTIVE' || !view.active || view.active.myConfirmed) return;
    if (!this.pinDirty || pin?.roundNumber !== view.roundNumber) return;
    this.offlinePinWarning = !this.wsClient.sendPin(pin.roundNumber, pin.lat, pin.lng);
  }

  private readonly handleStorage = (event: StorageEvent): void => {
    const id = this.profile.saved?.profileId ?? null;
    if (isProfileLogout(event, id)) this.logout(false);
    else if (
      !this.joined &&
      !accountRoomId() &&
      this.authState !== 'error' &&
      event.key === profileStorageKey() &&
      event.newValue &&
      loadSavedProfile()?.profileId !== id
    ) {
      this.wsClient.close();
      this.clearTransientPending();
      this.profile.saved = loadSavedProfile();
      this.applyHelloError('replaced_by_new_tab');
    }
  };

  login(raw: string): void {
    if (this.joined || raw.length > 64) return;
    if (this.clockTimer === null) this.connect();
    this.authState = 'checking';
    this.authError = null;
    this.profile.joinError = null;
    this.wsClient.login(raw);
  }

  useCodeLogin(): void {
    this.wsClient.useCodeLogin();
    this.profile.joinError = null;
  }

  logout(notify = true): void {
    const profileId = this.profile.saved?.profileId ?? null;
    const clearShared = notify || loadSavedProfile()?.profileId === profileId;
    this.wsClient.logout(clearShared);
    this.destroy();
    clearProfile(clearShared);
    this.profile.reset(notify);
    this.resetForHashToken();
    this.authState = 'error';
    this.authError = 'no_token';
    this.role = null;
    this.browserMapsKey = null;
    this.fakeMode = false;
    this.view = null;
    this.localPin = null;
    this.unsentPanoLoaded = null;
    this.resendPinOnNextState = false;
    this.mapsJsFatalError = null;
    this.offlinePinWarning = false;
    this.visionToastByBot = {};
    this.showCodeNotice = false;
    if (notify) publishLogout(profileId);
    window.addEventListener('storage', this.handleStorage);
    this.wsClient.useCodeLogin();
  }

  private startRuntime(): void {
    window.addEventListener('storage', this.handleStorage);
    this.unsubMapsAuth?.();
    this.unsubMapsAuth = subscribeMapsAuthFailure((msg) => {
      this.mapsJsFatalError = msg;
      this.reportClientError('maps_js', 'gm_authFailure', msg);
    });
    if (this.clockTimer !== null) {
      window.clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    this.clockTimer = window.setInterval(() => {
      this.clockTick += 1;
    }, 250);
  }

  connect(): void {
    this.startRuntime();
    this.wsClient.start();
  }

  retryConnect(): void {
    this.authState = 'checking';
    this.authError = null;
    this.wsClient.retry();
  }

  destroy(): void {
    this.clearTransientPending();
    window.removeEventListener('storage', this.handleStorage);
    this.wsClient.close();
    this.unsubMapsAuth?.();
    if (this.backOnlineTimer !== null) window.clearTimeout(this.backOnlineTimer);
    if (this.clockTimer !== null) window.clearInterval(this.clockTimer);
    this.clockTimer = null;
    this.backOnlineTimer = null;
  }

  serverNow(): number {
    return this.clockTick >= 0 ? this.clock.now(Date.now()) : this.clock.now(Date.now());
  }

  remainingMs(endsAt: number): number {
    return Math.max(0, endsAt - this.serverNow());
  }

  checkBotVision(botId: string): void {
    if (!this.startVisionCheck(botId, this.view)) return;
    this.visionToastByBot = { ...this.visionToastByBot, [botId]: undefined };
  }

  startMatch(confirmedReaders?: ConfirmedReaders): void {
    this.startMatchError = null;
    const res = this.wsClient.sendSequencedWithSeq('start_match', {
      confirmedReaders,
      lobbyReady: true,
    });
    this.startMatchSeq = res.sent ? res.seq : null;
  }

  sendOpening(opening: Opening): void {
    if (this.closingRoundGen !== opening.fields.gen) {
      this.openings.record(opening, this.view, this.serverNow());
    }
  }

  sendPanoLoaded(roundNumber: number, countedLoad: boolean): void {
    const sent = this.wsClient.sendSequenced('pano_loaded', { roundNumber, countedLoad });
    // PanoView reports once per round; keep an unsent report for the next connection.
    this.unsentPanoLoaded = sent ? null : { roundNumber, countedLoad };
  }

  reportClientError(source: 'maps_js' | 'pano' | 'map', code: string, message: string): void {
    if (source === 'maps_js' && code !== 'OK') {
      this.mapsJsFatalError ??= UI.round.mapsBlocked;
    }
    this.wsClient.sendSequenced('client_error', {
      source,
      gen: source === 'pano' ? this.view?.gen : undefined,
      code: code.slice(0, 120),
      message: message.slice(0, 400),
    });
  }

  setPin(roundNumber: number, lat: number, lng: number): void {
    this.localPin = { roundNumber, lat, lng };
    this.pinDirty = true;
    const sent = this.wsClient.sendPin(roundNumber, lat, lng);
    this.offlinePinWarning = !sent;
  }

  submitGuess(roundNumber: number, lat: number, lng: number): void {
    this.localPin = { roundNumber, lat, lng };
    this.pinDirty = true;
    this.submittingGuess = true;
    const res = this.wsClient.sendSequencedWithSeq('submit_guess', { roundNumber, lat, lng });
    this.submitGuessSeq = res.seq;
    if (!res.sent) {
      this.submittingGuess = false;
      this.submitGuessSeq = null;
      this.offlinePinWarning = true;
    }
  }
}
