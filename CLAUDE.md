# CLAUDE.md — Working rules for the geoaissr repository

## Language

- All documentation (`*.md`, including this file, `PLAN.md`, `docs/`), commit messages, pull request titles and descriptions, and code comments are written in **English**.
- Write browser copy in English and supply Russian translations in `web/src/i18n/`. English is the default. **Interface language** is available before sign-in and in settings outside active play. Save `en` or `ru` in browser storage (`geoaissr.uiLanguage`) and normally reload; this is not a profile or match setting. While a one-time sign-up, invite or password-reset link is pending, switch the form language in memory and defer the reload until sign-in or enrollment succeeds. Never restore the URL fragment.
- Write server and CLI messages, bot prompts, tools and frame labels in English. Localize player-facing messages in the browser. Keep names, text quoted from frames and archived journal entries verbatim.
- **AI reply language** (`replyLanguage`) is a separate host-only match setting. It defaults to English and applies on the next bot launch. Detective requests to the eyes and the eyes’ own reports stay in English. Fake bots always reply in English.

## Repository layout

A single root `package.json` (no workspaces):

- `shared/` — protocol, zod schemas, regions, maps (`maps.ts`, `map-availability.ts`), colors, scoring, bot tool schemas. Imports nothing from other folders.
- `server/` — game server on Bun (`engine/`, `net/`, `proc/`, `storage/`, `bots/`, `images/`, `tunnel/`, `cli/`, `dev/`, `http/`, `maps/`, `location/`). Does not import `web/` or `bot-tools/`.
  - `server/maps/` — the places of each map: datasets (`*.data.json`, generated, not edited by hand) and the code that turns them into round sources. Which countries and places have Street View: `coverage.data.json` (`scan:coverage`) and `place-coverage.data.json` (`scan:places`). `server/location/` — the round search over the Street View metadata service (`service.ts`, the per-map rolls in `rolls.ts`) and the `--fake` location service.
  - `server/bots/prompts/` — the bots' start prompts as plain text files (`intuit.txt`, `detective-brain.txt`, `detective-eyes.txt`), read at every bot launch. Change prompt wording there, not in code; the tag syntax is in that folder's `README.md`. `bun run test` renders every file for every setting.
  - `server/bots/detective/` — the Detective play style: two processes per bot (brain and eyes) and the session between them. Rules and tools: [docs/bot-tools.md](./docs/bot-tools.md).
- `web/` — frontend on Svelte 5 + Vite. Imports only from `shared/` and packages.
  - `web/src/lib/orbit/rig/` — the character rig: the procedural models of the figure and its wardrobe (one folder per family: `wardrobe/`, `hair/`, `face/`, `facial-hair/`, `lower/`, `accessory/`, `classic/`, `body/`), the helpers they are built from (`kit.ts`, `shapes.ts`, `combine.ts`) and the software rasterizer. The rest of the game uses it through `web/src/lib/orbit/rig.ts`. `rig-golden.test.ts` pins the geometry of every wardrobe option; a change that is meant to alter a model rewrites the fixture with `RIG_GOLDEN=write bun test web/src/lib/orbit/rig-golden.test.ts`.
- `bot-tools/` — MCP stdio bridge to `127.0.0.1:BOT_PORT`. Imports only from `shared/` and packages.
- `scripts/` — check, dataset build (`build-*.ts`, shared readers in `scripts/lib/`), map measurement (`maps-sample.ts`, `scan-retro.ts`, `scan-coverage.ts`, `scan-places.ts`), hook and eval scripts.
- `spikes/` — throwaway M0 spike code (subject to the same limits and checks; deleted after M1).
- `test/` — integration tests and the fake MCP harness.

## Quality gates and limits

The GitHub Actions job `check` (`.github/workflows/ci.yml`) runs `bun run check` on pull requests and pushes to `main`. Merging into `main` requires a pull request and a passing `check`. The pre-push hook runs `scripts/check-pushed-env.sh` to reject outgoing commits that contain a `.env` file, including files that were untracked in later commits. For a new remote ref, the hook scans the full reachable history.

Steps 1–2 run first and the rest run in parallel. A failing step prints its output and the command to rerun it. Use `bun run check` locally for explicitly requested diagnosis. Local ESLint and Prettier runs keep a content cache in `node_modules/.cache/geoaissr-check/`. CI starts from a clean checkout and runs both without a prior cache.

1. `.env` is not tracked by git.
2. `shellcheck` for shell scripts (`.githooks/*`, `scripts/*.sh`).
3. `eslint . --max-warnings 0` (`typescript-eslint` strictTypeChecked, `eslint-plugin-svelte`, import boundaries).
4. `prettier --check .`.
5. `tsc --noEmit -p tsconfig.server.json` and `tsconfig.web.json`, plus `svelte-check`.
6. **Size limits (`scripts/check-size.ts`):**
   - source file (`.ts`, `.js`, `.mjs`, `.svelte`) <= **500** lines;
   - test file (`*.test.ts`, `*.spec.ts`) <= **1000** lines;
   - function <= **80** lines (`max-lines-per-function: 80`). **Note for tests:** the rule applies to tests too — don't wrap a whole test file in one big `describe(...)`; write top-level `test(...)` calls or split into small blocks.
7. **Colors (`scripts/check-colors.ts`):** `#rrggbb`, `#rgb`, `rgb(...)` and `rgba(...)` literals are forbidden in `web/src/**/*.svelte`. All colors live only in `web/src/styles/tokens.css` (see [DESIGN.md](./DESIGN.md)).
8. **Language (`scripts/check-language.ts`):** `bun run check` rejects unexpected Cyrillic. Keep exceptions narrow: Russian translations and localized data, native language names, intentional multilingual and migration fixtures, and historical material such as `CHANGELOG.md` and `PLAN.md`. Do not put Russian copy inline in components.

## Commands

- `bun run setup:dev` — prepare the developer environment (dependencies, hooks, Playwright Chromium, `shellcheck` check).
- `bun run hooks:install` — install the `.githooks/pre-push` hook.
- `bun run check` — full quality-gate run (on failure prints the step and the exact command to repeat).
- `bun run test` — unit and integration tests (`bun test --parallel`, no network or keys).
- `bun run test:e2e` — end-to-end Playwright tests (in `--fake` mode, no network or keys). It runs 2 workers; `PW_WORKERS=1 bun run test:e2e` runs one at a time, `-- --shard=1/3` runs a third.
- `bun run dev --fake` — local development without Google keys, tunnel or subscriptions.
- `bun run doctor` / `bun run doctor --json` — check keys, `cloudflared`, harnesses.
- `bun run start` — build the client, start the server and tunnel (`--no-tunnel`, `--public-url`, `--port`, `--no-open`).
- `bun run test:harness` / `bun run test:tunnel` — on-demand live checks (with network/CLI). `bun run test:harness --detective` plays one live Detective round per available harness (`--only <brain harness> --eyes <eyes harness>` for a mixed pair).
- `bun run maps:sample -- --map <map> --region <region> --rounds <n>` — roll live rounds of a map and region and print the mix (share in settlements, lookups and seconds per round); free metadata lookups, needs `GOOGLE_MAPS_SERVER_KEY`. `--help` lists the flags.
- `bun run build:regions`, `build:airports`, `build:places`, `build:cities` — rebuild a dataset from its open source (the source and licence are named at the top of each script). After any of them run `bun run build:map-availability`; `bun run test` fails while the availability table is out of date.
- `bun run build:country-boundaries` — rebuild the server-only Natural Earth boundaries used to score the country multiplier.
- `bun run scan:retro` — measure where panoramas older than 2012 are still found and rewrite `server/maps/retro.data.json` (about half an hour of free lookups, needs the server key). `--only EST,IRL --out <path>` measures some countries into a file of its own; only a scan of every country rewrites the tracked dataset.
- `bun run scan:coverage` — measure in which countries the round search finds Street View panoramas (in towns and on open land) and rewrite `server/maps/coverage.data.json` (about half an hour of free lookups, needs the server key). The lobby lists only the countries the scan found playable, and the standard and wild maps start rounds only there. Run `bun run build:map-availability` after it. `--only` and `--out` work as in `scan:retro`.
- `bun run scan:places` — measure which places of the point maps (airports, cities, capitals, highlands) have Street View and rewrite `server/maps/place-coverage.data.json`. It reads Google's coverage layer through the Map Tiles API (about 7,300 tiles at zoom 10; the server key needs that API allowed, README) to find the places with covered streets, then sends the round's own lookups there (about half an hour). The point maps keep a place where one lookup in 40 finds an official outdoor panorama; a place missing from the file goes by its country. The scan writes nothing when more than 1% of its lookups never reached Google or when its tiles came back empty (the Paris control tile, places that lost every line since the last scan). Run `bun run build:map-availability` after it. `--map capitals --out <path>` or `--iso PK,EG --out <path>` measures a part into a file of its own.
- `bun run eval:bots` — measure one bot configuration (finish rate, time, error, pin movement) on the licensed panorama dataset; flags and metrics in [docs/evals/README.md](./docs/evals/README.md).

## Testing

- GitHub Actions runs the quality gate (`check`), unit and integration tests (`unit`), and browser tests in three `e2e` shards with two workers each. Use these jobs for all routine verification, including `/ship`. Local runs are reserved for explicitly requested diagnosis.
- CI sets `GEOAISSR_E2E_SHARD` to `1`, `2`, or `3` to select files by historical duration. Never combine it with `--shard`. Local runs default to all files with two workers.
- Push early. Open the pull request (a draft is fine) right after the first push so CI runs while review goes on. CI runs only for pull requests and for `main`.
- For `/ship`, use the GitHub Actions results for the exact release commit. If the tool expects a test command, use a lane that waits for or reads that CI run and verifies all five jobs. Every new candidate commit needs its own passing run.
- Playwright runs with `retries: 0`. A flaky test is fixed (test or code), not retried; until it is fixed it is listed in TODOS.md.
- Tests must not wait real production timeouts when a shorter injected one proves the same behavior.
- `bun run test` runs files in parallel with a 15 s per-test timeout: tests that spawn a Bun process slow down under load, and the timeout is not what they check.

## Data storage and errors

- Config and data paths are set only through `server/paths.ts` (`GEOAISSR_CONFIG_DIR`, `GEOAISSR_DATA_DIR`). In `--fake` test mode `.geoaissr-dev/` is used.
- Error code registry: `server/errors.ts` and [docs/errors.md](./docs/errors.md).
- Visual language: [DESIGN.md](./DESIGN.md).

## Releases

- The game runs on the host's machine. The **Publish client assets** workflow on `main` publishes only the public client build to GitHub Pages. Hosts start and restart their game locally.
- Use `package.json` as the version source, pinned by `.gstack/version-path`.
- Choosing the version (the game is still `0.x`):
  - **Patch** (`0.3.0` → `0.3.1`) is the default for every release: fixes, new features, UI work, and changes to bot tools, prompts or the eval tool. The bot tools in `shared/bot-tools.ts` are served only to the game's own bots, so changing or removing one breaks no outside consumer and is not a reason for a bigger bump.
  - **Minor** (`0.3.x` → `0.4.0`) and **major** (`1.0.0`) only when the owner asks for that version in their own words for this release. A plan, a review recommendation or a delegated "take the recommended option" approval does not choose one. When in doubt, ship a patch and raise the question in the pull request.
  - Example: the bot step journal and the `eval:bots` tool shipped as `0.3.1` after `0.4.0` had been picked by mistake (PR #22).
- Update `CHANGELOG.md` for the release, run the required checks, and commit the version and changelog together.
- After CI passes for the release commit on `main`, create and push an annotated Git tag named `v<version>` at that commit.
- Preserve published tags. Never replace or force-push an existing release tag.
