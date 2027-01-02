# Storage, accounts and rooms: operator guide

**Before closing any old account room or stopping the old server**, ask each
host to record room-only AI settings privately. Through 0.7.47, room closure,
shutdown or restart deletes temporary `run/rooms/<id>/settings.json` files.
A room ID does not establish ownership. Do not import orphan files or rely on
snapshots to recover them. Hosts must reapply those changes after upgrading.

The original launcher remains single-room unless started with `--rooms`. Finish
running matches before any cutover; open rooms do not survive restart. Account
claims retire personal codes. A snapshot is disaster recovery, **not proof of a
lossless rollback**. Never put credentials, codes, private links or snapshot
contents in public logs.

## Scope and prerequisites

Issue #108 is delivered in stages. Live experimental play requires all of its
admission, write-contract, proof and return safeguards, not just backups or a
successful rehearsal. If a command or guard below is unavailable in your build,
stop: do not substitute a manual copy or an older executable as a live bypass.
Use the exact operator-trusted, guarded stable checkout and keep it and the
candidate checkout available. A branch name or `--fake` is not a trust decision.
Pre-guard executables cannot enforce active-generation protection and must never
run on upgraded live roots.

`matches.jsonl` still uses version 2 on disk, including `countryNameRu`.
The application normalizes records to version 3 with `countryName` on read so
old and new rounds group together in statistics. This does not rewrite the
archive or translate earlier AI journals. Do not convert the live files by hand.

New matches include the optional `countryBonus` object in the version 2 match
record. It stores the enabled flag, multiplier and score cap before round
growth. Old records keep their original bytes and use an estimated team scale.
Before trying a build that writes these rules, the pinned stable reader must
already preserve them. The proof scenario writes both kinds of records and
checks them again after a stable restart. A stable reader that discards the
field cannot serve as a return target.

The same rule applies to match goals. Proof saves both growth preferences
(including `otherGoalGrowth`), a completed damage duel and an interrupted
21-round score match. A guarded reader that drops settings or outcomes, or
rejects the longer camera schedule, fails proof **before** live experimental
play. Do not downgrade to a pre-goals build: it can count an interrupted game
as complete or skip a long match. For a new stable release, use the offline
`--promote-stable` procedure below on a fresh generation. It checks existing
data, not whether the old build can read future writes.

From 0.7.48, validated snapshots and restores include each host’s
[AI list](../README.md#ai-opponents) in the data root’s `bot-libraries/`.
From 0.7.47, verify a snapshot and use the offline `--promote-stable`
procedure below. Do not run a live candidate pinned to 0.7.47: its adapter
cannot preserve library writes. Once lists exist, return only to a build
that preserves them. On a clone, compare each host’s ordered slots, IDs,
settings and saved on/off choices, including deliberately empty lists.

Set both `GEOAISSR_CONFIG_DIR` and `GEOAISSR_DATA_DIR` to the current pair.
Choose a private backup directory outside both roots and **pass the same explicit
`--backup-root` to every storage command and server start**, including after
changing generations. The default is a sibling of the data directory and would
otherwise change when the data path changes. Keep the control directory adjacent
to the original data directory private and intact; it identifies the one active
live generation. Do not manually edit its pointer or the paired metadata.

All storage commands run offline under the installation and root locks; stop the
server and other writers first. The examples use shell variables `STABLE`,
`CANDIDATE`, `BACKUPS` and distinct, absent destination paths; set them to
absolute paths appropriate to your installation. Output roots must not overlap
source or backup paths, including through symlinks. The storage command supports
`--json` for machine-readable status without records or secrets.

## Upgrading and rolling back player access

Before deploying either launcher, review the [required diagnostics and
player disclosure](../README.md#browser-diagnostics) against applicable privacy
rules. Finish matches, stop the old server to close game connections and update
server and client together. Refresh old tabs. Existing profiles without a saved
acknowledgement must accept after verification, even on a restored session.
The old browser switch neither grants nor overrides acknowledgement.

From 0.7.39, review the [private opening-view data](../README.md#private-opening-views)
with players before rollout. Treat match archives, recovery files and their
backups as private: opening views and answer times are linked to profile IDs.
Old clients do not report views. Leave missing evidence absent, including in
older matches. Do not infer it from seats, pins or coordinates.

From 0.7.43, the server recovers panorama IDs of pre-0.7.39 rounds from its own
dated logs for «Déjà Vu». It writes them to the optional `openings` object in
`legacy-answers.json` and never adds them to match records or `privateOpening`.
The stored records stay as they were, but «Déjà Vu» does count a saved pin in
such a round as having been there, and can show that pin at the reveal.
Upgrade while the logs of those matches still exist: builds before 0.7.44 delete
logs older than 14 days at startup, later builds keep them. Builds before 0.7.43
reject a file with `openings`, so return only to a build that preserves it. If a
write is rejected, the server keeps the logs and tries again at the next start.

On a disposable clone, save a round with a human who saw the view but placed
no pin. Before cutover or rollback, verify that the target build preserves the
round’s optional `privateOpening` field, including that attempt and its timing,
through recovery and subsequent writes. Stop if the field is dropped, even if
scores and public replays still match.

From 0.7.40, tell players that «Déjà Vu» reveals the last attempt at a shared
view in the new match’s results. From 0.7.43, when only moving and no-move modes
are selected, that is the last attempt at a shared panorama, from any opening
view. On the clone, also replay a «Déjà Vu» match that
ran out of panoramas after a scored round. The target must accept `dejavu` in settings
and preserve the optional version 2 fields: `countryId` and `fakeSceneIndex`
on rounds, `previous` on answers and `stopReason` on the match. Confirm that
the comparison is unchanged and no winner appears. Even ordinary rounds can
write new fields. Avoiding the map does not make a downgrade safe. If
preflight rejects a write or return, use a compatible guarded build. Never
strip fields to pass the guard.

From 0.7.41, review [who can replay past guesses](../README.md#private-opening-views)
with players. On the clone, restore a «Ghost Déjà Vu» match with a live
winner, a ghost hit and a ghost miss. The target must preserve three optional
version 2 fields through recovery and subsequent writes: `ghostMode: true`
on the match, `isGhost: true` on a participant without `profileId`, and `ghost`
on its answers. Older records need no backfill. Confirm that the hit retains
its recorded context, the miss has no pin and the live win appears in neither
the victory table nor the six-hour count. To roll back the feature, disable
new ghost selections and starts but keep compatible readers and win exclusions.

In `--rooms`, expect one fresh sign-in when upgrading from memory-only sessions.
After that, each browser session survives normal restarts on the same installation
and origin until revoked or idle for 90 days. Live generations share a private
`account-sessions.json` in the `controlRoot` named by the active data directory’s
`storage-state.json`. This is normally beside `active.json` in the original
`GEOAISSR_DATA_DIR` path with `.control` appended. The file holds token digests
and session metadata, not reusable cookies. It is outside config and data
snapshots. Never back it up or restore an older copy. Rehearsal uses its own
data directory.

**Before running a version that cannot honor persistent revocations, or before
manual data recovery**, invalidate all sessions. Stop the server and all other
writers, locate the active installation’s `controlRoot` as above and delete only
`account-sessions.json` there. Leave the pointer and other metadata intact.
If the session file is corrupt, use the same procedure. A missing file requires
fresh sign-ins. Never put it back on a later upgrade, as that could revive
revoked sessions.

Follow the guarded return procedure below. Roll back the entry policy and UI
together, leaving browser preferences intact. Verify that the return build can
read and preserve profile acknowledgements, private statistics filters and
excluded match IDs. Stop if it would discard them. No match records need to be
rewritten. When comparing historical totals, account for the new completed-only
default and private exclusions in [personal statistics](../README.md#profiles-and-recent-wins).

## Adopt and back up the stable installation

1. Stop the old server. From the trusted guarded stable checkout, run
   `bun run storage -- init --backup-root "$BACKUPS"` against both original
   roots. This validates legacy data without converting profiles, takes a
   pre-adoption snapshot and pins that exact build. Nonempty legacy roots need
   explicit adoption; a partial or mismatched metadata pair needs recovery.
   Only genuinely empty roots with no prior snapshot catalog can initialize on
   first start. A deliberate reset uses fresh empty roots, never a force flag.
2. Run `bun run storage -- backup --backup-root "$BACKUPS"`, then
   `bun run storage -- list --backup-root "$BACKUPS"` and
   `bun run storage -- verify <id> --backup-root "$BACKUPS"`. Keep a verified,
   private copy on separate storage. Snapshots include both roots, metadata,
   persistent state and dated replay logs; checksums detect corruption, not disk
   failure or unauthorized changes. Snapshot files contain sensitive data.
3. `bun run storage -- remove <id> --confirm <id> --backup-root "$BACKUPS"`
   deletes explicitly; the last verified recovery point and snapshots referenced
   by an active receipt are protected. Scheduled snapshots run at 00:00 UTC,
   catch up on startup, and retain daily points for 14 days and weekly points
   for eight weeks; manual and transition snapshots do not expire automatically.
   From 0.7.44 the server keeps all its logs, so each new snapshot grows with
   them. Delete old dated logs while the server is stopped if space runs short.
   Earlier snapshots keep their copies until you remove them. Crash reports are
   not part of snapshots; copy them yourself when you move to a new data root.
   If online capture times out, stop the server and take an offline snapshot.
   A failed mandatory snapshot blocks migration or restoration.

## Rehearse on a disposable pair

From the stable checkout, clone a verified snapshot to an absent destination:

```sh
bun run storage -- clone <id> --out "$TRIAL" --backup-root "$BACKUPS"
GEOAISSR_CONFIG_DIR="$TRIAL/config"
GEOAISSR_DATA_DIR="$TRIAL/data"
export GEOAISSR_CONFIG_DIR GEOAISSR_DATA_DIR
cd "$CANDIDATE"
bun run start -- --rooms --fake --no-tunnel --no-open --backup-root "$BACKUPS"
```

The clone has its own identity and is rehearsal-only: it binds to loopback,
rejects public URL and tunnel options, and disables scheduled snapshots and
catch-up. Never point it at live paths. `start --fake` alone does not isolate
paths. `dev --fake` without path overrides uses `.geoaissr-dev` in rehearsal
mode; explicit overrides must themselves be safe. Use a disposable account and
keep the bootstrap link private.

To adopt an existing, unguarded local development fixture, stop dev and run
the following from the project directory. This creates rehearsal metadata and a
private pre-adoption snapshot. Existing live metadata cannot be reset this way.

```sh
GEOAISSR_CONFIG_DIR="$PWD/.geoaissr-dev/config" GEOAISSR_DATA_DIR="$PWD/.geoaissr-dev/data" bun run storage -- init --rehearsal
```

Record a returning player's ID and historical totals privately, claim the
profile, sign out and sign in with the new password, then restart and compare.
Grant hosting to a player, exercise two rooms and finish a match; check that
old and new results remain attached to the same ID. Separately test the actual
password manager on a stable test origin in a normal browser profile: save a
disposable login, sign out, and autofill it without retyping. Record only the
browser/manager version and outcome. A rehearsal or form test does not prove
live admission or real password-manager behavior.

## Prove, stage and activate a candidate

Stop all writers and restore the environment to the **current active** roots.
Inspect the candidate from the active build. Run proof from the candidate, then stage and activate from the active build.

```sh
cd "$STABLE"
bun run storage -- plan --target "$CANDIDATE" --dry-run --backup-root "$BACKUPS"
cd "$CANDIDATE"
bun run storage -- prove --target "$STABLE" --backup-root "$BACKUPS"
cd "$STABLE"
bun run storage -- migrate --target "$CANDIDATE" --out "$NEXT" --backup-root "$BACKUPS"
bun run storage -- activate --out "$NEXT" --backup-root "$BACKUPS"
```

Proof must cover the exact builds, migration chain, writer contracts, source
snapshot and reserved output generation. It exercises both directions and a
stable restart on disposable data, including post-migration writes. Changed
source data invalidates proof before activation. An unverified, irreversible or
lossy return path blocks live admission even if a backup exists; use rehearsal
only. Each enabled writer must preserve the target representation or reject the
write before publication. For changed writer contracts, start the candidate
with `--stable-build "$STABLE"` so the pinned target adapter remains available.
Pass the same option to `bun run test:harness -- --stable-build "$STABLE"`
when recording a harness verification with the server stopped. If the adapter
exits or times out, the current save fails. The next save starts a fresh
adapter and checks the pinned build and writer contracts again.

Activation is a separate atomic pointer switch, not a consequence of staging or
changing environment variables. Only after it succeeds set **both** roots to
`$NEXT/config` and `$NEXT/data`, then start the chosen guarded build with the
same `--backup-root`. Never start a writer on retired roots, even if locks are
free. To return after live writes, stop, snapshot the **current** generation,
use the pinned stable target and a fresh output, verify the return transition,
activate it, and start stable on both new roots. Never restore an old pointer.
A new stable release requires an explicit offline
`migrate --target <build-dir> --out <root> --promote-stable` from the pinned
stable generation after snapshot, dry run and round-trip comparison; it is not
a fallback for failed candidate admission.

## Recovery and failure handling

If migration or recovery fails, stop all writers and preserve newer data
separately. Use the guarded release matching the snapshot for restore.
Invalidate sessions before manual recovery as described above. Never delete
an unreadable library to trigger initialization or truncate it to fit an older
release.

`bun run storage -- restore <id> --out "$RECOVERY" --backup-root "$BACKUPS"`
stages a verified snapshot without overwriting active files. A stale restore is
published only as rehearsal with a `lossy` blocker, never activated live. Any
difference in player, authorization, match, configuration or usage state, or
an unreadable source, prevents automatic live cutover; log-only differences are
warnings. Preserve original bytes and independently retained records, reconcile
on staging, and reverify. Do not claim lossless recovery when the source cannot
be checked. Accepting unknown loss is a separate disaster-recovery decision, not
an admission bypass.

Compare profile IDs, claimed accounts, password verifier state, owner and host
rights, invitations and resets privately; compare complete match records as a
multiset and check historical totals and usage counters. Check that current
passwords work and revoked grants and retired codes stay revoked. Never publish
these comparisons or manually replay changes as proof.

On contention (`GEO_ALREADY_RUNNING`), stop the other writer. On missing or
corrupt registry, metadata or backup, preserve the originals and recover; on
newer or divergent formats, use a compatible guarded build rather than rewriting
them. `unproven`, `lossy`, `irreversible`, `retired_generation`, `mixed_pair`,
`path_overlap` and `write_rejected` blockers require investigation, not a force
flag. A write rejection must not be acknowledged as saved. Snapshot I/O failures
and invalid backups require a fresh verified recovery point. JSON results include
`ok`, `code` and, when applicable, snapshot ID, roots, steps, blockers and counts;
exit codes are 0 success, 1 usage, 2 known storage failure and 70 unexpected
failure. See [error codes](errors.md).
