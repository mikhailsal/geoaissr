import { NMPZ_FOV, NMPZ_PITCH } from '../../../shared/nmpz';
import type { ClientViewState } from '$shared/protocol';
import type { ViewRendered } from '$shared/opening-view';

// Requested geometry, not a sample of the live compass after preloading or turning.
// Street View JS zoom 0 requests the nominal 180° horizontal field.
export const INTERACTIVE_OPENING = { heading: 0, pitch: 0, horizontalFov: 180 };
export const FAKE_OPENING = { heading: 90, pitch: 0, horizontalFov: 90 };

type Fields = Omit<ViewRendered, 'type'>;
type Identity = Pick<ClientViewState, 'matchId' | 'gen' | 'roundNumber' | 'viewerId'>;
type Camera = Identity & Pick<ClientViewState, 'fakeMode' | 'loading' | 'active'>;
export interface Opening {
  viewerId: string;
  fields: Fields;
}

export function requestedOpening(view: Camera): Opening {
  const { matchId, gen, roundNumber, viewerId } = view;
  const scene = view.active ?? view.loading;
  const frame = scene?.nmpzFrame;
  const pov =
    scene?.opening ??
    (frame
      ? { heading: frame.heading, pitch: NMPZ_PITCH, horizontalFov: NMPZ_FOV }
      : view.fakeMode
        ? FAKE_OPENING
        : INTERACTIVE_OPENING);
  return { viewerId, fields: { matchId, gen, roundNumber, ...pov } };
}

type Snapshot = Identity &
  Pick<ClientViewState, 'viewerIsSpectator' | 'phase'> & {
    active?: Pick<NonNullable<ClientViewState['active']>, 'blinkEndsAt' | 'endsAt'>;
    players: Pick<ClientViewState['players'][number], 'id' | 'isSpectator'>[];
  };

function stillPlaying({ viewerId, fields }: Opening, view: Snapshot | null, now: number): boolean {
  return (
    view?.phase === 'ROUND_ACTIVE' &&
    !!view.active &&
    view.matchId === fields.matchId &&
    view.gen === fields.gen &&
    view.roundNumber === fields.roundNumber &&
    view.viewerId === viewerId &&
    !view.viewerIsSpectator &&
    view.players.some((p) => p.id === viewerId && !p.isSpectator) &&
    now < view.active.endsAt &&
    (view.active.blinkEndsAt === undefined || now < view.active.blinkEndsAt)
  );
}

// A socket can close after send but before acknowledgement. Only replay this one
// private receipt after hello and a matching, still-live state, never across seats.
export class OpeningOutbox {
  private pending?: Opening;
  private seq?: number;

  constructor(private readonly send: (fields: Fields) => { sent: boolean; seq: number }) {}

  record(opening: Opening, view: Snapshot | null, now: number): void {
    if (!stillPlaying(opening, view, now)) return;
    this.pending = opening;
    const { sent, seq } = this.send(opening.fields);
    this.seq = sent ? seq : undefined;
  }

  acknowledge(seq: number): void {
    if (seq === this.seq) this.clear();
  }

  reconnect(view: Snapshot, now: number): void {
    const opening = this.pending;
    this.clear();
    if (opening) this.record(opening, view, now);
  }

  clear(): void {
    this.pending = undefined;
    this.seq = undefined;
  }
}
