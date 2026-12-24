import { lobbyAppearance } from '../../../shared/avatar';
import type { GhostSeat } from '../../../shared/ghost';
import { MAP_LABELS_RU, type MapId } from '../../../shared/maps';
import type { LobbySettingsPatch } from '../../../shared/protocol';

export const ghostTitle = 'Призрачное дежавю';
export const unranked = 'Без рейтинга. Победы не идут в таблицу и счётчик за 6 часов.';
export type GhostAction = (choice: { token: string } | { ghostId: string }) => void;

export function mapTitle({ map, ghostMode }: { map: MapId; ghostMode?: boolean }): string {
  return ghostMode ? ghostTitle : MAP_LABELS_RU[map];
}

export function mapPatch(map: MapId | 'ghost'): LobbySettingsPatch {
  if (map === 'ghost' || map === 'dejavu') return { map: 'dejavu', ghostMode: map === 'ghost' };
  return { map };
}

export function ghostName(player: { name: string; isGhost?: boolean }): string {
  return player.isGhost ? `Призрак · ${player.name}` : player.name;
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
