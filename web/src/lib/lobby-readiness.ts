import type { PlayerView } from '$shared/protocol';
import { RU } from '../i18n/ru';

export function lobbyStartQuestion(players: readonly PlayerView[]): (names: string[]) => string {
  return (names) =>
    names.every((name) => players.some((p) => p.name === name && p.viewingFinal))
      ? RU.lobby.notReadyBody(names)
      : RU.results.notReadyBody(names);
}
