import {
  profileStorageScope,
  loadSavedProfile,
  getOrCreateProfileId,
  standaloneHandshake,
  isOwnerEntry,
} from './profile';

const TOKEN_PARAM_RE = /(?:^|&)t=([^&]+)/;
export interface SavedPlayerCreds {
  playerId: string;
  playerSecret: string;
}
function playerStorageKey(): string {
  return `geoaissr:player:${profileStorageScope()}`;
}

function tabTokenStorageKey(): string {
  return `geoaissr:tok:${profileStorageScope()}`;
}

// A tab-local hint for NMPZ framing, never an acknowledgement or a login credential.
// Legacy saved profiles and invitations alone cannot establish a previous admission.
function viewportProfileKey(): string {
  return `geoaissr:viewport-profile:${profileStorageScope()}`;
}

export function rememberViewportProfile(profileId: string | null): void {
  try {
    if (profileId) window.sessionStorage.setItem(viewportProfileKey(), profileId);
    else window.sessionStorage.removeItem(viewportProfileKey());
  } catch {
    // The first admitted state also triggers a viewport ping.
  }
}

export function isViewportReconnect(profileToken: string | null): boolean {
  if (!profileToken) return false;
  const saved = loadSavedProfile();
  if (saved?.profileToken !== profileToken) return false;
  try {
    return window.sessionStorage.getItem(viewportProfileKey()) === saved.profileId;
  } catch {
    return false;
  }
}

export function loadSavedCreds(): SavedPlayerCreds | null {
  try {
    const raw = window.localStorage.getItem(playerStorageKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPlayerCreds>;
    if (typeof parsed.playerId === 'string' && typeof parsed.playerSecret === 'string') {
      return { playerId: parsed.playerId, playerSecret: parsed.playerSecret };
    }
  } catch {
    // Ignore invalid storage payload
  }
  return null;
}

export function saveCreds(creds: SavedPlayerCreds): void {
  try {
    window.localStorage.setItem(playerStorageKey(), JSON.stringify(creds));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCreds(): void {
  try {
    window.localStorage.removeItem(playerStorageKey());
  } catch {
    // Ignore storage errors
  }
}

export function extractAndStripInviteToken(): string | null {
  const hash = window.location.hash;
  if (hash.length > 1) {
    const match = TOKEN_PARAM_RE.exec(hash.slice(1));
    let token: string | null = null;
    if (match?.[1]) {
      try {
        token = decodeURIComponent(match[1]);
      } catch {
        token = null;
      }
    }
    if (token) {
      try {
        window.sessionStorage.setItem(tabTokenStorageKey(), token);
      } catch {
        // Ignore sessionStorage unavailable
      }
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      return token;
    }
  }
  try {
    return window.sessionStorage.getItem(tabTokenStorageKey());
  } catch {
    return null;
  }
}

export function clearStoredSessionToken(): void {
  rememberViewportProfile(null);
  try {
    window.sessionStorage.removeItem(tabTokenStorageKey());
  } catch {
    // Ignore
  }
}

export function hasInviteFragment(): boolean {
  return TOKEN_PARAM_RE.test(window.location.hash.slice(1));
}

export function standaloneLogin(
  token: string | null,
  profileToken: string | null,
  registeringNew: boolean,
): string {
  const handshake = { ...standaloneHandshake(), expectedRole: isOwnerEntry() ? 'host' : undefined };
  if (profileToken) return JSON.stringify({ ...handshake, type: 'profile_login', profileToken });
  return JSON.stringify({
    ...handshake,
    type: 'hello',
    profileId: registeringNew ? undefined : getOrCreateProfileId(),
    token,
    ...(registeringNew ? null : loadSavedCreds()),
  });
}
