import { createHash } from 'node:crypto';

// Median seconds per file from six successful Actions runs including PR #128.
// To refresh, sum list-reporter case times by file per run, then take medians.
// Pack longest first into the lightest shard. Swap pairs to minimize the slowest
// finish, simulating discovery order with two workers per shard (next free wins).
// Break ties by path, then shard number. Only the resulting assignments run in CI.
const measured = new Map<string, number>([
  ['account-claim.spec.ts', 1], // 2.35 s
  ['account-game-night.spec.ts', 1], // 33.85 s
  ['account-profile.spec.ts', 2], // 2.25 s
  ['account-results-viewport.spec.ts', 3], // 36.3 s
  ['account-revocation.spec.ts', 3], // 5.7 s
  ['account-room-viewport.spec.ts', 2], // 16.05 s
  ['account-rooms.spec.ts', 2], // 19.529 s
  ['audio-recovery.spec.ts', 2], // 39.45 s
  ['audio.spec.ts', 1], // 122.561 s
  ['avatar-details.spec.ts', 3], // 0.9705 s
  ['blink.spec.ts', 1], // 16.65 s
  ['bot-journal.spec.ts', 1], // 13.1 s
  ['bot-preview.regression.spec.ts', 1], // 37.4 s
  ['bot-reasoning.regression.spec.ts', 1], // 12.3 s
  ['bot-timeline.regression-1.test.ts', 3], // 37.7 s
  ['camera-cycle.spec.ts', 1], // 24.3 s
  ['detective.spec.ts', 1], // 31.25 s
  ['directory-archive.spec.ts', 3], // 3.2 s
  ['edge-states.spec.ts', 1], // 11.5295 s
  ['final-celebration.regression-1.spec.ts', 1], // 13.65 s
  ['final-transitions.regression.spec.ts', 3], // 14.65 s
  ['frame-meter.spec.ts', 2], // 29.25 s
  ['game-flow.spec.ts', 2], // 24.85 s
  ['gesture-sheets.spec.ts', 1], // 5.7495 s
  ['invite-registration.spec.ts', 2], // 6.3 s
  ['lobby-avatars.spec.ts', 3], // 64.95 s
  ['lobby-character-inspection.spec.ts', 3], // 10.85 s
  ['lobby-characters.spec.ts', 3], // 27.35 s
  ['lobby-idle.spec.ts', 3], // 12.45 s
  ['lobby-landscape.spec.ts', 3], // 9.0 s
  ['lobby-maps.spec.ts', 2], // 21.4 s
  ['lobby-offstage.spec.ts', 1], // 9.2 s
  ['lobby-settings-invite.spec.ts', 2], // 35.517 s
  ['lobby-viewport.spec.ts', 1], // 7.2 s
  ['map-polish.spec.ts', 3], // 47.05 s
  ['nmpz.spec.ts', 1], // 20.95 s
  ['owner-entry.spec.ts', 2], // 5.0 s
  ['pages-assets.spec.ts', 2], // 5.9055 s
  ['pano-options.regression.spec.ts', 3], // 20.9 s
  ['pano-reset.regression.spec.ts', 3], // 17.2675 s
  ['profiles.spec.ts', 3], // 74.1835 s
  ['quota-reading.regression-1.test.ts', 1], // 1.45 s
  ['quota.spec.ts', 3], // 8.75 s
  ['ready-next.spec.ts', 1], // 56.95 s
  ['result-feedback.regression-1.test.ts', 3], // 12.8 s
  ['results-actions.regression-1.spec.ts', 2], // 13.25 s
  ['results-map.regression-1.spec.ts', 2], // 12.8 s
  ['results-narrow.regression.spec.ts', 2], // 12.15 s
  ['round-pacing.spec.ts', 2], // 109.9 s
  ['round-push.spec.ts', 2], // 58.25 s
  ['round-standings.regression.spec.ts', 3], // 23.25 s
  ['statistics-replay.regression-1.spec.ts', 3], // 28.702 s
  ['statistics.spec.ts', 1], // 39.05 s
  ['storage-recovery.spec.ts', 2], // 10.25 s
  ['transparency.spec.ts', 2], // 37.55 s
  ['turntable.spec.ts', 3], // 4.2 s
]);

// New files get a stable shard until the next measurement, independent of checkout path.
export function shardFor(relativePath: string): number {
  const known = measured.get(relativePath);
  if (known !== undefined) return known;
  const hash = createHash('sha256').update(relativePath).digest().readUInt32BE();
  return (hash % 3) + 1;
}
