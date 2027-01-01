import { accountErrorsFor, accountText } from '../i18n/shell';
import { language, type Language } from '../i18n/locale';
import type { ParticipantColorId } from '$shared/colors';
import { serviceMessage } from '../i18n/service';

export interface Account {
  color: ParticipantColorId;
  profileId: string;
  login: string;
  nick: string;
  canHost: boolean;
  isOwner: boolean;
}
export interface AccountSession {
  account: Account | null;
  diagnosticsChallenge?: string;
}
export interface Room {
  id: string;
  name: string;
  host: string;
  ownerId: string;
  players: number;
  capacity: number;
  phase: string;
}
export type ExitRoom = (
  action: 'close' | 'leave',
  id: string,
  options?: { onConfirmed?: () => void },
) => Promise<void>;

export interface Directory {
  needsResetConfirm?: boolean;
  rooms: Room[];
  revokedRoom?: Pick<Room, 'id' | 'name'>;
  activeRoomId: string | null;
}
export function canEnterRoom(directory: Directory, room: Room) {
  return !directory.activeRoomId && room.players < room.capacity;
}
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly claimChallenge?: string,
  ) {
    super(message);
  }
}
export async function api<T = unknown>(
  path: string,
  body?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    signal,
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => null);
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : accountText.failedRequest;
    const code =
      data && typeof data === 'object' && 'code' in data && typeof data.code === 'string'
        ? data.code
        : undefined;
    const claimChallenge =
      data &&
      typeof data === 'object' &&
      'claimChallenge' in data &&
      typeof data.claimChallenge === 'string'
        ? data.claimChallenge
        : undefined;
    throw new RequestError(res.status, message, code, claimChallenge);
  }
  return (await res.json()) as T;
}
export function roomUrl(id: string): string {
  return `/?${new URLSearchParams({ room: id }).toString()}`;
}
export function captureTicket() {
  const url = new URL(location.href);
  const hash = new URLSearchParams(url.hash.slice(1));
  for (const kind of ['bootstrap', 'reset', 'invite'] as const) {
    if (!hash.has(kind)) continue;
    url.hash = '';
    history.replaceState(null, '', url);
    return { kind, value: hash.get(kind) ?? '' };
  }
  return null;
}
export type Ticket = ReturnType<typeof captureTicket>;
export function describeError(e: unknown, selected: Language = language): string {
  const errors = accountErrorsFor(selected);
  if (!(e instanceof RequestError)) return errors.noConnection;
  if (e.message === accountText.failedRequest) return errors.failedRequest;
  return serviceMessage(e.message, selected === 'ru');
}

// Cookie writes must also stay ordered across tabs. Web Locks are available
// on HTTPS and localhost; plain HTTP installations still serialize per tab.
export async function withSessionLock<T>(signal: AbortSignal, send: () => Promise<T>): Promise<T> {
  if (!('locks' in navigator)) return send();
  const result = await navigator.locks.request('geoaissr-account-cookie', { signal }, send);
  return result;
}
