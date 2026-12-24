import { NMPZ_FOV, NMPZ_PITCH } from '../../shared/nmpz.ts';
import type { PrivateOpening, PrivateUnexposed, ViewRendered } from '../../shared/opening-view.ts';
import type { LatLng } from '../../shared/score.ts';
import { roundCamera } from './camera.ts';
import type {
  ActiveRoundState,
  EngineEvent,
  HumanGuessState,
  PlayerState,
  ReduceOutput,
  RoomState,
} from './types.ts';

function cameraContext(state: RoomState) {
  const { moveEnabled, nmpz, blinkSeconds } = roundCamera(state);
  const movement = nmpz ? 'nmpz' : moveEnabled ? 'moving' : 'stationary';
  const camera: PrivateOpening['camera'] =
    blinkSeconds === undefined
      ? { mode: movement }
      : { mode: 'blink', movement, seconds: blinkSeconds };
  return { camera, roundDurationSec: state.settings.roundDurationSec };
}

// The match, generation and round bind the report to one prepared panorama. Never copy a
// client panorama ID, frame URL, provider session, or the bot's observation into the record.
function opening(state: RoomState, active: ActiveRoundState) {
  const { target } = active;
  if (!target?.panoId) return;
  const base = { panoId: target.panoId, ...cameraContext(state) };
  const { nmpz } = roundCamera(state);
  if (nmpz && !target.nmpzFrame) return;
  // A replay's human camera can differ from the bot JPEG and from today's controls.
  if (target.opening) return { ...base, ...target.opening };
  if (nmpz && target.nmpzFrame) {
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

/** The lobby shows the last Maps diagnostic, but a map success cannot repair Street View. */
export function withClientError(
  player: PlayerState,
  event: Extract<EngineEvent, { type: 'client_error' }>,
): PlayerState {
  const { source, code, message } = event;
  const panorama =
    source === 'pano' ||
    (source === 'maps_js' && (code === 'street_view_load' || code === 'missing_key'));
  return {
    ...player,
    mapsError: code === 'OK' ? undefined : `${code}: ${message}`,
    panoramaFailed: panorama ? code !== 'OK' : (player.panoramaFailed ?? false),
  };
}

export function clearCameraErrors(player: PlayerState): PlayerState {
  return player.mapsError || player.panoramaFailed !== undefined
    ? { ...player, mapsError: undefined, panoramaFailed: undefined }
    : player;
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
  // Only a matching still can survive a panorama failure. Locked replays need the SDK.
  const hasStill =
    roundCamera(state).nmpz &&
    expected?.horizontalFov === NMPZ_FOV &&
    expected.pitch === NMPZ_PITCH;
  if (
    !expected ||
    ((player.panoramaFailed ?? player.mapsError) && !hasStill) ||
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

/** A retry of the same pin during grace does not change what was there at timeout. */
export function pinChangedAt(guess: HumanGuessState, next: LatLng, now: number) {
  const { pin } = guess;
  return pin?.lat === next.lat && (pin.lng - next.lng) % 360 === 0 ? guess.pinSince : now;
}

/** Snapshot before this answer can trigger a push, even when two answers share a timestamp. */
export function manualConfirmation(state: RoomState, active: ActiveRoundState, now: number) {
  return { confirmed: true, confirmedAt: now, clockShortened: shortened(state, active) };
}

function answerOutcome(
  state: RoomState,
  active: ActiveRoundState,
  guess: HumanGuessState,
  now: number,
) {
  const { roundStartedAt, roundDeadlineAt } = active;
  if (roundStartedAt === null || roundDeadlineAt === null) return;
  if (guess.confirmed) {
    const { confirmedAt, clockShortened } = guess;
    if (clockShortened === undefined) return;
    return {
      outcome: 'confirmed' as const,
      clockShortened,
      ...(confirmedAt !== null &&
        confirmedAt >= roundStartedAt && {
          elapsedMs: confirmedAt - roundStartedAt,
        }),
    };
  }
  return {
    outcome: guess.pin ? 'unconfirmed' : 'no_pin',
    clockShortened: shortened(state, active),
    // Grace and socket collection can change the scored pin after the clock stops.
    atTimeout:
      now >= roundDeadlineAt &&
      (active.endsAt ?? roundDeadlineAt) >= roundDeadlineAt &&
      (!guess.pin ||
        (guess.pinSince !== undefined &&
          guess.pinSince >= roundStartedAt &&
          guess.pinSince < roundDeadlineAt)),
  } as const;
}

export function archiveOpening(
  state: RoomState,
  active: ActiveRoundState,
  now: number,
  scoredHumans: readonly { id: string }[],
) {
  const view = opening(state, active);
  const attempts: PrivateOpening['attempts'] = [];
  const unexposed: PrivateUnexposed['attempts'] = [];
  for (const { id } of scoredHumans) {
    const guess = active.humanGuesses[id];
    if (!guess) continue;
    const answer = answerOutcome(state, active, guess, now);
    if (!answer) continue;
    const profileId = state.players[id]?.profileId;
    if (view && guess.exposure && profileId === guess.exposure.profileId) {
      attempts.push({ id, ...guess.exposure, ...answer });
    } else {
      unexposed.push({ id, ...(profileId && { profileId }), ...answer });
    }
  }
  return {
    ...(view && attempts.length && { privateOpening: { ...view, attempts } }),
    ...(unexposed.length && { privateUnexposed: { ...cameraContext(state), attempts: unexposed } }),
  };
}
