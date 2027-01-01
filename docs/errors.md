# geoaissr error codes

Every command-line error is printed to `stderr` with a code from `server/errors.ts`, a cause, context without secrets and the exact command to fix it. Exit codes: `1` (invalid invocation), `2` (environment/configuration), `3` (external dependency), `70` (unexpected failure).

## GEO_INVALID_ARGS

Invalid arguments or incompatible flags (for example, `--public-url` together with `--no-tunnel`, or an invalid `--port`). `bun run start` and `bun run dev` also refuse the removed flags `--rounds`, `--map`, `--region`, `--duration` and `--no-move` with this code; the host sets those in the lobby. Fix the flags and run again. `bun run eval:bots` also uses this code for unknown, duplicate or malformed flags and unknown `--spot` ids, and exits with `2` (see [docs/evals/README.md](./evals/README.md)).

## GEO_ENV_KEY_MISSING

`GOOGLE_MAPS_BROWSER_KEY` or `GOOGLE_MAPS_SERVER_KEY` is missing from `.env` or the environment variables. Copy `.env.example` to `.env` and fill in the keys following the README section "How to get Google Maps Platform keys".

## GEO_PORT_BUSY

The chosen HTTP port (`5174` by default) is already in use. Free the port or pass `--port <number>`.

## GEO_CLOUDFLARED_MISSING

The `cloudflared` executable was not found in `PATH`. Install `cloudflared` or run the server locally with `bun run start --no-tunnel`.

## GEO_ALREADY_RUNNING

Another server instance is already active in `<GEOAISSR_DATA_DIR>/run/server.lock`. Stop it or specify a different data directory via `GEOAISSR_DATA_DIR`.

## GEO_SETTINGS_UNREADABLE

The `settings.json` file failed JSON parsing or schema validation. The old file was saved with a `.bad` extension, and the server started with default values.

## GEO_SETTINGS_NEWER

The `settings.json` file has a format version newer than the supported one. The file is not overwritten; update the application.

## GEO_QUOTA_UNREADABLE

The `quota.json` file is corrupted and was renamed to `.bad` (or the counter update could not be written). The host must confirm the counter reset in the lobby before starting a match with bots.

## GEO_QUOTA_NEWER

The `quota.json` file has a newer format version. To avoid accidentally zeroing the usage counter, `start` refuses to run until the application is updated.

## GEO_TUNNEL_NOT_READY

Readiness normally requires a public DNS answer and a direct HTTP 200 from `/healthz` with a JSON object containing `"ok": true`. A custom proxy can also return plain `OK`. Keep the response within 4096 bytes. The server withholds invitations until the check passes. IP addresses skip DNS. When both DNS services are unavailable, a Quick Tunnel or custom hostname can also pass by returning the game’s JSON health response through the public URL. A negative DNS reply or SERVFAIL prevents that fallback. For Quick Tunnels the first lookup waits 25 seconds after the URL appears to avoid caching a negative DNS answer during publication. After 180 seconds the local game opens with a warning. Checks continue every 10 seconds. After five minutes without a successful check, the server replaces the tunnel. Replacements and process exits share a limit of three restarts. The last live tunnel keeps checking until it succeeds or stops. Wait for the terminal to print a working invitation. See `tunnel_diagnostic` in the server logs for resolver and connector errors.

For `--public-url`, supply a guest-accessible site root without a path, credentials, query parameters or a fragment. The local game opens after 60 seconds. The server retries every ten seconds until it can print the invitation or the game stops.

## GEO_GOOGLE_KEY_DENIED

Google returned `REQUEST_DENIED` when checking the server key. Check that Street View Static API is enabled, that billing is connected, and the key restrictions in Cloud Console.

## GEO_GOOGLE_QUOTA

Google returned `OVER_QUERY_LIMIT`, 403 or 429. Check the daily quotas and billing in Cloud Console.

## GEO_GOOGLE_UNREACHABLE

Three lookups in a row never reached the Street View Metadata API (a timeout, a network error or HTTP 5xx) while the server was looking for a place to start a round. The search stops at once instead of spending its whole attempt budget on a dead connection. Check the internet connection and start the round again; such lookups cost no quota.

## GEO_HARNESS_NOT_LOGGED_IN

No allowed AI harness (`codex`, `claude`, `agy`) is installed or signed in. Sign in to the CLI you need and run `bun run doctor`.

## GEO_HARNESS_HIDDEN

The harness selected in the slot failed the S1 spike check or was not found on the machine. Choose an available harness in the lobby.

## GEO_QUOTA_CEILING

Current usage plus the worst case of the new match exceeds the configured monthly quota ceiling. Reduce the rounds, the number of bots or the move limit in the lobby.

## GEO_BOT_JOURNAL_FIELD_MISSING

Not a command-line error: it is the code at the end of the one-time correction that the bot-tool queue returns to a bot.

- **What:** a `look` or `move` arrived without `finding` (required after `observe`) or `current_guess`, or a `final_guess` arrived without `summary` or `finding`.
- **Why:** the step journal needs the reason before the action and the finding after it; the finding for the previous frame rides on the next call.
- **What the bot should do:** supply the missing fields. For `look` or `move`, use a [new `operation_id`](./bot-tools.md#paid-calls-over-mcp) for the correction. While the camera is available, replaying the original paid request unchanged returns the same rejection. The queue issues one correction per pending step with `isError: true` and lists every missing field; no frame is requested and no paid turn is charged (a partial `final_guess` is saved as a checkpoint). The next new call for the same step is accepted even if it changes the camera arguments. If `finding` is still missing, the step is marked as missing a finding. If `current_guess` is missing, the previous checkpoint stands and the step notes that no new point was recorded.
- **What the host sees:** nothing during play. The result card distinguishes a missing finding from a round that ended before the bot could report its finding.
- **Logging:** every correction is one `bot_journal_correction` line in `<GEOAISSR_DATA_DIR>/logs/` with `harness`, `tool`, `missing` and `code`, so the correction rate per harness can be counted. Prompt text, environment values and file paths are never logged.

## GEO_BOT_BRIDGE_UNREACHABLE

Not a command-line error: it is the code at the end of the tool result that the MCP bridge (`bot-tools/main.ts`) returns to a bot when its HTTP call to the game server fails (server stopped, connection reset, a reply that is not JSON).

- **What the bot sees:** “Cannot reach the game server. Retry the call once. If the error recurs, call final_guess.” with `isError: true`. For `look` and `move` the server may already have charged the turn before the reply was lost, so the line instead says “The turn may already have been spent; do not retry the call. Submit your best point via final_guess.” The eyes of a Detective have no `final_guess`: their line says to answer from the frames already received (after `look` or `move`) or to stop after one repeat. The raw exception text is not passed to the model.
- **Why:** the bridge runs inside the bot's CLI process and reaches the server over `127.0.0.1`; the server may have stopped the round or be restarting.
- **What the host should do:** nothing for a single occurrence. If every bot hits it every round, restart `bun run start` and check `bun run doctor`.

## GEO_DETECTIVE_QUESTION_FORM

Not a command-line error: it is the code at the start of a refusal that the tool `ask` returns to the brain of a Detective bot.

- **What:** a `topic` or `target` sent to the eyes contains `?` or starts with an English auxiliary or question word, such as “is”, “are”, “do”, “does”, “can” or “which”.
- **Why:** the eyes tend to confirm what they are asked about. Use a topic such as “road markings: colour of the centre line” rather than “is the centre line yellow”. The eyes describe what they see.
- **What the bot should do:** send the request again as a topic. The refused `ask` is not counted, no request reaches the eyes and no paid turn is charged.
- **What the host sees:** nothing; the refused request is not on the result card.

## GEO_DETECTIVE_PLACE_WORD

Not a command-line error: it is the code at the start of a refusal that the tool `ask` returns to the brain of a Detective bot.

- **What:** a request to the eyes names a country, territory or major city, or uses an English demonym. Script names such as “Latin script”, “Cyrillic script” and “Arabic script” are allowed. A script noun exempts only the adjacent demonym, not a country name or another hint.
- **Why:** the eyes must not learn the brain's guess, or they start to see what fits it.
- **What the bot should do:** rephrase the request without the place name or demonym. The refused `ask` is not counted.
- **What the host sees:** nothing. The guard uses a vocabulary of names from the region and point maps, major cities and common English demonyms, so unusual names can pass. In the other direction, place words written by the eyes reach the brain as `[…]`. Text copied from the scene inside «…» stays intact.

## GEO_DETECTIVE_CONTROL_MISSING

Not a command-line error: it is the code at the start of the one-time reminder that the tool `final_guess` returns to the brain of a Detective bot.

- **What:** the final answer came before any `ask` with `control: true`, while the eyes are alive and more than 30 s of the round are left.
- **Why:** a second look at the deciding clue helps catch answers biased by the wording of a request.
- **What the bot should do:** send an `ask` with `control: true`, or repeat `final_guess`: the second one is accepted as it is. The point of the refused call is kept as a checkpoint, so the bot loses nothing if the round ends.
- **What the host sees:** the result card identifies the control check. If the bot skipped it, no such step appears.

## GEO_CRASH

Unexpected exception on the server. The full stack trace (without keys and tokens) is written to `<GEOAISSR_DATA_DIR>/logs/crash-<timestamp>.log`. Restart `bun run start`.

## GEO_EVAL_HARNESS_FAILED

`bun run eval:bots` could not start the bot CLI (missing executable, process failed to start, setup failure) in at least one round. Such rounds are recorded as infra errors in `rounds.jsonl` and are not counted as measured timeouts; the command exits `1`. Run `bun run doctor`, fix the harness, and run the evaluation again.

## GEO_STORAGE_INCOMPATIBLE

This build cannot read or preserve the active data, the migration history differs, or a proposed save failed its return check. Stop writers. Use the exact active build and inspect `bun run storage -- plan --target <checkout>`. Preserve all files when investigating skipped rows.

## GEO_STORAGE_RECOVERY_REQUIRED

The installation is incomplete, corrupt or still in the old layout. Check both paths and the active generation. Run `bun run storage -- init` only for first adoption of intact legacy data. Otherwise verify a backup and follow [recovery instructions](rooms-migration.md).

## GEO_BACKUP_INVALID

The selected snapshot is incomplete, corrupt or unsafe to use. Keep it for investigation and select a verified snapshot with `bun run storage -- list`.

## GEO_BACKUP_FAILED

Snapshot capture or durable publication failed. Stop the server, check available space and directory permissions and run `bun run storage -- backup` offline before proceeding.
