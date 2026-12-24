import type { ServerMessage } from '$shared/protocol';

export interface WsClientCallbacks {
  onNoToken: (reason?: 'host_required') => void;
  onProfileLoginOk?: (msg: Extract<ServerMessage, { type: 'profile_login_ok' }>) => void;
  onProfileLoginError?: (msg: Extract<ServerMessage, { type: 'profile_login_error' }>) => void;
  onHashToken?: () => void;
  onSocketConnecting: () => void;
  onSocketOpen: () => void;
  onBackOnline: () => void;
  onReconnecting: (attempt: number) => void;
  onReconnectTimeout: () => void;
  onPong: (serverNow: number, clientNow: number) => void;
  onHelloOk: (msg: Extract<ServerMessage, { type: 'hello_ok' }>) => void;
  onHelloError: (msg: Extract<ServerMessage, { type: 'hello_error' }>) => void;
  onJoinOk: (msg: Extract<ServerMessage, { type: 'join_ok' }>) => void;
  onJoinError: (msg: Extract<ServerMessage, { type: 'join_error' }>) => void;
  onAck: (msg: Extract<ServerMessage, { type: 'ack' }>) => void;
  onAvatarMotion: (msg: Extract<ServerMessage, { type: 'avatar_turn' | 'avatar_gesture' }>) => void;
  onVisionCheckResult: (msg: Extract<ServerMessage, { type: 'vision_check_result' }>) => void;
  onState: (msg: Extract<ServerMessage, { type: 'state' }>) => void;
  onRoundClosing: (gen: number) => void;
  onFinalBotCard: (msg: Extract<ServerMessage, { type: 'final_bot_card' }>) => void;
  onDiagnosticsRequired: (msg: Extract<ServerMessage, { type: 'diagnostics_required' }>) => void;
  onDiagnosticsError: (message: string) => void;
}
