import { NMPZ_FOV, NMPZ_PITCH } from '../../shared/nmpz.ts';
import type { PrivateOpening, ViewRendered } from '../../shared/opening-view.ts';
import { roundCamera } from './camera.ts';
import type { ActiveRoundState, ReduceOutput, RoomState } from './types.ts';

// The match, generation and round bind the report to one prepared panorama. Never copy a
// client panorama ID, frame URL, provider session, or the bot's observation into the record.
function opening(state: RoomState, active: ActiveRoundState) {
  const { target } = active;
  if (!target?.panoId) return;
  const { moveEnabled, nmpz, blinkSeconds } = roundCamera(state);
  const movement = nmpz ? 'nmpz' : moveEnabled ? 'moving' : 'stationary';
  const camera: PrivateOpening['camera'] =
    blinkSeconds === undefined
      ? { mode: movement }
      : { mode: 'blink', movement, seconds: blinkSeconds };
  const base = { panoId: target.panoId, roundDurationSec: state.settings.roundDurationSec, camera };
  if (nmpz && !target.nmpzFrame) return;
  // A replay's human camera can differ from the bot JPEG and from today's controls.
  if (target.opening) return { ...base, ...target.opening };
  if (target.nmpzFrame && nmpz) {
    return {
      ...base,
      heading: target.nmpzFrame.heading,
      pitch: NMPZ_PITCH,
      horizontalFov: NMPZ_FOV,
    };
  }
  // The fake canvas opens facing east. Interactive Maps JS resets to north at zoom zero.
  return state.fakeMode
    ? { ...base, heading: 90, pitch: 0, horizontalFov: 90 }
    : { ...base, heading: 0, pitch: 0, horizontalFov: 180 };
}

export function handleViewRendered(
  state: RoomState,
  event: ViewRendered & { playerId: string },
  now: number,
): ReduceOutput {
  const active = state.loadingOrActive;
  if (
    state.phase !== 'ROUND_ACTIVE' ||
    !active ||
    event.matchId !== state.matchId ||
    event.gen !== state.gen ||
    event.roundNumber !== state.roundNumber ||
    active.roundStartedAt === null ||
    now < active.roundStartedAt ||
    active.roundDeadlineAt === null ||
    now >= (active.endsAt ?? active.roundDeadlineAt) ||
    (active.blinkEndsAt !== undefined && now >= active.blinkEndsAt)
  )
    return { state, effects: [], ack: 'round_over' };
  const { playerId } = event;
  const player = state.players[playerId];
  const guess = active.humanGuesses[playerId];
  if (!player?.connected || player.isSpectator || player.leftRoom || !guess) {
    return { state, effects: [], ack: 'forbidden' };
  }
  const expected = opening(state, active);
  if (
    !expected ||
    player.mapsError ||
    expected.heading !== event.heading ||
    expected.pitch !== event.pitch ||
    expected.horizontalFov !== event.horizontalFov
  ) {
    return { state, effects: [], ack: 'invalid' };
  }
  if (!player.profileId || guess.exposure) return { state, effects: [], ack: 'ok' };
  const exposure = { profileId: player.profileId, exposedAtMs: now };
  const humanGuesses = { ...active.humanGuesses, [playerId]: { ...guess, exposure } };
  return {
    state: { ...state, loadingOrActive: { ...active, humanGuesses } },
    effects: [],
    ack: 'ok',
  };
}

// roundDeadlineAt tracks actual cuts, unlike endsAt which can also include normal bot wait.
function shortened(state: RoomState, active: ActiveRoundState) {
  return (
    active.roundStartedAt !== null &&
    active.roundDeadlineAt !== null &&
    active.roundDeadlineAt < active.roundStartedAt + state.settings.roundDurationSec * 1000
  );
}

/** Snapshot before this answer can trigger a push, even when two answers share a timestamp. */
export function manualConfirmation(state: RoomState, active: ActiveRoundState, now: number) {
  return { confirmed: true, confirmedAt: now, clockShortened: shortened(state, active) };
}

export function archiveOpening(state: RoomState, active: ActiveRoundState, now: number) {
  const view = opening(state, active);
  const { roundStartedAt, roundDeadlineAt } = active;
  if (!view || roundStartedAt === null || roundDeadlineAt === null) return {};
  const attempts: PrivateOpening['attempts'] = [];
  for (const id of state.playerOrder) {
    const guess = active.humanGuesses[id];
    const player = state.players[id];
    if (!guess?.exposure || player?.isSpectator || player?.profileId !== guess.exposure.profileId)
      continue;
    const participant = { id, ...guess.exposure };
    if (guess.confirmed) {
      if (guess.clockShortened === undefined) continue;
      const { confirmedAt, clockShortened } = guess;
      attempts.push({
        ...participant,
        outcome: 'confirmed',
        clockShortened,
        ...(confirmedAt !== null &&
          confirmedAt >= roundStartedAt && {
            elapsedMs: confirmedAt - roundStartedAt,
          }),
      });
    } else {
      attempts.push({
        ...participant,
        outcome: guess.pin ? 'unconfirmed' : 'no_pin',
        clockShortened: shortened(state, active),
        atTimeout: now >= roundDeadlineAt,
      });
    }
  }
  return attempts.length ? { privateOpening: { ...view, attempts } } : {};
}
