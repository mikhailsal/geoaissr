# Design: Invite-only accounts and independent game rooms

Status: product design; not deployed. Baseline: `e436cea` (0.5.23).

## The evening this should make possible

A returning player sets a password without starting over. The installation owner enables hosting for that profile, then signs out. The player opens a room and hosts a game while a second group plays a different map. A newcomer needs one invitation to register, not a new invitation for every game. On a later evening the browser fills the login form and the player chooses from the open rooms.

## Account and access decisions

- **Invite-only registration.** The installation owner and host-enabled profiles may issue one-use, expiring, revocable registration invitations. Redemption creates an ordinary player, never a host. Signing in, listing rooms and joining an open room do not consume an invite. A room address is safe to share: it neither registers a visitor nor grants privileges. Open self-registration was rejected because the room directory is intended for the invited group.
- **One identity across games.** Separate a unique, case-insensitive login from the existing, non-unique display name. Migrate by proving possession of the personal profile code, never by matching a nickname. The claim attaches credentials to the same profile ID and preserves its avatar, preferences, history and wins. Claim, login reservation and code consumption succeed or fail together; if a chosen login is taken, the code remains usable. Accounts without a legacy profile need only an invitation. Migrated accounts no longer accept the old code on any HTTP or WebSocket path.
- **Let the browser manage passwords.** Use native labeled forms, a stable site origin, `username` and `current-password` on sign-in and `new-password` when choosing a password. Support paste, autofill and Enter to submit. The app never stores the password in browser storage. The server stores salted Argon2id hashes, not passwords. A revocable opaque session cookie (`HttpOnly`, `Secure` on HTTPS, `SameSite=Lax`) keeps a returning browser signed in for a bounded time. Check origin on mutations and socket upgrades; rate-limit credential and invitation attempts. Logout ends this session including its live sockets. A password change or owner-assisted single-use reset invalidates all sessions. No email service required.
- **Permission is not identity or ownership.** Only the installation owner can grant/revoke `canHost` on an identified profile. The server authorizes room controls using both this permission and ownership of that room, not a role sent by the browser. A host in somebody else's room is a player. No shareable host login or owner credential. Bootstrap exactly one installation owner via local operator action; legacy host profiles retain host capability on claim but do not become administrators automatically. Expose only public profile fields to clients, never credential records.

## Rooms and what players see

1. Players can change **Interface language** before signing in. The signed-out homepage offers **Sign in** and **I have a profile code**. An invitation opens the account creation form; an invalid or consumed invite offers sign-in or a new invite, not public signup. A room link returns to that room after sign-in when it is still open.
2. The signed-in homepage lists every open room, including full rooms and matches in progress. Show name, host, occupancy, capacity and phase; no answers, secret targets or bot journals in the directory. Empty state: **No open rooms yet**. Host-enabled profiles also see **Create room** and **Invite player**. Reuse the existing visual system and in-match screens rather than redesigning the game. Directory browsing does not reserve a seat.
3. A host creates a named room and controls its settings, bots and match. A player may have one active seat across rooms. Changing rooms requires an explicit leave, not a silent move by another tab. Full rooms stay listed but do not accept a new seat; reconnecting players reclaim their reserved seats. Use existing mid-match admission/spectator rules. Refreshing the page must not duplicate a player, restart a timer or change ownership.
4. Closing a room removes it from the directory and sends its players back there; completed results remain in their profiles. Closing a browser is **not** closing a room. On a lost host connection, normal timers continue; actions requiring a host wait for that host to reconnect. Allow the installation owner to close an abandoned room. Revoking hosting immediately blocks privileged actions and new invites, invalidates outstanding invites from that issuer, and closes their open room with a visible explanation. Warn the owner before confirming revocation of an active host. Initial bound: one open room per host; to join a different room, close the one you lead first.

## Where the implementation changes

`server/cli/start.ts` currently wires one shell, WS coordinator and bot runner to one HTTP server. `server/net/ws-auth.ts` authenticates into that game and derives the seat role from the stored profile. A room list layered over those singletons would still share rounds and authority.

| Installation-wide                                                                                     | Per room                                                                                        |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Accounts, sessions, invite redemption, capability grants, directory, active-seat index                | Owner profile ID, roster, settings, engine shell, timers, socket broadcasts and reconnect state |
| Provider quota accounting, aggregate bot/process limits, persistent player identity and match archive | Bot runner, working files, replay buffers, room-specific resource reservations and cleanup      |

Use server-generated room IDs distinct from match IDs; names are labels, not routing keys. Bind each playing connection to a server-validated room and seat. Scope media, replay, statistics and bot tools as well as WebSockets; a room URL/ID is not authorization. Apply the same profile-based archive visibility regardless of the current room, and keep old matches readable without inventing ownership. Serialize shared archive writes and quota reservations across rooms. A room hitting the remaining shared limit gets an actionable refusal; it cannot spend another room's reservation. A room close cancels only its own work and releases only its reservations. For v1, a server restart takes players back to the directory, not to an apparently live stale game; completed history, accounts and host grants survive. Durable live-match restoration and private/unlisted rooms are not required for the first release.

## Build order and acceptance

1. **Accounts and migration:** introduce versioned storage with atomic claim/redemption, browser forms, logout and password reset. Replace legacy public entry points at cutover, including invite URLs printed by the launcher and profile-code controls. Test claim retry, concurrent claims/invite use, duplicate nicknames, old-client reconnect and backup restoration on fixtures. Do not edit live profiles for development.
2. **Hosting and rooms:** introduce the directory and room-scoped runtime; connect capability management, room creation, joining, reconnecting and closing. Exercise two rooms with different settings and simultaneous bot turns; end one during the other's round. Verify the other room's timers, answers, callbacks, bot children, archive and quota remain correct. Check that a host cannot administer another room and a guest cannot grant hosting.
3. **Release gate:** use one exact candidate commit for GitHub Actions `check`, `unit` and all three browser shards. Exercise independent browser contexts for owner, returning host, invited newcomer and second host. Include sign-in after logout, refresh in a live match, a full room, stale room links and denied directory access without login. Separately verify real password-manager save/autofill on the intended browser without making CI depend on a password-manager prompt.
4. **First game night:** the owner signs out after granting hosting to an existing profile. Two groups complete independent matches; the returning host's old wins and new result are attached to the same profile ID. Rehearse the upgrade on a copy of config/data, compare profile IDs and historical totals, and take a compatible backup at cutover between matches. A production migration or rollback needs separate authorization; do not restore a stale backup over games played after cutover.

<!-- gstack:office-hours:concerns:start -->

## Reviewer Concerns

Disposition: UNREVIEWED

Stop: UNREVIEWED

Unavailable reason: "Independent reviewer could not read the design or save a verdict with its available tools; no verdict was produced."

Findings below are retained from the last completed review; the current document remains unreviewed.

No unresolved findings.
<!-- gstack:office-hours:concerns:end -->
