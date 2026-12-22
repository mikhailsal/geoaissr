import { LobbyAvatars } from './lobby-avatars.svelte';
import { GameCommands } from './game-commands.svelte';
import type { ParticipantColorId } from '$shared/colors';
import type {
  ClientViewState,
  ConfirmedReaders,
  LobbySummary,
  RoundResultEntryView,
  ServerMessage,
} from '$shared/protocol';
import { ServerClock } from './clock';
import {
  clearProfile,
  getOrCreateProfileId,
  isProfileLogout,
  loadSavedProfile,
  publishLogout,
} from './profile';
import { ProfileSession } from './profile-session.svelte';
import { subscribeMapsAuthFailure } from './maps-loader';
import { GeoWsClient, type WsClientCallbacks } from './ws-client';
import { RU } from '../i18n/ru';
export type AuthScreenError =
  | 'no_token'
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
  lobbySummary = $state<LobbySummary | null>(null);
  view = $state<ClientViewState | null>(null);
  connectionState = $state<'connecting' | 'connected' | 'reconnecting' | 'offline_failed'>(
    'connecting',
  );
  reconnectAttempt = $state(0);
  backOnline = $state(false);
  offlinePinWarning = $state(false);
  mapsJsFatalError = $state<string | null>(null);

  joinPending = $state(false);
  joinError = $state<{ code: string; message: string } | null>(null);
  startMatchPending = $state(false);
  submittingGuess = $state(false);
  closingRoundGen = $state<number | null>(null);
  localPin = $state<{ roundNumber: number; lat: number; lng: number } | null>(null);
  checkingVisionBotId = $state<string | null>(null);
  visionToastByBot = $state<Record<string, VisionToast | undefined>>({});
  activeBotCard = $state<{ roundNumber: number; entry: RoundResultEntryView } | null>(null);
  clockTick = $state(0);
  private readonly clock = new ServerClock();
  private readonly wsClient: GeoWsClient;
  readonly profile: ProfileSession;
  readonly avatars: LobbyAvatars;
  private backOnlineTimer: number | null = null;
  private clockTimer: number | null = null;
  private unsubMapsAuth: (() => void) | null = null;
  private startMatchSeq: number | null = null;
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
    this.lobbySummary = msg.lobbySummary;
    this.joined = Boolean(msg.restoredPlayerId);
    if (msg.restoredPlayerId) this.profile.restore(msg.restoredProfileId ?? getOrCreateProfileId());
    this.resendPinOnNextState = true;
    this.authError = null;
    this.authState = 'ready';
    const draft = this.profile.registrationDraft;
    if (!msg.restoredPlayerId && draft && !this.wsClient.registeringNew) {
      this.authState = 'checking';
      this.join(draft.nick, draft.color);
    }
  }

  private handleAck(msg: Extract<ServerMessage, { type: 'ack' }>): void {
    const { seq } = msg;
    this.pendingCamera.delete(seq);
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
      this.startMatchPending = false;
      this.startMatchSeq = null;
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
    this.joined = true;
    this.authState = 'ready';
  }

  private buildWsCallbacks(): WsClientCallbacks {
    return {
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
      onReconnectTimeout: () => {
        this.connectionState = 'offline_failed';
        this.clearTransientPending();
        if (!this.joined && this.authState === 'checking') {
          this.authState = 'error';
          this.authError = 'unreachable';
        }
      },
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
        this.profile.canRegister = this.wsClient.hasInvitation;
        this.authState = 'error';
        this.authError = msg.code;
      },
      onJoinOk: (msg) => {
        this.profile.accept(msg.profile);
        this.showCodeNotice = true;
        this.joinPending = false;
        this.joinError = null;
        this.joined = true;
        this.authState = 'ready';
      },
      onJoinError: this.applyJoinError.bind(this),
      onAck: this.handleAck.bind(this),
      onAvatarMotion: (msg) => {
        this.avatars.receive(msg);
      },
      onVisionCheckResult: (msg) => {
        if (this.checkingVisionBotId === msg.botId) this.checkingVisionBotId = null;
        this.visionToastByBot = {
          ...this.visionToastByBot,
          [msg.botId]: { passed: msg.passed, elapsedMs: msg.elapsedMs, message: msg.message },
        };
      },
      onState: (msg) => {
        this.applyStateUpdate(msg.serverNow, msg.view);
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
    this.pendingCamera.clear();
    this.clearBotAction();
    this.resetResults();
    this.avatars.reset();
    this.profile.clearPending();
    this.joinPending = false;
    this.checkingVisionBotId = null;
    this.startMatchPending = false;
    this.startMatchSeq = null;
    this.submittingGuess = false;
    this.submitGuessSeq = null;
  }

  private resetForHashToken(): void {
    this.authState = 'checking';
    this.authError = null;
    this.connectionState = 'connecting';
    this.reconnectAttempt = 0;
    this.joined = false;
    this.clearTransientPending();
    this.pinDirty = false;
    this.localPin = null;
    this.joinError = null;
    this.backOnline = false;
  }

  private applyJoinError(msg: Extract<ServerMessage, { type: 'join_error' }>): void {
    this.joinPending = false;
    this.profile.cancelJoin();
    this.authState = 'ready';
    this.lobbySummary = msg.lobbySummary;
    this.joinError = { code: msg.code, message: msg.message };
    if (msg.code === 'profile_token_required') this.wsClient.useCodeLogin();
  }

  private triggerBackOnline(): void {
    this.backOnline = true;
    if (this.backOnlineTimer !== null) window.clearTimeout(this.backOnlineTimer);
    this.backOnlineTimer = window.setTimeout(() => {
      this.backOnline = false;
    }, 2_000);
  }

  private applyHelloError(
    code: 'invalid_token' | 'room_full' | 'replaced_by_new_tab' | 'unauth_timeout',
  ): void {
    this.authState = 'error';
    if (code === 'invalid_token') this.authError = 'invalid_token';
    else if (code === 'replaced_by_new_tab') this.authError = 'replaced_tab';
    else if (code === 'room_full') this.authError = 'room_full';
    else this.authError = 'unreachable';
  }

  private applyStateUpdate(serverNow: number, view: ClientViewState): void {
    this.clock.seed(serverNow, Date.now());
    const prevRound = this.view?.roundNumber;
    const prevPhase = this.view?.phase;
    if (view.phase !== 'LOBBY' || !view.viewerIsHost) this.clearBotAction();
    this.onResultsView(this.view, view);
    this.view = view;
    this.connectionState = 'connected';
    this.reconnectAttempt = 0;
    this.profile.onState(view);
    this.joined = view.viewerId !== '__unjoined__';
    if (view.phase !== 'LOBBY') {
      this.startMatchPending = false;
      this.startMatchSeq = null;
    }
    if (prevPhase === 'LOBBY' && prevPhase !== view.phase) this.avatars.reset();
    if (prevRound !== view.roundNumber || prevPhase !== view.phase) {
      if (view.phase !== 'ROUND_RESULTS') this.activeBotCard = null;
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
    if (isProfileLogout(event, this.profile.saved?.profileId ?? null)) this.logout(false);
  };

  login(raw: string): void {
    if (this.joined || raw.length > 64) return;
    if (this.clockTimer === null) this.connect();
    this.authState = 'checking';
    this.authError = null;
    this.wsClient.login(raw);
  }

  useCodeLogin(): void {
    this.wsClient.useCodeLogin();
    this.joinError = null;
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
    this.lobbySummary = null;
    this.view = null;
    this.localPin = null;
    this.unsentPanoLoaded = null;
    this.resendPinOnNextState = false;
    this.activeBotCard = null;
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

  join(nick: string, color: ParticipantColorId): void {
    this.joinError = null;
    this.joinPending = true;
    if (!this.profile.join(nick, color)) {
      this.authState = 'ready';
      this.joinPending = false;
      this.joinError = { code: 'offline', message: RU.join.serverUnreachable };
    }
  }

  checkBotVision(botId: string): void {
    this.checkingVisionBotId = botId;
    this.visionToastByBot = { ...this.visionToastByBot, [botId]: undefined };
    if (!this.wsClient.sendSequenced('check_bot_vision', { botId })) {
      this.checkingVisionBotId = null;
    }
  }

  startMatch(confirmedReaders?: ConfirmedReaders): void {
    this.startMatchPending = true;
    const res = this.wsClient.sendSequencedWithSeq('start_match', {
      confirmedReaders,
      lobbyReady: true,
    });
    this.startMatchSeq = res.seq;
    if (!res.sent) {
      this.startMatchPending = false;
      this.startMatchSeq = null;
    }
  }

  sendPanoLoaded(roundNumber: number, countedLoad: boolean): void {
    const sent = this.wsClient.sendSequenced('pano_loaded', { roundNumber, countedLoad });
    // PanoView reports once per round; keep an unsent report for the next connection.
    this.unsentPanoLoaded = sent ? null : { roundNumber, countedLoad };
  }

  reportClientError(source: 'maps_js' | 'pano' | 'map', code: string, message: string): void {
    if (source === 'maps_js' && code !== 'OK') {
      this.mapsJsFatalError ??= RU.round.mapsBlocked;
    }
    this.wsClient.sendSequenced('client_error', {
      source,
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

  openBotCard(roundNumber: number, entry: RoundResultEntryView): void {
    this.activeBotCard = { roundNumber, entry };
  }

  closeBotCard(): void {
    if (!this.activeBotCard) return;
    this.activeBotCard = null;
  }
}
