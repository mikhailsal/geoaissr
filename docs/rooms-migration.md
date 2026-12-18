# Moving an existing group to accounts and rooms

The original launcher stays in single-room mode unless the operator enables `--rooms`. A client refresh cannot convert an installation. Finish the current game before cutover. Use a stable HTTPS origin in production; opening a registration or reset link is not a substitute for signing in.

## Rehearse without changing the installation

1. With operator permission, take a consistent, private copy of the **configuration and data directories together**. The data includes the profile registry, matches, quota counters and logs. Treat the entire copy as private. Keep the backup untouched and make a separate working copy for the trial. Never point a rehearsal at the live paths.
2. From the candidate checkout, point `GEOAISSR_CONFIG_DIR` and `GEOAISSR_DATA_DIR` at the two working directories. Run `bun run start -- --rooms --fake --no-tunnel --no-open` on an unused local port. The fake mode needs no paid maps or bot services. Do not share the bootstrap link or a personal code. If the working copy is not safe to exercise, stop: a synthetic test is not a rehearsal of installation data.
3. Record a returning player's profile ID, completed-match count and historical totals privately before the trial. Claim the player's profile using its personal code, then sign out and sign back in with the new login and password. Compare the same ID and the same archived results, not just the display name or recent trophy badge. Repeating the check after a restart should give the same result; **open rooms do not survive restart**.
4. On the trial installation, grant hosting to an existing player and sign the owner out. Start two independent rooms and finish a match as that returning player. Verify that prior results and the new result are attached to the same profile, and that ending the other room did not interrupt play.

## Check the actual password manager

Use a disposable account, a stable **test** origin and the browser/password manager the group intends to use. Enable password saving in a normal browser profile (not private browsing). Complete account creation, accept the browser's save offer, sign out, and reopen the sign-in page on the same origin. Select the saved login and submit **without typing or pasting the password again**. Record only the browser/manager version and whether save and autofill worked; no screenshots of credentials, links or codes. Passing Playwright form tests alone does not confirm this check.

## At the approved cutover

Wait for all matches to finish, stop writes, and take a fresh, compatible backup of both directories before starting the candidate with rooms enabled. Keep the old executable/version with the backup. Use the private operator link for the initial owner, and invite new users individually. A room link grants neither an account nor hosting rights. Do not roll back by replacing a live registry or history with a stale backup; if new results or claims exist, stop and reconcile them first.
