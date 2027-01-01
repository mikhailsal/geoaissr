import type { WsClientCallbacks } from './ws-client-callbacks';
import { localizeServerMessage } from '../i18n/service';
import { ConnectionTelemetry } from './telemetry';
import { socketUrl, viewportInDevicePixels } from './nmpz-viewport';
import { accountRoomId, returnToDirectory } from './account-room';
import type { StoredProfile } from '$shared/storage-schemas';
import type { ParticipantColorId } from '$shared/colors';
import type { ClientViewState, ServerMessage } from '$shared/protocol';
import { loadSavedProfile, normalizeProfileToken } from './profile';
import { MapLoadReporter, type MapLoadKind } from './map-load-reports';
import {
  standaloneLogin,
  isViewportReconnect,
  rememberViewportProfile,
  saveCreds,
  clearCreds,
  extractAndStripInviteToken,
  clearStoredSessionToken,
  hasInviteFragment,
} from './ws-session-storage';
export {
  loadSavedCreds,
  saveCreds,
  clearCreds,
  extractAndStripInviteToken,
  clearStoredSessionToken,
} from './ws-session-storage';
export type { SavedPlayerCreds } from './ws-session-storage';
const RECONNECT_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 10_000] as const;
const MAX_OFFLINE_BEFORE_ERROR_MS = 30_000;
const PING_INTERVAL_MS = 20_000;

export class GeoWsClient {
  private token: string | null = null;
  private profileToken: string | null = null;
  registeringNew = false;
  get hasInvitation(): boolean {
    return this.token !== null;
  }
  private ws: WebSocket | null = null;
  private readonly telemetry = new ConnectionTelemetry((payload) => this.sendRaw(payload));
  private seq = 1;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private attempt = 0;
  private disconnectedSince: number | null = null;
  private admitted = false;
  private wasAuthenticatedOnce = false;
  private intentionallyClosed = false;
  private fatalStop = false;
  private browserOffline = false;
  private listenersAttached = false;
  private readonly mapLoads = new MapLoadReporter((kind) =>
    this.sendSequenced('map_loaded', { kind }),
  );

  constructor(private readonly callbacks: WsClientCallbacks) {}

  private readonly handleOffline = (): void => {
    this.browserOffline = true;
    this.detachSocket();
    if (
      !this.intentionallyClosed &&
      !this.fatalStop &&
      (this.token || this.profileToken || accountRoomId())
    ) {
      this.scheduleReconnect();
    }
  };

  private readonly handleOnline = (): void => {
    this.browserOffline = false;
    if (
      !this.intentionallyClosed &&
      !this.fatalStop &&
      (this.token || this.profileToken || accountRoomId()) &&
      !this.isOpen()
    ) {
      this.clearReconnectTimer();
      this.openSocket();
    }
  };

  private readonly handleHashChange = (): void => {
    if (!hasInviteFragment()) return;
    const nextToken = extractAndStripInviteToken();
    if (!nextToken || this.wasAuthenticatedOnce) return;
    this.token = nextToken;
    if (this.profileToken) {
      if (this.fatalStop) this.registerNewProfile();
    } else this.restartInvitation();
  };

  registerNewProfile(): void {
    if (!this.token) return;
    this.registeringNew = true;
    this.profileToken = null;
    this.restartInvitation();
  }

  private restartInvitation(): void {
    this.intentionallyClosed = false;
    this.fatalStop = false;
    this.attempt = 0;
    this.disconnectedSince = null;
    this.wasAuthenticatedOnce = false;
    this.mapLoads.reset();
    this.clearTimers();
    this.detachSocket();
    this.callbacks.onHashToken?.();
    this.openSocket();
  }

  private attachBrowserListeners(): void {
    if (this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = true;
    this.browserOffline = !window.navigator.onLine;
    window.addEventListener('offline', this.handleOffline);
    window.addEventListener('online', this.handleOnline);
    window.addEventListener('hashchange', this.handleHashChange);
  }

  private detachBrowserListeners(): void {
    if (!this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = false;
    window.removeEventListener('offline', this.handleOffline);
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('hashchange', this.handleHashChange);
  }

  private detachSocket(): void {
    this.telemetry.disconnect();
    const prev = this.ws;
    this.ws = null;
    this.clearPingLoop();
    if (prev) prev.close();
  }

  sendMapLoadedOnce(kind: MapLoadKind): void {
    this.mapLoads.report(kind);
  }

  /** Re-sends map loads reported while the socket was down; call once the room is past the lobby. */
  flushPendingMapLoads(): void {
    this.mapLoads.flushPending();
  }

  start(): void {
    this.attachBrowserListeners();
    this.intentionallyClosed = false;
    this.fatalStop = false;
    if (accountRoomId()) {
      this.openSocket();
      return;
    }
    if (!this.token) {
      this.token = extractAndStripInviteToken();
    }
    if (!this.registeringNew) this.profileToken ??= loadSavedProfile()?.profileToken ?? null;
    if (!this.token && !this.profileToken) {
      this.callbacks.onNoToken();
      return;
    }
    this.openSocket();
  }

  login(raw: string): void {
    if (this.wasAuthenticatedOnce && this.profileToken) return;
    this.close();
    this.wasAuthenticatedOnce = false;
    this.registeringNew = false;
    this.profileToken = normalizeProfileToken(raw) ?? raw;
    this.retry();
  }

  useCodeLogin(reason?: 'host_required'): void {
    this.close();
    this.profileToken = null;
    this.wasAuthenticatedOnce = false;
    this.attachBrowserListeners();
    this.callbacks.onNoToken(reason);
  }

  logout(clearShared = true): void {
    this.close();
    this.registeringNew = false;
    this.token = null;
    this.profileToken = null;
    this.wasAuthenticatedOnce = false;
    this.mapLoads.reset();
    if (clearShared) clearCreds();
    clearStoredSessionToken();
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  retry(): void {
    if (accountRoomId()) this.detachSocket();
    this.disconnectedSince = null;
    this.attempt = 0;
    this.fatalStop = false;
    this.clearReconnectTimer();
    this.start();
  }

  close(): void {
    this.intentionallyClosed = true;
    this.detachBrowserListeners();
    this.clearTimers();
    this.detachSocket();
  }

  isOpen(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  sendRaw(payload: Record<string, unknown>): boolean {
    if (
      !this.admitted &&
      payload.type !== 'ping' &&
      payload.type !== 'join' &&
      payload.type !== 'accept_diagnostics'
    )
      return false;
    if (!this.isOpen() || !this.ws) {
      return false;
    }
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  sendSequencedWithSeq(
    type: string,
    fields: Record<string, unknown> = {},
  ): { sent: boolean; seq: number } {
    const seq = this.nextSeq();
    const sent = this.sendRaw({ type, seq, ...fields });
    return { sent, seq };
  }

  sendSequenced(type: string, fields: Record<string, unknown> = {}): boolean {
    return this.sendSequencedWithSeq(type, fields).sent;
  }

  sendJoin(nick: string, color: ParticipantColorId, profileId?: string): boolean {
    return this.sendSequenced('join', {
      nick,
      color,
      diagnosticsAccepted: true,
      profileId: this.registeringNew ? undefined : profileId,
    });
  }

  sendPin(roundNumber: number, lat: number, lng: number): boolean {
    return this.sendSequenced('set_pin', { roundNumber, lat, lng });
  }

  private openSocket(): void {
    this.clearReconnectTimer();
    const room = accountRoomId();
    if (!this.token && !this.profileToken && !room) return;
    if (this.browserOffline || !window.navigator.onLine) {
      this.browserOffline = true;
      this.scheduleReconnect();
      return;
    }
    this.callbacks.onSocketConnecting();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const reconnect = !room && isViewportReconnect(this.profileToken);
    const ws = new WebSocket(socketUrl(proto, room, reconnect));
    this.telemetry.disconnect();
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.attempt = 0;
      this.disconnectedSince = null;
      this.callbacks.onSocketOpen();
      if (room) {
        this.startPingLoop();
        return;
      }
      ws.send(standaloneLogin(this.token, this.profileToken, this.registeringNew));
      this.startPingLoop();
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws || typeof event.data !== 'string') return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(event.data) as ServerMessage;
      } catch {
        // Ignore malformed server payload.
        return;
      }
      // Kept outside the try block: an exception in a message handler is a bug and must stay visible.
      this.handleMessage(localizeServerMessage(msg));
    });

    ws.addEventListener('close', (event) => {
      if (this.ws !== ws) return;
      this.telemetry.disconnect();
      if (room && [4008, 4009].includes(event.code)) {
        returnToDirectory();
        return;
      }
      if ([4002, 4003, 4004].includes(event.code)) this.fatalStop = true;
      this.ws = null;
      this.clearPingLoop();
      if (!this.intentionallyClosed && !this.fatalStop) {
        this.scheduleReconnect();
      }
    });
  }

  private handleMessage(msg: ServerMessage): void {
    if (msg.type === 'diagnostics_required') {
      rememberViewportProfile(null);
      this.callbacks.onDiagnosticsRequired(msg);
      return;
    }
    if (msg.type === 'diagnostics_error') {
      this.callbacks.onDiagnosticsError(msg.message);
      return;
    }
    if (msg.type === 'state') {
      if (this.admitted) this.handleRoomState(msg);
      return;
    }
    this.dispatch(msg);
  }

  private handleRoomState(msg: Extract<ServerMessage, { type: 'state' }>): void {
    this.telemetry.state(msg.view);
    if (!this.reportedViewport && msg.view.viewerId !== '__unjoined__') {
      this.reportedViewport = true;
      this.sendViewport();
    }
    this.callbacks.onState(msg);
  }

  private restoreProfile(profile: StoredProfile): void {
    this.profileToken = profile.profileToken;
    if (this.admitted && !accountRoomId()) rememberViewportProfile(profile.profileId);
  }

  private dispatch(msg: ServerMessage): void {
    if (msg.type === 'profile_login_error' && msg.code === 'host_required') {
      if (!this.profileToken) {
        this.token = null;
        clearStoredSessionToken();
      }
      this.useCodeLogin('host_required');
      return;
    }
    switch (msg.type) {
      case 'pong':
        this.callbacks.onPong(msg.serverNow, msg.clientNow);
        break;
      case 'profile_login_ok':
        this.admitted = true;
        if (this.wasAuthenticatedOnce) this.callbacks.onBackOnline();
        this.wasAuthenticatedOnce = true;
        this.restoreProfile(msg.profile);
        saveCreds({ playerId: msg.playerId, playerSecret: msg.playerSecret });
        this.callbacks.onProfileLoginOk?.(msg);
        break;
      case 'profile_login_error':
        this.fatalStop = true;
        this.callbacks.onProfileLoginError?.(msg);
        break;
      case 'hello_ok':
        this.admitted = Boolean(msg.restoredPlayerId);
        if (this.wasAuthenticatedOnce) {
          this.callbacks.onBackOnline();
        }
        this.wasAuthenticatedOnce = true;
        if (!msg.restoredPlayerId && !this.registeringNew) clearCreds();
        if (msg.profile) this.restoreProfile(msg.profile);
        this.callbacks.onHelloOk(msg);
        break;
      case 'hello_error':
        if (msg.code === 'invalid_token') {
          this.token = null;
          if (!this.registeringNew) clearCreds();
          clearStoredSessionToken();
          this.fatalStop = true;
        } else if (msg.code === 'replaced_by_new_tab' || msg.code === 'update_required') {
          this.fatalStop = true;
        }
        this.callbacks.onHelloError(msg);
        break;
      case 'join_ok':
        this.admitted = true;
        this.registeringNew = false;
        this.restoreProfile(msg.profile);
        saveCreds({ playerId: msg.playerId, playerSecret: msg.playerSecret });
        this.callbacks.onJoinOk(msg);
        break;
      case 'join_error':
        if (msg.code === 'profile_token_required') this.fatalStop = true;
        this.callbacks.onJoinError(msg);
        break;
      case 'ack':
        this.callbacks.onAck(msg);
        break;
      case 'avatar_turn':
      case 'avatar_gesture':
        this.callbacks.onAvatarMotion(msg);
        break;
      case 'vision_check_result':
        this.callbacks.onVisionCheckResult(msg);
        break;
      case 'round_closing':
        this.callbacks.onRoundClosing(msg.gen);
        break;
      case 'final_bot_card':
        this.callbacks.onFinalBotCard(msg);
    }
  }

  private reportedViewport = false;
  private viewportTimer: number | undefined;

  private sendViewport = () => {
    this.sendRaw({
      type: 'ping',
      clientNow: Date.now(),
      viewport: this.admitted ? viewportInDevicePixels() : undefined,
    });
  };

  private onResize = () => {
    window.clearTimeout(this.viewportTimer);
    this.viewportTimer = window.setTimeout(this.sendViewport, 180);
  };

  private startPingLoop(): void {
    this.clearPingLoop();
    this.sendRaw({ type: 'ping', clientNow: Date.now() });
    this.pingTimer = window.setInterval(this.sendViewport, PING_INTERVAL_MS);
    window.addEventListener('resize', this.onResize);
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    const now = Date.now();
    this.disconnectedSince ??= now;
    if (now - this.disconnectedSince >= MAX_OFFLINE_BEFORE_ERROR_MS) {
      this.callbacks.onReconnectTimeout();
      return;
    }
    const idx = Math.min(this.attempt, RECONNECT_DELAYS_MS.length - 1);
    const delay = RECONNECT_DELAYS_MS[idx] ?? 10_000;
    this.attempt += 1;
    this.callbacks.onReconnecting(this.attempt);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.browserOffline || !window.navigator.onLine) {
        this.scheduleReconnect();
        return;
      }
      this.openSocket();
    }, delay);
  }

  private clearPingLoop(): void {
    this.admitted = false;
    this.reportedViewport = false;
    window.clearTimeout(this.viewportTimer);
    window.removeEventListener('resize', this.onResize);
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearPingLoop();
    this.clearReconnectTimer();
  }
}

export type { ClientViewState, WsClientCallbacks };
