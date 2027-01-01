# geoaissr

A multiplayer geography guessing game for up to 12 participants, including 1–8 people and up to 11 AI opponents (`claude`, `codex`, `agy` or an [optional API](#api-opponents)). The server runs on the host's computer and shares a common room with friends through a one-time link, using a Cloudflare Quick Tunnel or your own `--public-url`.

## Quick start (4 steps)

1. **Install dependencies (Bun >= 1.4.2, cloudflared, shellcheck):**
   ```bash
   bun install
   bun run setup:dev
   ```
2. **Configure the Google Maps keys in `.env`:**
   Copy `.env.example` to `.env` and fill in `GOOGLE_MAPS_BROWSER_KEY` and `GOOGLE_MAPS_SERVER_KEY` (details below).
   _To try the game offline without keys or a tunnel, use the test mode:_
   ```bash
   bun run dev -- --fake
   ```
3. **Check the environment and quotas:**
   ```bash
   bun run doctor
   ```
4. **Start the game:**
   ```bash
   bun run start
   ```
   Use **Host link** on the server computer. When the tunnel is ready, the terminal also prints **Remote host login (owner only)** to sign in from another device. Send friends the separate **Guest invitation** link. A returning owner can enter their permanent host profile code. If the guest link is delayed, keep the server running and use the local host link. The terminal prints the invitation when it passes the [public link checks](docs/errors.md#geo_tunnel_not_ready).

### Language

The interface defaults to English. Choose Russian or switch back to English under **Interface language** before signing in or in your profile or account settings outside an active match. Changing the language normally reloads the page. If you opened a one-time sign-up, invite or password-reset link, the form switches languages immediately in memory. The page reloads only after successful sign-in or enrollment, without restoring the link’s URL fragment. The browser saves your choice in local storage (`geoaissr.uiLanguage`) for this site only. A new tunnel hostname or another browser starts in English.

Only the host can change **AI reply language** in the lobby under **Match settings → Additional rules**. It defaults to English for all AI opponents, regardless of each player’s interface language. See [AI opponents](#ai-opponents) for when the setting takes effect.

---

## How to get Google Maps Platform keys

1. Create a project in Google Cloud Console and attach a billing account (a free monthly threshold applies: 10,000 Maps JS calls / 5,000 Dynamic Street View / 10,000 Street View Static API; the app caps usage at 80% by default: `8000 / 4000 / 8000`).
2. Under **APIs & Services → Library**, enable:
   - **Maps JavaScript API**
   - **Street View Static API**
   - **Map Tiles API** for high-resolution human NMPZ frames (optional)
3. Create two separate API keys:
   - `GOOGLE_MAPS_BROWSER_KEY` — sent to the players' browsers to show maps and panoramas. In the key settings, set **Application restrictions → HTTP referrers** and add:
     - `http://localhost:*/*`
     - `http://127.0.0.1:*/*`
     - `https://*.trycloudflare.com/*` (or your own domain for `--public-url`)
       And restrict **API restrictions** to **Maps JavaScript API** only.
   - `GOOGLE_MAPS_SERVER_KEY` — used **only by the host's server** (Street View Static API and Metadata API calls). Restrict it to the **Street View Static API** and, for HD NMPZ, the **Map Tiles API**. Never expose this key to browsers.
     Maintainers who run `bun run scan:places` also enable the **Map Tiles API** in the project and allow it in this key's API restrictions: the scan reads Google's Street View coverage layer (about 7,300 tiles a run, out of 15,000 a day and 100,000 a month free of charge). Moving and no-move games still use the Maps JavaScript API.
     The app tracks quota use by UTC day. You can override its monthly ceilings in `settings.json` using the optional `quotaCeilings` object, with positive integer values for `staticRequests`, `panoLoads`, and `mapLoads`; omitted values keep the defaults above. For NMPZ, `streetViewTiles` sets a separate installation-wide limit (80,000 tile requests per UTC month by default; set `0` for JPEG only). It does not know about other consumers of your Google project. Also set limits in Cloud Console. Changes take effect after restarting the server. API usage events are also appended on a best-effort basis to `api-usage.jsonl` in the data directory. The lobby quota widget shows usage percentages and forecasts against the configured ceilings.

4. **Daily limits in Cloud Console (recommended safeguards):**
   So that a client bug cannot exhaust the monthly limit in a single evening, set daily limits in the Cloud Console quotas:
   - Maps JS API: **500 / day**
   - Dynamic Street View Panorama Loads: **250 / day**
   - Street View Static API: **500 / day**

Never commit `.env` to git (`bun run check` fails while `.env` is tracked, and the pre-push hook rejects a push whose commits contain it).

---

## AI subscriptions and privacy

### Browser diagnostics

Both launchers require diagnostics to play. Before completing registration, including an invitation or first-owner setup, check **I agree to send diagnostics to the game server**. For an existing profile, the server first verifies your credentials, profile code or restored session. It asks only if the profile has no recorded acknowledgement. This also applies when claiming a profile or resuming a seat. Resetting a password does not count.

Use **ⓘ** for a summary or **Learn more** for the full explanation before deciding. Reading either leaves the box unchecked. You can leave instead of accepting. The game server saves your acknowledgement once per profile, across devices and restarts. The old browser preference no longer applies. **Diagnostics** in settings is read-only.

The directory and game stay locked until acknowledgement. Diagnostics start only after you join a room and travel over the existing game connection. The game server stores reports in the data directory’s `logs/` folder. Creating a room gives you no access to those logs. No external analytics service receives them. The server links each report to your player name and ID and records the following data.

- Browser and version, OS, screen and window dimensions, pixel ratio, measured refresh rate, logical processor count, WebGL2 and OffscreenCanvas support, and reduced-motion preference.
- Avatar rendering mode, CPU fallback reason, GPU name when available, worker count, and frame-rate summaries by game screen (page, slowest avatar, visible avatar count and canvas size), not individual frames.
- Game version, screen, and error summaries including short stack traces, worker failures, fallback to the main thread and lost WebGL contexts.

The game reports Google Maps failures separately so other players can see when maps fail. The game server logs the source and a limited error code. The server never deletes its log files, including crash reports. They stay in `logs/` until you remove them, and every storage snapshot includes the dated ones. To free space or remove old reports, stop the server and delete the files you no longer need. Snapshots made earlier keep their copies; [remove those](docs/rooms-migration.md) too if a report must go completely.

Server operators can run `bun run telemetry` to see the latest 50 connections by player from today's log and the previous 13 days of logs (UTC). For a different log directory, use `bun run telemetry --logs-dir <path>`. Before deployment, review the reporting requirement and disclosure against applicable privacy rules. See the [upgrade and rollback instructions](docs/rooms-migration.md#upgrading-and-rolling-back-player-access).

### AI opponents

By default, AI opponents use CLI tools that are already installed and signed in on the host's machine (`claude`, `codex`, `agy`):

- Before playing with friends, it is recommended to turn off model training on your prompts in the account settings of Claude, OpenAI Codex / ChatGPT and Antigravity (`agy`).
- **Important about `agy`:** `agy` can technically read the user's files when it runs on the system (unlike `claude`/`codex`, where snapshots are passed only in the memory of the MCP process). Do not keep plaintext secrets or private keys in your home directory; `.env` is passed only to the game process.
- The lobby has a **Test vision** button for each AI slot — use it after choosing a new model or snapshot size.

As host, open **AI list** below the lobby stage to see every saved opponent, its model, play style and vision check result. Add or remove opponents there and switch them on or off for the match. You can save 12 opponents. Only opponents switched on for the match appear on stage and take a seat. You can still edit or re-enable the others in **AI list**. At **12/12** saved, remove one before adding or copying another.

**Upgrading from 0.7.47 or earlier?** In account rooms, record your room-only AI settings privately **before closing the old room or stopping the server**. Closing the room, shutdown or restart deletes the temporary files. Upgrading does not import them. Recreate those edits in **AI list** after upgrading. Match history cannot recover a deleted configuration.

In `--rooms` from 0.7.48, your AI list belongs to your host profile on this installation, not the room name or browser. Successful edits save immediately, even without a match. Sign in with the same profile to use the list in new rooms after a restart or compatible upgrade. Guests cannot edit it. Other hosts have independent lists. Match settings stay with the room. Single-room mode is unchanged.

Your first room copies the installation defaults once, including custom and switched-off opponents. The installation owner gets every slot. Other hosts get only slots that use no API for either the main model or Detective eyes. Edits never change the defaults. Removing every opponent leaves an empty list. Historical wins still follow bot IDs, including IDs shared by hosts who started with the same defaults. A win reset changes only your list’s cutoff.

Each room checks model availability again. An unavailable opponent sits out without losing its settings or your last on/off choice. If a save fails, the last saved list stands. If the server cannot read your list, it refuses to open your room rather than replacing the list. Ask the operator to investigate before retrying.

Validated backups and restores include the lists under `GEOAISSR_DATA_DIR/bot-libraries/`, not live rooms. Verify a snapshot before migration. Follow the [operator guide](docs/rooms-migration.md) for stable promotion and recovery.

People get priority in the lobby. With eight people, four seats remain for AI. If someone joins after you fill the seats, switch off enough opponents to start. You can still add an opponent with no seat available. It starts switched off.

Use **Copy** to try a different effort or play style without changing the original. The copy keeps the settings and appearance but has its own entry in the character standings, so you can compare it with the original. Players in a match get distinct colors even when their saved preferences overlap. Custom names get a numbered suffix. Automatic names follow the model, and the lobby numbers matching names for display. The copy starts switched off with no wins or vision check result. Open **Settings** to adjust it and run the vision check, then switch it on when ready.

Each AI slot has a play style (**Play style** in the slot settings). **Intuit** is one process that sees the frames and guesses. **Detective** is two processes: the eyes see the frames and describe them without naming a place, the brain reads the descriptions, asks for more and places the pin. It runs on `claude`, `codex` and `agy`. By default both processes use the slot's harness and model; under **Detective eyes** the eyes can run on another harness and model, for example a cheap vision model for the eyes and a strong one for the brain. The brain and the eyes have their own effort (**Brain effort**, **Eyes effort**); the eyes default to low, which is usually enough to describe frames and keeps their answers fast. A Detective needs a round of at least 90 seconds; otherwise the slot plays Intuit for that match and the lobby says why. It spends tokens for both processes. On `agy` the brain's file guard denies every file read, so the brain cannot open the eyes' frames; if the guard leaves no record, the result card says that isolation was not confirmed.

**AI reply language** tells Intuit, NMPZ and the Detective brain which language to use for their explanations and quips. A change applies the next time bots launch, not to running bots or saved journals. Bots keep text quoted from a frame in its original language. Detective requests and the eyes’ reports always stay in English, as do replies from simulated bots in `--fake` mode.

The bots' start prompts are plain text files in `server/bots/prompts/`. Edit a file and the change applies from the next round, with no restart ([syntax and rules](server/bots/prompts/README.md)).

In round or block results, select **why?** or a bot’s map pin to open **AI reasoning**. Read the bot’s summary, then expand **Step by step** to see why it took each action, what it found and which regions it ruled out or considered less likely. To compare bots, select another tab or use **←** and **→** on the tabs. Each tab remembers your scroll position and whether you expanded the steps until you close the dialog. Reading does not pause the game. A **Draft** badge means the latest saved checkpoint (`current_guess`) was scored because the bot ended without a final submission.

For CLI opponents, the token badge shows CLI-reported usage when available. Its tooltip separates input, output and cached input and identifies the matched OpenRouter model. The dollar value shows three decimal places with **API price for reference**, using OpenRouter reference prices rather than the host's subscription bill; approximate model matches are labelled. Missing usage, prices or a suitable match appear as **N/A**. The model-price list is cached for 24 hours in `openrouter-models-cache.json` in the data directory; failed refreshes use the last readable cache.

For a Detective the journal shows the eyes' report, every exchange between the brain and the eyes, and the token split by process.

The [bot tool and accounting reference](docs/bot-tools.md) describes the step journal fields, checkpoints and final submissions, camera parameters, the Detective play style and token normalization. The dry evaluation exercises the runtime and scoring pipeline with fake bots; a live `bun run eval:bots` run measures one real bot configuration on the licensed photo set ([details](docs/evals/README.md)), and neither guarantees how well a model follows the prompt.

#### API opponents

API play is off by default. Only the host can use it. In `--rooms`, only the installation owner can use it in a room they host. Granting another account hosting rights does not grant use of the server’s API key. API opponents play **Intuit** only, never either role in **Detective**.

**Connect the server.** Set these variables in the private server environment, not in the browser or a `VITE_` variable. For example, in Bash on Linux, with `GEOAISSR_AI_KEY` supplied separately by your secret manager, choose **one** base:

```bash
# Direct OpenRouter: use a dedicated OpenRouter key.
export GEOAISSR_AI_BASE_URL='https://openrouter.ai/api/v1'

# OR ai-proxy2: replace this example and use a dedicated proxy inference key.
# export GEOAISSR_AI_BASE_URL='https://proxy.example.org/v1'
```

Use HTTPS or a protected local connection. The server sends the key as a Bearer token. The base must end in `/v1`, not `/chat/completions`. Run `bun run doctor` in the same environment before restarting the game. It checks the configuration and `GET /models`, plus `GET /key` for direct OpenRouter, without running inference. A proxy may serve a catalog without valid upstream credentials. Enforce authentication on [ai-proxy2](https://github.com/mikhailsal/ai-proxy2), disable key bypass and restrict the key to audited model mappings.

**Choose eligible routes.** The server refreshes the list at startup and daily. After a temporary catalog load error, it retries after 1 minute, then 5 minutes, then every 15 minutes until the catalog loads. It compares the endpoint’s IDs with the public OpenRouter catalog, even for a proxy. A failed refresh blocks API play rather than authorizing stale routes. By default the list includes only:

- **Free OpenRouter models** with image and native tool support. The exact ID must have zero input, output, image and request prices. For an explicit `:free` ID the last two may be absent. All reported prices, including the proxy’s, must be valid and zero. Cheap paid models do not qualify.
- **Native Arena routes** advertised with an explicit `+arena` suffix. Missing capability data is not proof of support. Restrict the list to verified native mappings that accept `POST /chat/completions`, not Responses-only routes. Arena does not inherit the base model’s price.

Use JSON arrays of exact catalog IDs, not patterns or automatic routers. Omit a restriction to allow that eligible group, or use `'[]'` to disable it. For example, to keep only one audited free route and disable Arena:

```bash
export GEOAISSR_AI_FREE_MODELS='["google/gemma-4-31b-it:free"]'
export GEOAISSR_AI_ARENA_MODELS='[]'
```

To restrict Arena instead, set `GEOAISSR_AI_ARENA_MODELS` to an array of exact IDs ending in `+arena`. Verify where the proxy sends each alias. A matching name alone cannot guarantee the provider or the bill.

**Optional BYOK.** Configure your own provider key at OpenRouter or the proxy first. Only then opt in to additional models, for example `export GEOAISSR_AI_MODELS='["openai/gpt-4o-mini"]'`. This adds an ID, not a billing policy. Enforce provider selection, disable paid fallback and set spending limits upstream. GeoAIssr cannot guarantee BYOK routing or enforce a dollar cap per match. Restart after changing the environment.

**Verify before play.** In **AI list → Settings**, select **Intuit → Harness (CLI or API) → API**. Choose **API model** from the server list. Rates are USD per million input and output tokens where known. An unknown price does not mean free.

Selecting **Test vision** makes real model requests. Checks and games send prompts, tool exchanges and JPEG images to the configured service and its providers. Review retention and data use terms first, especially for Arena, which may retain submissions. Disable Arena if those terms are unsuitable.

Both checks and games can use quota, draw down a provider grant or incur charges. The game sums reported tokens and costs, not your remaining credit. The server logs API vision check usage separately (`harness_usage` with `scope: "vision"`) and excludes it from match totals. Check grant usage and limits with the provider. A camera turn can take several model calls. See [API limits and accounting](docs/bot-tools.md#api-harness).

Wait for **Check passed**. The model must use native tools to obtain an image and submit the random four-digit code it sees. A text reply is not enough. Repeat after copying an opponent or changing the model, route or image size. You cannot adjust effort for API opponents. If verification fails, retry, choose another model or switch off that opponent before starting.

#### Host load and quotas

The server can run up to 11 opponents across all rooms combined. If another room has claimed the remaining capacity, choose fewer opponents or wait for that match to end. With CLI opponents, eleven Intuits launch 11 CLI processes per round and eleven Detectives launch 22. Both roles use the host’s subscriptions. Start small and watch CPU, memory and provider limits before adding more.

At the 11-opponent limit, [a GitHub Actions run on December 22, 2026](https://github.com/mikhailsal/geoaissr/actions/runs/51165447246/job/158021392872) measured tool discovery in 533 ms for Intuits (11 MCP bridges, 590 MiB summed RSS) and 1,021 ms for Detectives (22 bridges, 1,176 MiB summed RSS). The synthetic benchmark starts real bridges but simulates the CLI roles. Summing resident memory across concurrent bridges counts shared pages more than once. These figures exclude AI CLIs, gameplay and image processing, so they do not predict total host load or subscription usage.

The benchmark runs only on Linux in GitHub Actions. It does not run by default and needs no live tokens. To reproduce it on a PR branch, temporarily add this step after **Run unit and integration tests** in the `unit` job of `.github/workflows/ci.yml`:

```yaml
- name: Measure bot load
  run: bun scripts/measure-bot-load.ts
```

Push the change, read **Measure bot load** in the PR’s Actions log, then remove the step before merging.

For panorama rounds with AI, the [pre-match quota calculation](server/storage/quota.ts) budgets 12 shared Static Street View requests per round plus `4 × (move limit + 3)` per opponent. With four moves each, five rounds need at most `5 × (12 + 28 × opponents)` requests out of the default 8,000 per month.

| Active opponents | Requests per round | Requests over five rounds |
| ---------------: | -----------------: | ------------------------: |
|                3 |                 96 |                       480 |
|                6 |                180 |                       900 |
|               11 |                320 |                     1,600 |

If the forecast exceeds the remaining quota, reduce the move limit, opponents or rounds. NMPZ rounds use a separate allowance of two shared static requests per round.

---

## Maps and regions

The host picks two things in **Match settings**: the **Map**, which is the pool of places a round can start in, and the **Region**, which narrows any map to the whole world, a continent or one country. The region list has a search field: type a few letters of a country or continent, then pick with the arrow keys and Enter. The lobby lists only countries where a measured scan found Street View panoramas (103 for Standard, 101 for Wilderness), and the point maps leave out places in countries with next to no panoramas. A line under the map select says what the map holds; the AI opponents are told the same.

| Map            | Where a round starts                                                                     |
| -------------- | ---------------------------------------------------------------------------------------- |
| Standard       | Half of the rounds in a town or village, half at a random point of a country             |
| Wilderness     | Random points by country area: mostly roads far from any town                            |
| Cities         | The dense built-up area of a city of 500 thousand people or more                         |
| Megacities     | The same, for cities of 5 million people or more                                         |
| Capitals       | National capitals, every country equally likely                                          |
| World Airports | Within 5 km of an airport with scheduled flights                                         |
| Highlands      | Cities of 100 thousand people or more above 2,000 m                                      |
| North          | North of 60° N                                                                           |
| Retro          | Panoramas shot before 2012, in the 28 countries where Google still serves enough of them |
| Déjà Vu        | Panoramas every human player has been in before                                          |

Not every map has places everywhere: there are no cities above 2,000 m in Europe, and North reaches eight countries. Except for Déjà Vu, the lobby greys out a map that is empty in the chosen region and a region the chosen map does not reach. Scores are scaled to the region, so a guess 100 km off costs far more in a one-country match than in a world match.

The place lists are built from open data and committed to the repository; no Street View image is stored. Sources: country outlines from [Natural Earth](https://www.naturalearthdata.com/) (public domain); towns, capitals and elevations from [GeoNames](https://www.geonames.org/) (CC BY 4.0); city outlines from the [GHSL Urban Centre Database R2024A](https://human-settlement.emergency.copernicus.eu/) of the European Commission's Joint Research Centre (CC BY 4.0); airports from [OurAirports](https://ourairports.com/data/) (public domain).

### Revisit familiar views

Choose **Map → Déjà Vu**. **Shared panoramas** counts distinct panoramas in the selected region that everyone has been in, even in different games and whichever way each of them faced. If any selected camera mode is NMPZ or Blink, only panoramas where everyone saw the same opening view count, because players can’t look around freely there. Solo, you use your own profile’s history. Bots don’t affect the count. With two panoramas, choose at most two rounds or widen the region. Playing **Reach a target score** or **Damage** requires at least one panorama to start.

Open **History filters** below the region to practice a subset. Only the host can edit it. Leave numbers blank and lists unchecked for no restriction. Everybody sees the rules and **Shared panoramas** (before filtering); with a filter active **After filtering** shows how many are available to play. These are server snapshots, not a live countdown. Opening the panel does not refresh them. **Reset** clears the rules, as does switching to another map or Ghost. Invalid values leave the last accepted rules in place.

- **Minimum days since last visit** requires every human to have last seen the panorama at least that many full 24-hour days ago. **Number of visits** requires exactly that many distinct earlier rounds for a player. Both use positive whole numbers and count across headings, regions and cameras, including visits without pins and recovered visits with lost headings. Reconnecting, moving and repeated display reports do not add visits.
- **Missed by more than (km)** uses the final pin’s unrounded distance in km. **Wrong country** needs a pin with an explicit wrong-country verdict, even if the bonus was off. **Guessed after (s)** checks manual confirmation in seconds of active play, not a timeout or automatic pin. Distance and time accept nonnegative decimals and must be strictly exceeded.
- **Previous mode** checks the actual camera drawn, including Blink as its own mode. **Previous map** checks the archived game’s map, counting a live player’s Ghost game separately from ordinary Déjà Vu. Any checked option within a list suffices.

Free-look games test each player’s latest attempt on the panorama. With NMPZ or Blink in the selection, each shared opening is tested separately before choosing one per panorama. Comparisons use that same attempt. Missing evidence fails only the condition that needs it, never reviving an older attempt. Except for age, all enabled conditions must hold for the **same** player. In a group choose **At least one** (the default), **Majority** (strictly more than half) or **Everyone**. Solo, only your own history matters. For example, enter 30 days and 500 km for older places you missed by more than 500 km.

Presets replace only the history rules. Adjust them afterward:

| Preset              | Practice selection                             |
| ------------------- | ---------------------------------------------- |
| Long time no see    | At least 30 days for everyone                  |
| Learn from mistakes | At least one miss over 500 km                  |
| Geography lesson    | At least one wrong country                     |
| Everyone missed     | Everyone missed by over 1,000 km               |
| Second chance       | At least one player with exactly one encounter |

With two qualifying panoramas and five rounds, relax the filters or reduce the round count to two. The server never relaxes the rules on its own, even for replacements. The server rechecks the count at start and freezes the roster and history. Players can reconnect; newcomers spectate until the next match. Each panorama comes up at most once. The game skips unavailable views without spending a round. If it runs out, the match ends without a winner and the final results include any played rounds from an unfinished block.

For example, replay an NMPZ view in **No Move**. You start facing the same direction at the same scale, but can now turn and zoom. In reverse, NMPZ locks the opening view, not where you last looked. The new round sets the controls, timer and Blink duration. Only the new guesses count toward the score. When only **Moving** and **No Move** are selected, players may have started from different views. The round then opens on a view everyone saw if there is one, otherwise on the latest recorded view, or facing north if none was recorded.

At the round or block reveal, hover over or tap a translucent pin for that player’s previous date, distance, camera mode and confirmation time. A dotted line joins it to the current pin. **Previous guesses** starts on; switching it off hides the overlay, not the comparison rows. A change from 1,842 to 36 km shows −1,806 km: closer this time. **Auto-submitted** means an unconfirmed pin. **No guess** means no pin, so there’s no marker for that attempt or distance change. Matches played before 0.7.39 saved no confirmation time, so it shows as **Time unknown**.

### Play against past guesses

Choose **Map → Ghost Déjà Vu → Add ghost**. Choose **My ghost** to race yourself. Only you can add your own ghost while you’re playing. The host can also add former players who aren’t in the lineup. You need at least one ghost. Each takes one seat, at most one per profile. Bots can play too.

The count beside a name shows how many distinct panoramas would work with that ghost and those already selected. Everyone playing live must have seen the opening view. Each ghost needs a real final pin with the same round time limit and camera rules, including Blink duration and movement. A clock cut before that answer rules it out, but the answer’s own push doesn’t. The server picks the latest eligible attempt at match start, not the highest score. With mixed cameras, even a high count may not cover every scheduled round. Try fewer rounds or a single camera mode.

- **Push off:** Ghosts score without affecting the clock. An otherwise eligible pin with missing timing shows **Time unknown**.
- **Push on:** Ghosts use recorded confirmations or verified timeout pins. In a 90-second round with a 15-second push, a ghost confirming at 17 seconds cuts the clock to 32 and triggers **The ghost is rushing you!**. If you confirm first at 10 seconds, a ghost at 24.999 seconds scores but one at 25 seconds misses. **Auto-submitted** never pushes and counts only if the original deadline survives. Nobody waits for ghosts: finishing early or reaching the AI wait limit doesn’t by itself cut their time.

At the round or block reveal, ghosts have their own rows instead of a previous-pin overlay. The current scoring rules apply. **Timed out** means zero points and no marker, including in replay. The whole match is **unranked**: even a live winner gets no win in **Wins table** or the six-hour trophy count.

---

## Commands

For routine verification, use GitHub Actions on the pull request. Review `check`, `unit` and all three `e2e` shards for the exact candidate commit. Reserve local checks and test runs for explicitly requested diagnosis.

| Command                                                  | Purpose                                                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `bun run doctor`                                         | Checks `.env`, the Google API, `cloudflared`, the AI bot CLIs and the build (`--json` for a JSON report)     |
| `bun run start`                                          | Production start: builds the client, starts the server and a Quick Tunnel (`trycloudflare.com`)              |
| `bun run start -- --public-url https://game.example.com` | Start behind your own reverse proxy / domain (with DNS and `/healthz` checks)                                |
| `bun run start -- --no-tunnel`                           | Local start on the host's machine only, without a tunnel                                                     |
| `bun run start -- --fake --no-tunnel`                    | Local test mode with simulated maps, panoramas and AI bots                                                   |
| `bun run dev`                                            | Development mode (Vite HMR on `:5173` + backend API/WS; auto-`--fake` when there is no key)                  |
| `bun run check`                                          | Full set of checks (`eslint`, `prettier`, `tsc`, `svelte-check`, file size, color tokens, `shellcheck`)      |
| `bun run test`                                           | Unit + integration tests                                                                                     |
| `bun run test:e2e`                                       | Browser E2E and WCAG accessibility tests in Playwright (`axe-core`)                                          |
| `bun run test:harness -- --only claude`                  | Live smoke test of a specific AI harness through MCP                                                         |
| `bun run test:tunnel -- --hold-sec 5`                    | Live check of the `cloudflared` Quick Tunnel and DNS readiness                                               |
| `bun run eval:bots -- --dry --repeats 1`                 | Offline dry run of the bot evaluation ([details](docs/evals/README.md))                                      |
| `bun run maps:sample -- --map cities --region europe`    | Rolls live rounds of a map and region and prints the mix (free metadata lookups; `--help` for flags)         |
| `bun run scan:coverage`                                  | Measures which countries have Street View coverage and rewrites `server/maps/coverage.data.json`             |
| `bun run scan:places`                                    | Measures which places of the point maps have Street View and rewrites `server/maps/place-coverage.data.json` |

### Public server status

Anyone with the game URL can read `GET /healthz` without signing in. The response is uncached and contains only the server version, health flag and activity totals. Health monitors should parse the JSON and check that `ok` is `true`.

```json
{ "ok": true, "version": "0.7.2", "rooms": 2, "activeMatches": 1, "playersOnline": 4 }
```

- `rooms` counts open rooms. Single-room mode always has one room.
- `activeMatches` counts matches from round loading through play and between-round results, even if everyone disconnects. Lobbies and final scores are idle.
- `playersOnline` counts connected people in rooms, including spectators. It excludes bots, disconnected seats and users browsing the directory outside a room.

Check `activeMatches` immediately before restarting. A missing count means activity is unknown. A restart closes all rooms. Room names, player names and IDs remain behind sign-in.

### Client assets on GitHub Pages

In single-room mode, for a game shared through a Quick Tunnel or `--public-url`, the browser can load
JavaScript, CSS, fonts, the stage background, music, and sound effects from the project's GitHub Pages
site. The game trusts that site to serve JavaScript that runs in the game page.
The host's machine serves the game HTML, APIs, and WebSocket. In `--rooms` mode it also serves all client assets; the GitHub Pages instructions below do not apply.

If the matching client build is unavailable on Pages, the game serves its bundled
files. The browser also falls back to bundled files if it cannot load the entry
script, stylesheet, avatar worker, on-demand software renderer, or audio from Pages.
Run `GEOAISSR_LOCAL_ASSETS=1 bun run start` to serve all client files from the host.

`bun run start` says in its banner, on a line that starts with `Client:`, when Pages
does not have the build it just made or did not answer. Pages keeps one build, the
one of the newest commit on `main`, and a local build of that commit is the same. So
on an up-to-date `main` without local changes the notice means the installed packages
are older than `bun.lock`: run `git pull` and `bun install`, then start again. On a
checkout behind `origin/main`, on another branch, with local changes, or in the minute
after a merge while the workflow runs, the notice is expected.

In the upstream repository, set **Settings → Pages → Build and deployment → Source**
to **GitHub Actions**. The **Publish client assets** workflow publishes on pushes to
`main` and can be run manually from that branch. It publishes only the current
build's public client assets and their build marker under a content hash.

---

## Profiles and recent wins

In single-room mode, your browser remembers your profile and permanent code and automatically signs you in on later visits. Names and colors may coincide with other participants. Select your nameplate in the lobby or select your profile in the results header to edit your name and color. Editing is unavailable during a match.

On first entry, the lobby opens on the shared stage once the visible characters have rendered. When returning from the final screen, its controls are available while the characters finish loading. Select a nameplate to open that character. Your own window combines the wardrobe with your name, participant color, and (in single-room mode) permanent profile code. The host can dress robots and change their AI settings in the same window. Other players can inspect the outfit and turn the preview. A disconnected guest's nameplate shows their status and lets the host use **Free seat**. Saved appearance changes appear for everyone and persist with the profile.

The lobby stage shows you front and center with up to six other players and active AI opponents. Page controls appear with the eighth character. Resizing the window keeps you on the same page with the same group.

To add an AI opponent, the host opens **AI list** below the stage and selects **Add AI**. Use **Match settings** to adjust the game. Close a window with its close button, Escape, or a click outside. Players send gestures as their own characters. The host can choose a robot from **Character gestures** and send a gesture as that robot. Emotions, turns and stunts on the stage reach everyone in the lobby. Besides the seven emotions a character can applaud and box (boxing gloves come on for the bout), and it can spin, jump, do a back flip or a spinning kick, slide into a split, dance, do gym squats and jumping jacks, and drop into a squat dance. Pressing a gesture again continues it: an emotion, a bout, a split or a squat dance holds longer, a stunt or an exercise repeats, and a spin gains momentum. A different gesture blends in from an emotion and waits for a stunt to land and for a boxer, a split or a squat dance to return to standing. On a phone the last gesture button switches between emotions and stunts. Turning a wardrobe preview stays local.

### Match goals

In **Match settings → Win condition**, the host chooses how the match ends:

- **Fixed rounds** (default): play 1–20 rounds and compare total points.
- **Reach a target score**: set a points target (default **25,000**). Finish the whole round. A player wins if their total reaches or exceeds the target and they lead outright. A tie at the top means another round, even above the target.
- **Damage**: set the same starting health (HP) for everyone. At least two players must start, including any AI opponents. The last player with HP wins.

The points target and starting HP each accept whole numbers from 1 to 1,000,000. Both modes can run past round 20. They use the displayed round scores, including country bonuses and growth.

In **Damage**, each survivor loses 1 HP for every point they finish behind the highest-scoring survivor **that round**. For example, with scores of 4,000, 4,000 and 3,100, only the third player loses HP: 900, just once. Everyone takes damage simultaneously. A missing guess scores zero. If everyone scores zero, nobody loses HP.

At zero HP you’re out of contention, but you can keep guessing and earning points. Late arrivals also play for points only. Neither can deal damage. Reconnecting keeps your seat and remaining HP; explicitly leaving the room forfeits the contest. Survivors rank by HP, then points. Among eliminated players, lasting longer ranks higher. For knockouts in the same round, points through elimination break ties. Equal totals share the place. Later guesses never change that place.

The default is **10,000 HP** with **5% growth from round 2**. Growth increases the round scores, so the game uses the displayed score difference as damage without applying growth again. You can adjust growth or turn it off under **Additional rules**. The lobby remembers these settings separately from those shared by fixed rounds and the points target.

### Round rules and scoring

In **Match settings**, the host can enable **Push: cut the timer after a guess** and enter 1–60 seconds in **Time left after a push (s)**. The default is 15 seconds. A confirmed guess caps the remaining time for everyone. In **Damage**, only contenders with HP left can shorten the clock. Eliminated players, late arrivals and players who return after forfeiting can still score points, but their guesses cannot trigger a push. Placing a pin or confirming when less time remains keeps the existing deadline. Players still guessing hear the usual warning in the final 15 seconds. Clear **Allow AI to push** to prevent bots from shortening the clock. Ghosts follow the human push rules. Push is off by default.

Players still guessing can move their pins until the round screen changes, even after the timer shows 0:00. If a player stops responding during the switch, the server waits up to three seconds and scores the latest pin it received.

The host can turn on **Correct country multiplier** and adjust the multiplier and score cap. The same rule applies to human and AI guesses inside the target country. Earlier games keep the bonuses actually awarded. It starts off by default with a multiplier of 1.3 and a cap of 4000 points. A higher base score is preserved. When the multiplier awards extra points, the round results and replay show a **+N country bonus** badge. Those points are already included in the round score.

With the multiplier on and greater than 1, the bonus flag means the server confirmed that an eligible player’s final pin landed in the target country. A green flag shows the extra points earned. A grey **+0** flag explains in its tooltip why the correct guess earned nothing: either the base score was already at or above the cap, or multiplication and rounding added no points (including for a zero base). A miss or a skipped round gets no bonus flag. The target country’s flag and the round score still appear.

The cap comparison uses the base score **before round growth**. At ×1.2 with a 4500-point cap, a correct guess worth 4499 earns 1 extra point before growth. A correct guess worth 4500 or 4501 shows **+0** because of the cap. A 1-point hit also shows **+0**, but because of rounding.

In **Statistics → Past games**, a **+0** requires a saved active multiplier, an eligible player, a final pin, a confirmed country hit and an explicit zero award. For bots, only the complete country bonus rule saved since v0.7.0 establishes eligibility. Neither distance nor a saved zero alone proves a hit. Older games still show positive bonuses as before.

Near a border, the final panorama can be in a different country from the starting search point. On both land and place maps, the game uses the panorama’s country whenever the detailed boundaries used for the country bonus identify a single country on land. The selected region and country restrictions still apply.

A pin outside all land polygons (for example in a fjord, bay, strait or lake) counts for the country whose land boundary is nearest, up to 12 nautical miles (about 22 km). This is a geometric approximation, not a map of legal maritime borders. Pins on another country's land or farther out at sea do not count for the target country. The country accuracy statistics use the same rule for new rounds; previously saved results are unchanged.

The host can also turn on **Increase points each round** so that players who lose points early can catch up later. Starting with the chosen round (2 by default, at the earliest), each round through round 20 is worth the chosen percent (5 by default, a whole number from 1 to 100) more than the round before it. At 5 % a perfect guess is worth 5000 in round 1, 5250 in round 2 and 5512 in round 3, rounded down. Later rounds keep the round 20 multiplier. The latest growth start is round 20. In a fixed-length match it cannot pass the last round: a larger entry moves to the last round, and so does a start left behind when the host lowers the number of rounds; the host sees a warning either way. The growth applies to everyone, bots included. The country bonus cap grows by the same percent, and the **country bonus** line counts only the country part. A growing round shows its total bonus over round 1 as a percent (for example **points +10.3%** in round 3 at 5 %) next to the round number during the round and on its results, and next to the country in the final screen's replay.

The match history keeps the setting. The replay under **Statistics** names the rule under its title and tags each growing round the same way, and **Past games** marks such a match **with score growth**; the total includes growth and any points earned after elimination. The averages, the strong and weak countries and the per-mode table leave the growth out, so rounds of different matches compare fairly, and the overview says so when it left some growth out. Matches played without growth, and matches saved before it existed, show no tags.

At a manual pause after a round or a full block, every player except the host has a **Ready** button where the host has **Next**, and a line shows how many are ready. The host who presses **Next** while a connected player has not pressed **Ready** is asked to confirm: **Cancel** has focus by default, and the host must check **I’m sure** to proceed. The server refuses an unconfirmed start in that case. A player who has dropped off is not waited for. Automatic previews advance without these controls. Each ready player gets a green **✓ ready** mark in the results and standings lists, and everyone hears a short sound when a player presses **Ready**. While **Ready**, **Next**, **Final results**, or **Back to lobby** is waiting for the server, it shows progress and cannot be pressed again; a rejected or missing reply lets the player try again. Other players becoming ready do not reset the results map's pan or zoom. On the final screen, each player returns independently with **Back to lobby**. Avatars of players still reading the final results are translucent in the lobby. If the host starts a new match while a connected player is still reading, the same confirmation is required; proceeding takes everyone into the new match. Human winners see confetti in their own window.

The results map shows **Street View**, **Google Earth**, **Topo map**, and **Vegetation** for the correct answer after every round, including before **Final results** on the last round. The answer marker still opens Street View.

After each round, open **Standings** to see the cumulative standings. The host can turn off **Show standings between rounds** under **Match settings** to reveal the standings only at the end.

On the final screen and in match history, **Scores by round** highlights the points earned each round and shows the running total, place and rank changes below. Select a bot’s round score to open its journal without changing the replay round. Closing the journal returns focus to that score. In **Game replay**, select a round to see the players ordered by match standing at the end of that round. In **Damage**, the highest total need not lead the standings. The + number is the score earned in the selected round, and arrows show how many places each player moved since the previous round. Select a human player to highlight their pin or an AI player to open its journal.

In **Match settings**, the host opens **Panorama mode** and selects one or more of **Moving**, **No Move** (turning and zooming still work), **NMPZ** or **Blink**. To switch modes, check the new one before clearing the old one. With several selected, **In order** repeats them in the order shown. **Shuffle** shuffles the selected modes for each cycle. Each mode appears once per full cycle and never in consecutive rounds. The game can end partway through the final cycle.

After a mixed match, **Scores by round** shows the mode you played above each round’s scores, even in shuffled games. Select a round to see the same label beside the country on the map. Reopening the match in **Statistics** shows the saved labels, including Blink settings such as **Blink · 3 s · No Move**. Older matches omit any details they didn’t record. Single-mode games show the mode only in the summary.

### Blink

The host sets how many seconds the panorama stays visible from the start of each Blink round. The default is 10 seconds. The minimum is one second and the maximum is one second less than the round duration.

For Blink rounds, the host chooses **Moving** (default), **No Move** (turn and zoom only) or **NMPZ** (one fixed view). Choosing NMPZ here does not add or remove standalone NMPZ rounds in the cycle.

When the image disappears, the compass above the timer freezes at the last heading you saw until the round ends. In NMPZ that’s the direction of the shared still. Moving the map won’t turn the compass. If you reload after viewing ends, the compass stays hidden until the next round.

Players can place, move and confirm a pin from the start. When the panorama disappears, the map keeps any unconfirmed pin editable. The round timer and push rules still govern answers. Reconnecting only gives the player the time left on the shared viewing clock. AI opponents can request frames during that same window and use what they saw to guess afterward. In Blink with NMPZ, they get only the shared still described below.

### NMPZ: one fixed view

On **Déjà Vu**, a wide opening such as 180° uses a locked Street View panorama for humans instead of a cropped still. This uses panorama quota. Bots still get a single 90° image for that opening.

On other maps, all players see the same panorama, heading, pitch and 90° horizontal field of view in a 16:9 frame. Movement, turning and zoom are disabled. At round start the server chooses one 16:9 render resolution within every connected player's physical viewport, using device pixel ratios, and the panorama's native 90° span. Each browser renders the same Street View tiles at the same zoom and bearing into that fixed buffer. Each screen scales the finished frame up or down to fit without cropping. For example, a 1280 × 720 buffer fills 1600 × 900 pixels of a 1920 × 900 window. Resizing never adds detail or changes the source until the next round.

AI opponents get one Static API JPEG of that view, at up to 640 × 360 pixels, with no `look` or `move`. The JPEG uses the smallest reported device-pixel viewport at round setup, with a 320 × 180 default for missing or unusably small reports. For display sizing, reported small windows still limit the view; only missing reports use the default. The game also uses it as a fallback if the browser cannot load its panorama. A Detective keeps both roles: the eyes describe the still and the brain guesses from the report and follow-up descriptions. The usual 90-second minimum still applies.

The server reserves the exact tile count for all participating humans at round setup, charges each tile before requesting it, and releases unused reservations at round end. One repeat per tile per player can use unreserved quota on reconnect. If the API is unavailable, the geometry is unsupported or the whole first load cannot fit, the room uses the Static fallback. A failed tile download falls back locally. The game streams tiles only for live viewing, with Google attribution and a report link; no tiles go to models or archives. The room budgets for the Static fallback even when there are no bots. Retrying a failed JPEG download uses the same URL without another Static API request. If the server cannot prepare the JPEG, the host can retry without using the quota reserved for later rounds. In account rooms, retries use the current round's remaining allowance before drawing on unreserved monthly quota.

### Match options and results

Click or tap a country or territory flag anywhere in the game to see it at four times its width and height. Click or tap another flag to switch the preview in one step, even if it shows the same country. To close only the preview, click or tap the original flag, the preview itself or anywhere outside the flags, or press Escape. Scrolling closes the preview immediately. In the final score table, select the round number instead of the flag to open the replay.

The trophy beside each avatar counts wins from the last six hours. Only complete matches with exactly one first-place finisher count; ties and interrupted matches do not. In **Damage**, only the sole survivor earns a trophy. Human wins follow the profile UUID, and AI wins follow the bot slot even after a rename. The host can reset an individual bot's count in the lobby or final results. Matches and reset timestamps persist on the server; a storage error is reported in the room.

The host chooses **Pause between rounds** in the lobby. By default, every result waits for the host. Automatic mode shows each result for five seconds without waiting for the host or disconnected players. It then starts the next round unless the goal is met, in which case it opens the final screen. For a points target or a Damage match, the server budgets quota one round at a time. If the next round won’t fit, automatic play pauses on the results so the host can retry or end the match. In these two modes, automatic play also pauses after three consecutive scored rounds without a human pin. The host can start the next round as usual. Even a zero-point human pin resets the count; bot guesses don’t. The live round keeps its normal timer, so a player can reconnect and finish guessing. When no players are left in the match, it waits to prepare the next round until a player joins or returns; a completed match still goes to the final screen. A failed round setup still needs the host to retry or end the match. Block mode pauses after each full block: players can replay every round of the block and open the bots’ explanations. If **Show standings between rounds** is on, the summary also shows block scores and places and changes in overall places. A shorter final block goes to the final screen after its last preview.

In the lobby, guests can press **Ready!** above their character on any page or below the match settings. After the server confirms, either green **✓ Ready · Undo** button cancels readiness. Both controls wait for the same response; if a request fails or times out after ten seconds, reconnect if needed and try again. Other players see the status beside each connected guest. The last of several guests sees **Everyone is waiting for you**. Cancelling silences that reminder until you confirm again or enter a new lobby, even after reloading. Only the host starts a match. They can proceed after confirming the list of unready guests, but must confirm again if someone withdraws readiness. Refresh tabs left open after upgrading to use the new controls.

Open **Statistics** in the lobby or room directory. Personal statistics default to **Completed** even for existing profiles. A match is complete once all scheduled rounds are played, a sole leader reaches the points target or one survivor remains, depending on the goal. Completed solo games count too. **Unfinished** shows matches stopped after at least one scored round but before reaching the goal. **All games** includes both groups. A missing replay or low score does not change the classification. Your profile remembers the filter across rooms and restarts.

In **Past games**, choose **⋮ → Exclude from statistics** to hide a match even under **All games**. Open **Excluded** to replay or restore a match with **Restore to statistics**, even when your history is empty. This list ignores the filter and selected opponent. Restoring a 2-of-10 game leaves it outside **Completed**.

Your filter and exclusions are private. They apply to the overview, breakdowns, trends, comparisons, pin analysis and history before you select a player, chart range or page. They never change the archive, scores, replay access, anyone else’s view, lobby trophies or **Wins table**. Excluding a loss cannot improve your win rate.

Select a person or AI opponent you played with to compare results. The comparison uses only your shared matches. The mode breakdown groups mixed matches separately from single-mode matches by map, region, selected modes and play order (ordered or shuffled). When Blink is selected, its duration and movement setting also distinguish groups.

Open **Statistics → Wins table** to compare all-time wins, games and win rates across all saved matches you played, regardless of the selected player or history page. Only completed games with at least two competitors count. In **Damage**, the table counts the starting players, not late arrivals. A sole first place earns one win regardless of the number of opponents. A tie for first counts as a game but gives nobody a win.

**By character** is the default. Each saved bot has its own row under its latest safe public name in your archive. Renaming a bot or changing its settings keeps its history together. A new room can reuse the same bot slot. To compare settings separately, create a copy for each setup, even if both use the same model.

Select **By model** to group bots by recorded model. Each model counts once per game even if several bots used it. For API models, the table shows the most recent public opponent name from your match history, never a private route. If no safe name is available, it shows **Bot**. Unidentified models share the **Unknown model** row.

**Only with other people** starts unchecked. In either view, check it to include only games where at least one other person played alongside you, even if they never guessed. Spectators don’t count. AI opponents in those games stay in the table.

Both views group people by profile. **You** marks your row and **AI** marks AI opponents. The table ranks participants by wins, then win rate, then name. Lobby trophies still cover only the last six hours.

**Overview** separates four questions:

- **Accuracy** averages the distance score out of 5,000 on each round’s region scale, without bonuses or skips. It needs a saved answer distance and a known region.
- **Distance to target** shows the median of saved answer distances alongside the average. A single faraway miss affects the median less. Older totals may contribute to the average even when individual distances are missing.
- **Correct country** counts hits among submitted answers with a known country result. Skips do not count as misses here.
- **Points per round** counts skips as zero and includes country bonuses but removes recorded round growth. Each round counts once, regardless of match length. The same rules apply to the country and mode breakdowns. A country needs at least three rounds to appear among the strongest or weakest.

**Trends** starts with the latest 12 games. Select 5, 12, 30, 50 or all games available for the selected player. Switching between scores, distances and country accuracy keeps the selected range. A gap means the saved game lacks that measurement. Select a point to open the match.

In your own overview, **You and your opponents** compares your distance points with those of the opponents who answered the same round. Select everyone, humans only, AI only or a specific opponent. For each round we first average the selected opponents’ distance points, then average the round differences. A duel and a full room count equally. For example, 4,900 against 4,850 is a lead of 50, while 3,000 against 1,500 is a lead of 1,500. Neither bonuses nor growth affect this comparison. Missing guesses and unknown region scales do not count. Country highlights need three paired rounds; expand the full list for smaller samples.

In **By country · personal results**, **Appearances** counts saved rounds with that target country, including skips. Country hits use only answers with a known outcome. The median miss uses saved distances. **Countries you mix up** shows the target country and the country of your final pin for recorded mistakes. The denominator is the number of checked answers for that target. Guesses at sea, overlapping boundaries and missing coordinates do not create country pairs.

In **Past games**, select a match and round to see the same score breakdown and inspect pins or saved AI journals. The replay map draws local country outlines without loading Google Maps. Its location links open the Google Street View panorama, the same point in Google Earth, a topographic outdoor map on Mapy.com, and a pin on the Sentinel-2 land cover map from ArcGIS Living Atlas. Older matches still contribute saved scores and distances. When an older archive saves a human player's score, distance and country hit, the replay can recover the bonus by comparing the saved score with the base score. Gaps in the round history can leave running totals and places unavailable. The server can recover some older AI pins and journal text from its logs, while human pins missing from older records stay unavailable.

In either the final or past-game replay, **Show guess trails** connects the first guess to the final pin and compares their distances to the answer. It appears when you or a bot moved a recorded pin. Your intermediate pins are visible only to you; final pins and bot trails are visible to everyone in the match. Older matches do not have human trails. New round results and replays also tell you when a recorded earlier pin would have scored more under that match’s rules. Your own overview asks **First or final pin?**. It counts only rounds in which you moved the pin. The total and mean use the recorded final score minus the first pin’s score under the match rules, including bonuses and growth. The three counts include ties, so you can tell whether frequent small gains outweighed a large loss. Select the biggest gain or loss to open that round directly. Older trails without point feedback count only toward the distance comparison.

Select **Open image** on an available AI journal frame to request the Street View image. The server makes those requests only in the lobby and caps them at 10% of the configured monthly Static Street View ceiling. It also holds enough of the remaining quota for the next match under the current lobby settings (only the first round for a points target or a Damage match).

### Private opening views

During a live round, your browser reports when it displays the uncovered opening view in a visible tab. Preloads, failed loads, spectators and bots do not count. For each human profile, the server timestamps the first accepted report, even if you never place a pin. It saves the panorama ID, starting heading, pitch and requested horizontal field of view, not an image or a record of where you turned.

The server keeps this information with the match, alongside the round’s camera rules, Blink duration if applicable and original time limit. For a manual confirmation it records elapsed time from round start, not from the display report, and whether the clock had already been shortened before that answer. Otherwise it distinguishes an unconfirmed pin from no pin and records whether the clock was shortened and whether time ran out.

Matches played before 0.7.39 have no such report. At startup, the server looks up their panoramas in its own logs by exact place, round number and time, and keeps the panorama ID, country and round end time in `legacy-answers.json`, so they remain available if you delete those logs later. For Déjà Vu, a player’s saved pin in such a round shows they were there. Interactive rounds always opened facing north. A recovered NMPZ round has no known heading, so it can establish eligibility only when players can turn. It still counts toward panorama age and encounters, even with NMPZ or Blink selected. A round missing from the logs doesn’t count. A ghost never answers from a recovered round. A recovered round with a known opening can still show that a player at the table saw that view.

**Déjà Vu shares each player’s latest attempt at that panorama before match start** (with NMPZ or Blink selected, the latest attempt at that opening view) with everyone viewing the results, even if the original match was with other people. A verified display still counts if its final answer is missing from the archive. The comparison keeps the recorded outcome and any known confirmation time, without borrowing a pin or distance from an older visit. The replay keeps that comparison even after you play again. It doesn’t include the source match link, other past players or draft pins. Excluding a game from your statistics doesn’t remove it from the server’s history.

**Ghost Déjà Vu** uses profiles, not nicknames. Solo, your ghost can use any eligible game of yours. With other people playing, each ghost’s answer must come from a game that included its owner and **all** current human players together. This also applies to your own ghost. The results and replay show the ghost’s name and accepted guess, not the source game link or drafts. The ghost adds no game, exposure or statistics to its owner’s profile. If you play against yourself, only your live seat counts toward your history.

Browser storage remains origin-specific. In account rooms, sign in with your login and password. In single-room mode, on a new hostname, browser, or cleared site storage, enter your permanent profile code on the homepage to restore the same identity, music and effects volumes, and mute choices from the server profile. See [Permanent profile codes](#permanent-profile-codes) for login, logout, and recovery details.

## Keyboard controls and accessibility

- In the lobby, **Sound settings** opens a dialog with separate sound-effects and background-music controls. During a match, the round menu button in the top right corner opens the same independent **Sound effects** and **Background music** buttons. Each control has a slider, minus/plus buttons and mute. **Reset** in either panel restores both channels to their defaults. Choices are saved in the user profile and restored by permanent code across tunnel hostnames. Music defaults to 60% and effects to 100%. The lobby repeats the original Suspense track, with its drone, heartbeat and quiet ticks at a reduced volume. During matches, seven tracks play in sequence, each finishing before the next begins. Round changes, answers and results preserve the queue. The loading phrase finishes before the countdown, and a timer that reaches zero keeps its recorded ending. Audio starts after an interaction and keeps playing while the tab is hidden, so a player in another window still hears a rival's answer and the round start. Disconnecting or muting saves the music's position for resuming. See the [audio reference](docs/audio.md) for every file's role, timing and license.
- **Enter** in an active round — submit the placed marker (**Guess**).
- **M** — expand or collapse the minimap. Below 900 px, **M** or **Map** opens the full-screen map and moves keyboard focus into it. **Esc** closes the map first and returns focus to the previous control if it is still available.
- **Space** on the round results screen — instantly show all arcs and pins without waiting for the animation.
- **Esc** — close an open dialog (it takes the key before any screen shortcut), the profile editor or the host dropdown menu, returning focus to the opener. In an AI journal, **Esc** dismisses a frame preview or tooltip first.
- The interface supports `prefers-reduced-motion: reduce`, `Tab` navigation, `aria-live` announcements of timer/status changes, text contrast >= 4.5:1 and distinct avatar shapes (a circle for humans, a square with a processor icon for AI).

Detailed CLI error codes are described in [docs/errors.md](docs/errors.md).
Interface conventions are described in [DESIGN.md](DESIGN.md).

### Permanent profile codes

This section applies to the original single-room launcher. With `--rooms`, a successful account claim retires the code; use the login and password thereafter.

New players register through a current guest or host invitation. Registration issues one permanent personal code. In the lobby, select your nameplate, then use the **Profile** tab and **Copy code**. The code remains available in every game phase. Returning players open the server homepage and choose **Sign in with a code**. No invitation, name entry, or color choice is needed. The same code works after a hostname change, in another browser, and after a normal server restart on the same installation. A host profile retains host authority. Codes accept either 32 hexadecimal characters or eight hyphen-separated groups of four, including uppercase and pasted whitespace (up to 64 raw characters).

A profile can occupy one room seat. Signing in on another device resumes that seat and closes its previous connection. Names and colors may coincide with other humans or bots. Identities and the existing six-hour win counts remain separate. Profile edits are available in the Lobby and Final screens. Viewing the code and **Sign out** remain available throughout a match. Logout clears this origin's saved credentials and notifies its other tabs. It retains the server profile, permanent code, results, and wins. In the lobby, a disconnected guest has ten minutes to reclaim their seat. The host can free it sooner by opening that guest's nameplate and selecting **Free seat**. During a match the seat stays available for reconnecting through the final results. After a seat is freed, the same profile code can claim a new place when one is available. Log out before signing in to another profile.

The private `${GEOAISSR_DATA_DIR}/profiles.json` registry (default `~/.local/share/geoaissr/profiles.json`) stores recoverable codes with owner-only file permissions. Back it up privately alongside the server data. Codes never expire or rotate. If a player loses every copy, the server owner can retrieve that profile's existing code directly from this private file; there is no recovery UI or code reissue. Never publish or send the registry to other players. Malformed, unreadable, duplicate-identity, or newer-version registries make profile operations unavailable while preserving their original bytes. Restore or repair the registry before restarting; connected gameplay can continue during a write failure.

### Storage safety and experimental builds

Persistent config and data form one installation. Stop writers before offline storage operations, and use a trusted guarded stable build to adopt existing roots with `bun run storage -- init --backup-root <private-dir>`. Take and verify snapshots with `backup`, `list` and `verify <id>` using the same explicit backup root. Keep a private copy on separate storage. A backup alone does not prove that a candidate can return to stable without losing later changes.

Use `clone <id> --out <root>` for a loopback-only rehearsal; `--fake` by itself does not isolate paths. Live experimental play requires the full proof, migration, write-contract and activation safeguards from issue #108. If they are unavailable or fail, do not enable live play. Always pass the same `--backup-root` to storage commands and server starts across generations; changing data roots changes the default backup location. Never start a pre-guard build on upgraded live roots or restart a retired generation. See the [storage and rooms operator guide](docs/rooms-migration.md) for trusted builds, exact commands, recovery and cutover.

### Invite-only accounts and independent rooms

Start the optional room directory with `bun run start -- --rooms --no-tunnel` on localhost, or use `--rooms --public-url https://your-stable-game-origin` behind your HTTPS reverse proxy. For an offline trial use `--fake` and separate config/data directories. Quick tunnels are not supported in this mode: password managers and session cookies need a stable origin. Never put the private bootstrap URL, profile codes or registration links in shared logs.

- On the first run open the **private owner link** from the terminal. If you already play here, enter your existing personal code as well as the new login and password to keep your profile and history. Other returning players choose **I have a profile code** and claim their own code once. A successful claim retires the old code. Logins are unique; display names need not be. Passwords must be 8–256 characters.
- The owner grants **Grant hosting privileges** to an existing account under **Manage players**. That player can now invite new users and host a room without the owner being online. Invitations are single-use and expire after one day. The owner can also issue single-use password reset links. Never share your password or reset link with another player.
- After sign-in and [diagnostics acknowledgement](#browser-diagnostics), players can see open rooms. A room address identifies a game; it does not register a new player or grant privileges. One profile can lead one room at a time. Each room has its own settings, seats and match; quotas and total bot capacity are shared. Open **Room** in the lobby or the top-right menu during a round to find the room controls. **Back to rooms** opens the room list while keeping your seat. Leaving or closing a room is explicit. Restarting the server closes live rooms but preserves accounts, completed results and valid sessions.
- Return to the same installation and site origin with your browser cookie intact to stay signed in across updates. The first upgrade from memory-only sessions requires one more sign-in. Each browser session expires after **90 × 24 hours of inactivity**. Sign-in or registration starts the clock. Opening or returning to a visible game tab, clicking, tapping or pressing a key without auto-repeat restarts it when the server accepts the activity. Polling, connection heartbeats and server restarts do not extend it. Activity on one device does not renew another.
- In account settings, **Sign out of account** ends only this session. **Sign out on all devices** ends every session for your account, including this one. Changing or resetting your password also signs you out everywhere. Revoked sessions lose their room connections and stay signed out after a restart.
- Before switching a real installation, finish current matches and follow the [storage and rooms operator guide](docs/rooms-migration.md) for adoption, rehearsal, proof and cutover. The old single-room launcher is not a rollback path for migrated accounts; never overwrite newer state with a stale backup.

The directory supports up to eight open or closing rooms per installation. Use a room name of up to 60 characters. The creation form suggests **Room ·** followed by your nickname, then remembers the most recent room you created in this browser for your account. Select your profile in the header to change your name or color, manage players, change your password or sign out. You can edit your profile before joining a room, in the lobby and after the match. If you have a seat, the button beside **Return to room** lets you leave as a player or close the room as its host. Choose **Statistics** in the directory to view your matches without taking a seat. If you forget your password, ask the owner to select **Create reset link** next to your login. To cancel an unused invitation, open **Revoke invitation**, paste the link and confirm.

If a room link points to a closed or missing room, you stay signed in at the directory. The notice suggests choosing another room only when you can join one. It disappears after 10 seconds. To dismiss it sooner, click **×** or focus **Dismiss notification** and press Enter or Space.

If the quota ledger needs recovery, the installation owner sees **Reset quota for all rooms** in the directory. Compare recorded use with Google Cloud Console before choosing **Confirm quota reset**. This affects every room, not just one host. For the rationale behind these permissions, see the [account and room design](docs/designs/accounts-and-rooms.md).
