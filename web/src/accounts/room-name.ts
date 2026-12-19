import { hasTerminalControlCharacters } from '$shared/display-name';

function key(profileId: string) {
  return `geoaissr:room-name:${profileId}`;
}

export function previousRoomName(profileId: string) {
  try {
    const name = localStorage.getItem(key(profileId))?.trim();
    if (name && name.length <= 60 && !hasTerminalControlCharacters(name)) return name;
  } catch {
    // Private browsing may block storage.
  }
  return '';
}

export function rememberRoomName(profileId: string, name: string) {
  try {
    localStorage.setItem(key(profileId), name);
  } catch {
    // A saved suggestion is optional. Always continue to the created room.
  }
}
