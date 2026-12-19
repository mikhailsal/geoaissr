import { hasTerminalControlCharacters } from '../../../shared/display-name';

function key(profileId: string) {
  return `geoaissr:room-name:${profileId}`;
}

export function previousRoomName(profileId: string) {
  try {
    const name = window.localStorage.getItem(key(profileId))?.trim();
    if (name && name.length <= 60 && !hasTerminalControlCharacters(name)) return name;
  } catch {
    // Private browsing may block storage.
  }
  return '';
}

export function rememberRoomName(profileId: string, name: string) {
  try {
    window.localStorage.setItem(key(profileId), name);
  } catch {
    // A saved suggestion is optional. Always continue to the created room.
  }
}

// The retained round uses a full navigation to release the game after an exit.
// Transfer an edit once in this tab, separately from the last successful creation.
export function carryRoomDraft(profileId: string, draft: string) {
  try {
    window.sessionStorage.setItem(key(profileId), draft);
  } catch {
    // Storage can be disabled. The room exit still needs to finish.
  }
}

export function takeRoomDraft(profileId: string) {
  try {
    const draft = window.sessionStorage.getItem(key(profileId));
    window.sessionStorage.removeItem(key(profileId));
    if (draft !== null && draft.length <= 60 && !hasTerminalControlCharacters(draft)) return draft;
  } catch {
    // Fall back to the normal suggestion.
  }
  return undefined;
}
