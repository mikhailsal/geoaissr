import { resultText } from '../i18n/results';
import { mapLabel } from '../i18n/geography';
import { lobbyAppearance } from '../../../shared/avatar';
import type { GhostSeat } from '../../../shared/ghost';
import type { MapId } from '../../../shared/maps';
import type { LobbySettingsPatch } from '../../../shared/protocol';

export const ghostTitle = resultText.ghostTitle;
export const unranked = resultText.unranked;
export type GhostAction = (choice: { token: string } | { ghostId: string }) => void;

export function mapTitle({ map, ghostMode }: { map: MapId; ghostMode?: boolean }): string {
  return ghostMode ? ghostTitle : mapLabel(map);
}

export function mapPatch(map: MapId | 'ghost'): LobbySettingsPatch {
  if (map === 'ghost' || map === 'dejavu') return { map: 'dejavu', ghostMode: map === 'ghost' };
  return { map };
}

export function ghostName(player: { name: string; isGhost?: boolean }): string {
  return player.isGhost ? `${resultText.ghost} · ${player.name}` : player.name;
}

export function ghostPerformer(seat: GhostSeat) {
  return {
    ...seat,
    appearance: lobbyAppearance(seat, false),
    slotLabel: null,
    ai: false,
    wins6h: 0,
    isHost: false,
    available: true,
  };
}
