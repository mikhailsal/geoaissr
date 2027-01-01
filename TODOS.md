# TODOS

Deferred during the review of the `PLAN.md` plan (CEO phase of /autoplan, 2026-11-13). Not part of the first version.

## Game

### Maps: follow-ups after the maps and regions release

**What:** Items left open when maps shipped in 0.4.0 and the lobby split map and region selection. The original Russian controls are now labeled «Map» and «Region» in English.

- The «Retro» map plays the 28 countries of `server/maps/retro.data.json`, measured in November 2026. Google keeps replacing old panoramas, so the list shrinks with time: rerun `bun run scan:retro` (about half an hour of free metadata lookups) when retro rounds get slow, then `bun run build:map-availability`.
- A country near the bar of the retro measurement (5 old panoramas in 480 lookups) comes and goes between scans. Mexico and South Africa found 7 to 9 in two runs and fell under the bar in the third, so they are off the map, and with South Africa the retro map has no country in Africa. More lookups for the countries near the bar would make the list steadier (`scripts/scan-retro.ts`).
- The cities builder keeps an urban centre only when a known place of 150 thousand people or more sits in its outline. That drops the dense countryside of India, Bangladesh and the Nile valley as intended, and with it some real cities whose city proper is small (Chiang Mai). A list of exceptions by name would bring them back (`scripts/build-cities.ts`).
- `standingToOutline` in `scripts/build-cities.ts` measures the 3 km margin to the outline's vertices, not to its edges. Outlines follow a 1 km grid, so vertices are dense, but a core city beside a long straight edge could still be missed. Measure to the edges.
- The cities dataset is built without mainland China (`scripts/build-cities.ts`). Hong Kong and Taiwan stay. Macau has no centre of its own in the built dataset.
- On a point map the round's country comes from the place, corrected across a border only when a settlement of 15 thousand people or more of the other country is clearly closer (`server/maps/country-label.ts`). A border without such a settlement keeps the place's country.
- The lobby and the round search go by two scans. `server/maps/coverage.data.json` (`bun run scan:coverage`, November 2026) decides the countries of the standard and wild maps: 103 of 175 countries are playable on the standard map, 101 on the wild one. `server/maps/place-coverage.data.json` (`bun run scan:places`, December 2026) decides the places of the point maps: a place stays where one lookup in 40 finds an official outdoor panorama inside it. That keeps 606 of 833 cities, 53 of 72 megacities, 123 of 241 capitals, 2205 of 3270 airports and 90 of 124 highland cities (the country rule kept 621, 53, 173, 2538 and 90); most of the capitals dropped are small islands whose streets carry only user uploads. Google keeps adding coverage, so rerun both scans from time to time, then `bun run build:map-availability`. Known limits: a country or a place near the bar can come and go between scans; `scan:coverage` counts a lookup that never reached Google as a miss, as `scan:retro` does below (`scan:places` sends it again and writes nothing when more than 1% are lost); a country without an outline in the regions dataset (Hong Kong, Singapore, about 60 small ones) is never measured by `scan:coverage`; a place `scan:places` never measured (one added by a later dataset build) goes by its country; the Map Tiles API allows 15,000 tiles a day and a full place scan reads about 7,300 (7,244 at zoom 10 and the control tile), so two full scans fill a day.
- The blue lines of the coverage layer are not official coverage everywhere: in Pakistan, Iran, Egypt, Saudi Arabia and Uzbekistan they are mostly user uploads, and 701 places have lines but no official panorama (Pakistan 39, Iran 39, Egypt 24, Morocco 24). Five covered places stand in countries that are bare on the whole: the city of Kasur in Pakistan and the airports of Goma, Lethem, Tachileik and San Antonio del Táchira, all on a border. Their panoramas may stand across it and still play under the place's country (the border rule above).
- Since 0.5.6 the round search asks `source=google` and then checks the panorama found with `source=outdoor` at its own spot (`server/location/metadata.ts`). `scan:coverage` and `scan:retro` measured with the old `source=outdoor` search, which misses official panoramas where a user upload stands nearest (every lookup at the Vatican) and took user uploads with «Google» in the author's name for official ones (Papeete, «Google Iran»). Their datasets can only undercount countries, which is safe; rerun both scans. The bots' road walk (`server/bots/road-walk.ts`) still asks `source=outdoor` with the same copyright test, so it accepts such an upload as a step; check the copyright exactly («© <year> Google») there, or use the same two lookups.
- `scan:places` counts every panorama a place accepts, also one the border rule (`labelCountryIso` in `server/maps/country-label.ts`) gives to the neighbouring country, so a border place can count as covered for a one-country game on panoramas across the border. Live probes on 2026-12-07 found own-country panoramas at all five places that alone open a country (Goma 15 of 18, San Antonio del Táchira 6 of 9, Lethem 6 of 6, Tachileik 5 of 5, Kasur 3 of 3). Apply the label in `measurePlace` (`scripts/scan-places.ts`) with the next full scan.
- A round search that is running when the host stops the match keeps sending lookups until it finds a place or spends its budget (up to 600 on «Retro»). The lookups are free, so this costs time only. Cancel the search when the match stops, and give it a time limit.
- A country without polygons in the regions dataset takes the continent of the coast nearest to its biggest settlement (its first airport when it has no settlement), so the whole country is on one continent whichever map asks. Guam and Palau are set to Oceania by hand (`server/maps/countries.ts`). Aruba, Curaçao and the whole of Bonaire, Sint Eustatius and Saba count as South America, next to the coast of Venezuela; Christmas Island and the Cocos Islands count as Asia. Decide whether a table by ISO code should replace the nearest-coast rule.
- Hargeisa is listed under Somalia in GeoNames, and the regions dataset has Somaliland as a country of its own, so a one-country match in Somaliland has no places on the point maps and Hargeisa plays as Somalia.
- A country whose outlines all lie on one continent answers for all of its places, so the airports of Melilla and of the Canary Islands play in Europe with Spain, and Easter Island in South America with Chile. Decide whether a detached territory should follow its own position.
- In `--fake` mode the north and retro maps cut their scene lists (the twelve biggest northern towns, the drawn scenes) before the played countries are taken out, so a fake world match repeats a country at round five. Take the played countries out first.
- A one-country match on a point map can start on land the outlines do not draw: the Azores and Madeira for Portugal, the Canary Islands for Spain, Easter Island for Chile. The score scale of the region comes from the outlines, so such a round is scored on the diagonal of the mainland. Either measure the diagonal over the places too, or keep these places out of the one-country region.
- A point map draws a country anew at every lookup, so a place with thin coverage is played less often than its weight says: of two capitals with equal weight, the one found at every lookup is taken about ten times as often as the one found at one lookup in ten. Keeping a drawn country for a few lookups would even this out, at the price of more lookups where many places have no panorama at all (the capitals of Africa already need about 29 a round); it belongs with the coverage-aware availability above.
- The map note of a bot's start prompt («; map “Wilderness”: …») is put together in `shared/maps.ts` and reaches the prompt files inside `regionLabel`. Give the files the map's name and description as variables of their own with a flag, so the wording can be changed in `server/bots/prompts/` like the rest of the prompt.
- GeoNames marks no capital for Israel, Palestine and Western Sahara (Jerusalem is listed as a regional seat), so the capitals map has no place there.
- The core of three urban centres stands just off their own outline (Goma, and one centre each in Pakistan and South Africa), because no city of 150 thousand people or more is inside it. A round still starts inside the outline, within reach of that core.
- The old Russian Detective guard missed some short country names and acronyms. The English guard (`server/bots/detective/guard.ts`) recognizes “US” and “USA” and matches compound names such as “San Marino” and “Christmas Island” as phrases. Review short aliases for missed names and false positives.
- `scripts/build-cities.ts` keeps the outer ring of a city outline and drops its holes, so a probe can fall on a lake or a park inside the outline. The 750 m search then finds the nearest street or misses.
- `bun run scan:retro` counts a lookup that never reached Google, or that Google answered with `UNKNOWN_ERROR`, as a place without an old panorama. A scan on a bad network can so drop a country near the bar and still look complete. Count such lookups apart and do not rewrite the dataset when they are more than a few.
- The search counts lookups that failed to reach Google in the order they finish (`server/location/metadata.ts`). In a «Retro» batch of 12, three lookups that each fail twice finish last and end the round with `GEO_GOOGLE_UNREACHABLE`, although the other nine reached Google. Count per batch in lookup order.
- The regions dataset names South Sudan `SDS`, Palestine `PSX` and Western Sahara `SAH`, so `--region country:SSD` is refused. Accept the ISO codes as other names for the same regions.
- A panorama that lies within reach of a bigger country's place and closer to a settlement of a small neighbour takes the neighbour's label (`server/maps/country-label.ts`): a round in central Rome can be labelled as the Vatican.
- The ZIP reader of the dataset builders (`scripts/lib/zip.ts`) checks the unpacked length of an entry and not its CRC-32.

**Why:** Recorded so they are not lost. None of them blocks play.

**Effort:** S
**Priority:** P3
**Depends on:** nothing

### Owner-only permissions for the match archive

**What:** Make `matches.jsonl` readable only by the host's local account, including existing archives before the next write.

**Why:** The replay API only sends human draft pins to their owner, but on a host whose data directory is traversable other local accounts can read an archive created with umask `022`. Remote game participants do not gain filesystem access. PR #54 deferred the filesystem hardening.

**Context:** Setting the creation mode alone does not restrict existing files (`server/storage/matches.ts`).

**Effort:** S
**Priority:** P3

### Preserve accepted bot checkpoints in both replays

**What:** Keep a bounded sequence of accepted bot checkpoints independently of the findings journal.

**Why:** A camera retry can overwrite an earlier checkpoint on the same journal step. A parallel camera call can save a checkpoint without adding it to the journal at all. Either case can leave a missing leg in the replay without affecting the final pin or score. The owner deferred both cases in PR #54.

**Context:** `server/bots/queue.ts`, `server/bots/queue-journal.ts`, `server/engine/journal.ts`, `shared/guess-trail.ts`.

**Effort:** S
**Priority:** P3

### Match recovery after a server restart

**What:** Save the room state to disk and resume the match after a crash or restart.

**Why:** Currently a server crash aborts the match (a deliberate decision for the first version).

**Context:** The room state is in memory (section 7 of `PLAN.md`). This will need a snapshot of the state machine on every transition, a rule for a round interrupted midway (replay it), and a new tunnel link for the players.

**Effort:** M
**Priority:** P3
**Depends on:** milestone M3

### MCP HTTP transport instead of the `bot-tools` bridge

**What:** The game server itself serves the `geo` tools over MCP via HTTP on `127.0.0.1`, and the harness connects to it at the address from the MCP config; the `bot-tools` bridge and its per-bot process go away.

**Why:** Fewer processes and one less link between the bot and the server: the bridge currently only forwards calls.

**Pros:** No separate package and process; the "bridge crashed" failure disappears; tool schemas live only on the server.

**Cons:** Support for the MCP HTTP transport differs between `codex`, `claude` and `agy` and changes from version to version; stdio works everywhere.

**Context:** Proposed by the engineering review (`PLAN.md`, "Phase 3. Engineering review", section 1). The first version uses a bridge without logic (the item "`bot-tools` bridge without logic"). Start from the S1 spike report: if all allowed harnesses connect to MCP over HTTP with a token in a header, the bridge can be removed.

**Effort:** S
**Priority:** P3
**Depends on:** spike S1, the "First game" gate

### The fake-harness MCP bridge test times out under parallel load

**What:** Make `test/integration.test.ts` "fake-harness MCP bridge handles all 5 completion scenarios and rejects expired token" finish inside its time limit on a busy machine.

**Why:** It passes alone, but it timed out at 20 s while `bun run check` ran beside `bun run test` (2026-12-07), and failed in every one of nine copies run at once, on `main` as on the branch.

**Context:** It spawns the bridge and walks five scenarios in one test. Split the scenarios into tests of their own, or give the spawned processes a shorter injected timeout.

**Effort:** S
**Priority:** P3

### Cancel in-flight image fetches when a bot round is aborted

**What:** Pass the queue's abort signal into the Street View fetches of `look` and `move`, so an aborted round stops downloading frames.

**Why:** Today a late fetch finishes and its result is dropped (no journal, thumb or checkpoint event), but the request still spends quota and time. A Detective bot runs two processes, so it can waste more.

**Context:** Raised in the eng review of the bot step journal (2026-11-20). `runner-handlers.ts` already receives the signal and checks it after the fetch; `server/images/bot-image-service.ts` does not accept one yet.

**Effort:** S
**Priority:** P2

## Hosting

### Snapshots copy the whole log history

**What:** Keep online snapshots fast as the logs grow. The server has kept all its logs since 0.7.44, and every snapshot copies, syncs and hashes each dated log file. `list` and `prune` hash every stored snapshot again.

**Why:** An online capture has a 5 second budget and blocks the game while it runs. Once the logs no longer fit in it, scheduled snapshots fail with only a console warning. On the main installation the logs took 3.3 MB for three weeks in December 2026, so this is not close yet.

**Context:** `server/storage/snapshots.ts` (`entries`, `list`, `prune`) and `server/storage/online.ts`. Leaving old logs out of `entries` alone is not enough: `stage` builds a new data root from the snapshot, so a migration would lose them.

**Effort:** M
**Priority:** P3

### Follow up on resolver timing

**Priority:** P2

Quick Tunnels and custom public URLs now retry after the startup deadline. The following work remains.

- Record per-resolver request durations and distinguish resolver timeouts from other network failures. The current Quick Tunnel logs show changes in the probe result and elapsed time since the link appeared.
- The live `test:tunnel` command checks fast startup within 65 seconds. Keep delayed recovery covered by the simulated clock tests.

See [the tunnel manager](server/tunnel/cloudflared.ts) and [the startup flow](server/cli/start-runtime.ts).

## Interface

### Keep the full match browser test within its time limit

**What:** Find where `web/tests/game-flow.spec.ts` spends its 45 s budget and shorten the test while preserving its assertions.

**Why:** On a busy local machine on 2026-12-06, the test reached the final screen in one run and timed out waiting for the guess map in round two in another. The focused final and statistics browser tests passed on the same application code.

**Effort:** S
**Priority:** P3

### The lobby viewport test runs close to its time limit

**What:** Make `web/tests/lobby-viewport.spec.ts` finish well inside the 45 s test limit on a busy machine.

**Why:** It walks six viewports with six avatars and three dialogs each in one test. Alone it takes about 25 s. In a run of all lobby files on a machine with a load average of 17 it reached 45 s once and timed out at the last viewport (2026-12-04), on the same code that passed when run alone.

**Context:** The costly part is the setup (a host, two guests, two bots), so splitting the test by viewport repeats it. Options: share one seeded room across tests of the file, or open each dialog once instead of at every viewport.

**Effort:** S
**Priority:** P3

### Replaying a round when a panorama has not loaded

**What:** A host button "Replay the round without scoring" if a player's panorama has not loaded by the start of the round.

**Why:** The countdown starts after panorama readiness or timeout and at least 6.8 seconds of round loading. A player on a slow network can still lose round time through no fault of their own.

**Pros:** The score does not depend on connection quality.

**Cons:** A new state machine transition, extra quota and subscription usage for the replayed round, a temptation to replay unlucky rounds.

**Context:** Proposed by the Codex voice in the design review (`PLAN.md`, "Phase 2. Design review", decision D-3). The first version applies the rule from the item "Round preparation failures": a shared timer and a «Retry» button on the client. Come back to this if the first match shows that it happens.

**Effort:** S
**Priority:** P3
**Depends on:** the "First game" gate

### Mobile layout

**What:** A phone layout: the panorama fills the screen and the map slides in from the bottom.

**Why:** Some friends may want to play from a phone.

**Context:** The first version targets a desktop browser (section 13 of `PLAN.md`). The main work: the minimap and the participant list on a narrow screen, touch target sizes, panorama gestures versus map gestures.

**Effort:** M
**Priority:** P3
**Depends on:** milestone M4

### Lobby captions below 14 px

**What:** Raise the label and caption sizes of the lobby bot settings to the 14 px minimum of `DESIGN.md`. The slot form rules in `web/src/styles/global.css` (`.slot-label` 0.85rem, `.slot-hint` 0.78rem) and the same sizes in `BotSlotAdvanced`, `BotCard`, `HostMenu` and other lobby components are below it.

**Why:** Small grey text on the dark lobby is hard to read. Raising one component alone would make it stand out, so all of them change in one pass.

**Context:** Found by the design review of PR #26 (2026-11-24); the owner chose to keep the current sizes in that PR.

**Effort:** S
**Priority:** P3

### Round screen: follow-ups of the design review

**What:** Four things the round screen redesign left open.

1. The results screen still lays five controls (sound, music, «Profile», the invitation, the host menu) over its map. Give it the round's one menu button (`collapsed` on `HostMenu`).
2. Add a keyboard action to place a pin on the live guess map and announce the full-screen map as a named dialog.
3. The player list and the timer use sizes below the 14 px minimum of `DESIGN.md` (statuses 0.75rem, the timer caption 0.78rem). Raise them together with the lobby captions above.
4. The round's components break at different widths (599, 899 and 1279px here; 600 and 700px elsewhere). Agree on one set and name it in `DESIGN.md`.

**Why:** The round screen was cleared and got its shutter; these are the remaining findings of the same review and of its two outside readings.

**Context:** Design review of 2026-12-13 (branch `design/round-screen`). The results entrance has no motion yet either: a fade of the whole screen would make the contrast check of the browser tests read half-transparent text.

**Effort:** M
**Priority:** P3

### A stunt pressed during an emotion drops the raised arm in about 0.1 s

**What:** Let the arms of an emotion ease out over the 240 ms cross-fade when a stunt, a split, a squat dance or boxing starts during it.

**Why:** Press «Wave» and then «Jump»: the waving arm falls to the pose of the stunt in about a tenth of a second, a visible snap next to every other transition of the lobby figures.

**Context:** `sampleMotion` in `web/src/lib/orbit/timeline.ts` adds the fading emotion as a layer, but a stunt or a loop that leaves the standing stance is mixed at full weight (`composePose` in `web/src/lib/orbit/choreography.ts`), so it covers that layer at once and only the joint smoothing of the animator (about 100 ms) softens the change. Measured on 2026-12-04: the largest wrist step per frame is 0.45 against 0.05 inside a wave; an emotion after an emotion steps 0.11. Thinning the stunt by a weight is not the fix: it would also thin the wind-up of a jump. Found by the pre-landing review of PR #44; the owner chose to release 0.5.0 without it.

**Effort:** S
**Priority:** P3

## Deferred on 2026-11-23

The owner put these aside to build the Detective play style first. It shipped in 0.3.3, and the Detective items below are its follow-ups.

### Fake-mode time scale for E2E rounds

**What:** Let `--fake` runs shorten the round intro (6.8 s) and the countdown (3 s), for example through the `timing` option the unit tests already pass to `createInitialRoomState`.

**Why:** Every round an E2E test plays waits about 10 s of fixed wall time; long match tests spend most of their time there.

**Context:** `shared/round-timing.ts`, `RoomState.timing` (`server/engine/types.ts`), `StartGeoServerDeps.timing` (`server/cli/start.ts`). The audio E2E tests check what plays during the intro and countdown, so they need the real lengths or must read the scaled ones. Revisit if the three E2E shards in CI stay above 7 minutes.

**Effort:** S
**Priority:** P3

### Long move: replies and error statuses

**What:** Three follow-ups of the long move (v0.3.2).

- A walk that stops at a sharp, tight bend replies that the road ends, although it goes on. A walk that runs out of search time replies that the road is too winding. Both replies should say what really happened.
- A Street View metadata reply with an error status (for example `OVER_QUERY_LIMIT`) is read as "no panorama here". It should surface as an error.
- `DESIGN.md` shows step titles without the " · N m" suffix of a long move.

**Context:** `server/bots/road-walk.ts`, `moveReplyText` in `server/bots/runner-handlers.ts`, the limits listed in `docs/bot-tools.md`.

**Effort:** S
**Priority:** P2

### Token usage of `agy` in long rounds

**What:** Read the usage counters of a long `agy` session correctly. In a 110-second Detective round the eyes on `agy` reported `input_tokens` 63 803, `cache_read_tokens` 452 978 and `total_tokens` 65 161. The parser expects the cache reads to be part of the input, as in a one-turn session, refuses the record as `invalid`, and the badge showed the Russian equivalent of «N/A».

**Why:** Every `agy` bot that runs more than a few turns, Intuit or Detective, shows no tokens and no price. Whether `input_tokens` is the uncached input of all turns or the context of the last turn is not known, so the right sum cannot be guessed from one record.

**Context:** `normalize` in `server/bots/usage.ts`, the `harness_usage` records in the daily log, the `agy` headless docs. Needs a few `agy` sessions of known length to settle the meaning.

**Effort:** S
**Priority:** P2

### Detective: notes from the pre-landing review

**What:** Small items the review of PR #26 found below the blocking floor. None of them breaks a round.

- Text inside «…» and answers to text requests are never masked, so a place name can reach the brain inside quotes (`server/bots/detective/guard.ts`). The guard also misses names written with mixed alphabets or in scripts it has no list for.
- The prompts state timings by hand. The original Russian brain prompt said “up to 30 s” even with a drive. Both English prompts now allow 45 s with a drive. Keep them in sync with `server/bots/detective/broker.ts` when tuning the deadlines.
- A journal correction is counted as used when a later check refuses the same `ask` (`server/bots/detective/brain.ts`).
- The bot shows as finished up to 8 s after its brain exits, while the eyes are still reporting tokens (`server/bots/detective/monitor.ts`).
- `settledIds` and `movesAtDelivery` grow by one entry per request (`server/bots/detective/state.ts`); a round has a few dozen at most.
- Calls are serialized per role, so a `final_guess` sent in parallel with a waiting `ask` would queue behind it (`server/bots/detective/session.ts`). No CLI in use sends parallel calls.
- One integration test waits a fixed 700 ms before checking that no second finish event came (`test/detective.integration.test.ts`).
- A drive request has no direct broker test for a timeout, the eyes going down, the session closing or a late answer (`server/bots/detective/broker.ts`); the same paths are tested for the other request kinds.

**Why:** Recorded so they are not lost; each is a short fix or a prompt edit.

**Effort:** S
**Priority:** P3

### Detective: notes from the outside review

**What:** Items the outside voices and the adversarial passes of the PR #26 review raised below the blocking floor. The owner chose to record them, not fix them in that PR.

- The `agy` file guard is checked only when the brain first calls a game tool, and a missing record only marks the round «Vision isolation unconfirmed»; the round goes on and the guess counts. The eyes process has no such check. A fail-closed option would refuse the brain's guess (or stop it) when the record is missing. The owner kept the warning for now (`server/bots/detective/isolation.ts`, `server/bots/adapters/agy.ts`).
- With a `codex` brain and `agy` eyes, the frames are files in the eyes' directory. The brain runs read-only and without a shell, but its image viewer may still be on, nothing confirms it cannot open those files, and the round is not marked. Check with `bun run test:harness --detective --only codex --eyes agy`, then turn the viewer off or refuse the pair (`server/bots/adapters/codex.ts`, `server/bots/detective/isolation.ts`).
- An `agy` model whose name ends in an effort (`…-medium`) fixes its own, so the eyes' effort («Eyes effort», low by default) is dropped and both the round and «Test vision» run at that model's effort. Pick the variant with the chosen effort or refuse the pair, also when the eyes inherit the brain's model (`server/bots/detective/run.ts`, `server/bots/adapters/agy.ts`).
- The Russian guard exempted place names next to script nouns even across punctuation (translated examples: “Flag of Japan; Latin letters”, “Japan writing”, “sign in Tokyo letters”). The English guard limits the exception to demonyms, as in “Georgian script”, separated by whitespace or hyphens (`scriptNeighbor` in `server/bots/detective/guard.ts`).
- The old guard missed Latin city names and split words at diacritics. The English guard folds accents and includes “Tokyo” and “Zürich”. Review foreign spellings such as “Japón” and ordinary words that double as place names; a refused `ask` costs the brain time.
- A saved Detective whose eyes CLI is missing is disabled at startup and on any slot edit, although in a round under 90 seconds it would play Intuit with the brain alone. Startup and slot edits should use the round-aware check that the round engine uses (`server/cli/start-runtime.ts`, `server/engine/bot-slot-patch.ts`).
- Each repeated `observe` renders four new frames that no journal step references; enough repeats can push other frames out of the thumbnail cache. The panoramas themselves are cached, so no Google request is repeated (`server/bots/detective/eyes.ts`, `server/http/thumbs.ts`).
- When the round deadline finalizes a bot that is waiting for its eyes to exit, the other players do not hear its confirmation cue: `completion.confirmedIds` is built from the state before the finalization (`server/engine/results.ts`).
- A broken tag inside an inactive `{{#if}}` branch of a prompt file is dropped without an error and shows up only when the bot moves to a harness with the other delivery mode. Check the whole file before choosing branches (`server/bots/prompt-files.ts`).
- `bun run test:harness --detective` passes when the eyes filed no report and no request was answered, and passes with no harness installed. It should require a report and one answered request, and fail when there is nothing to run (`scripts/test-harness-detective.ts`, `scripts/test-harness.ts`).
- When the engine throws while it records the bot's finish, the cleanup of the bot (its tokens, handle and work directory) is skipped until the engine stops the bot. Run it in a `finally` (`onBrainExit` in `server/bots/detective/monitor.ts`).
- A brain that exits cleanly after a checkpoint (an `ask` with `current_guess`, or a refused `final_guess`) is reported as «Finished turn», although its guess was not final. The checkpoint is scored as the fallback guess either way; confirm the label is what the owner wants (`brainOutcome` in `server/bots/detective/monitor.ts`).
- The eyes' model is checked only for length, not against the harness's model list; the brain's model has the same gap (`server/engine/bot-slot-patch.ts`).

**Why:** Recorded so they are not lost. The first item is a decision the owner may revisit; the rest are short fixes.

**Effort:** M
**Priority:** P2

### Detective: result card and settings layout

**What:** Five design notes from the outside review of PR #26.

- «frame N» in the report and in the answers is plain text. It should open that frame, or say that the frame is missing.
- In a round under 90 seconds the saved style «Detective» stays highlighted and its eyes settings stay editable, while the style that will play is a note below the help text. Show «In this match: Intuit» next to the selector, with a way to the round length setting.
- «Request N» headings do not say what the request was about. Add a short topic and keep the number and the control check label.
- The brain's harness and model sit above the style choice, the eyes inside it, and the brain's effort lower down as «Brain effort». Group the two roles under the style choice.
- The token badge shows a count while only one process has reported; the missing one appears as «N/A» only in the tooltip. Mark the badge as partial until both have reported. The price already stays unknown until then.

**Why:** Players check the clues behind a guess through the frames, and the host needs to see which style will play.

**Context:** `web/src/components/StepReport.svelte`, `StepExchange.svelte`, `StepFrames.svelte`, `BotPlayStyle.svelte`, `JournalStep.svelte`, `web/src/lib/journal-format.ts`, `BotSlotEditor.svelte`, `BotAccounting.svelte`.

**Effort:** M
**Priority:** P3

### Detective in `eval:bots`

**What:** Let `bun run eval:bots` measure a Detective configuration (a `--style detective` flag, two processes per round, usage summed by role).

**Why:** The eval tool launches one Intuit process per round, so the two styles cannot be compared on the photo set yet. The numbers from the spike (PR #24) were measured by throwaway code.

**Context:** `scripts/eval-bots.ts`, `scripts/eval-bots/`, `server/bots/detective/launch.ts`. The current set has no movement, so a drive cannot be measured on it (see the roads set below).

**Effort:** M
**Priority:** P2

### Roads and rural places in the eval set

**What:** A second eval set of about 30 open road and village panoramas from Panoramax (no key, CC BY-SA), with neighbouring panoramas so that bots can move.

**Why:** The current 28 spots are mostly streets with readable text, movement is off on them, and 24 of them have no real compass heading, so the driving-side and sun hints and the long move cannot be measured there.

**Context:** Proposed on 2026-11-22: at least 10 left-hand-traffic spots and 10 in the southern hemisphere, spots drawn by lot inside a region, rejection rules written before the draw, compass computed from the sun position (the Panoramax compass field was off by 36 to 93 degrees on 3 of 7 samples). Two neighbours each way make about 110 MB; a long move needs many more panoramas per spot, and that size is not worked out. Africa and Central Asia need a Mapillary key from the owner. Wikimedia Commons refused downloads without a contact in the request header and is not needed.

**Effort:** M
**Priority:** P2
**Depends on:** the owner's go-ahead; a paid run on the set needs a separate approval

### Paid eval runs that wait for approval

**What:** None of these runs without the owner's approval.

- Both play styles on the new road set: 30 spots, 3 repeats, 2 bots, 180 rounds plus judges.
- Stage 1 again at concurrency 2 (about 170 rounds): the plan asked for at most two rounds at once and the runs used three. The slowest final guess took 22.5 s of 60, so the result is not in doubt.
- The spike 3 follow-up that spends the brain's unused time on finding text (84 rounds). The run on the new set replaces it.

**Priority:** P3

### Release tooling

**What:** Two optional settings.

- `.gstack/ship-policy.json` with `"bump": "patch"`, so that `/ship` stops offering minor and major versions. The rule itself is in `CLAUDE.md`.
- The gstack credential scan before a push: gstack installs its hook into the git directory, and this repository uses `.githooks` through `core.hooksPath`, so nothing was installed. It needs a line in `.githooks/pre-push`.

**Effort:** S
**Priority:** P3

## Completed

### Idempotent bot tool calls through bridge operation IDs

**What:** The MCP bridge stamps each tool call with an operation ID; the server answers a repeated ID with the stored result instead of running the action again.

**Why:** A bridge retry after a network blip can today charge a second paid turn or write a second checkpoint. The step journal dedupes identical writes, but not a repeated camera action.

**Context:** Raised in the eng review of the bot step journal (2026-11-20). `server/bots/queue.ts` serializes calls; the operation ID would be checked before the turn is charged. Until then the bridge transport error (`GEO_BOT_BRIDGE_UNREACHABLE`) tells the model to repeat a free call only once and never to repeat a paid `look` or `move` (v0.3.1). Tracked as GitHub issue #23.

**Effort:** S
**Priority:** P3

**Completed:** v0.7.3 (2026-12-21)

**Delivery:** The original proposal above changed in two ways. Only `look` and `move` use IDs, and the MCP caller supplies `operation_id`, not the bridge. While the camera is available, an exact retry shares the original request or returns its result. New actions and corrections require new IDs. See [paid calls over MCP](docs/bot-tools.md#paid-calls-over-mcp).

### Detective: first rounds with a real model

The owner played Detective rounds with a real model and is satisfied with how they went. The timings written by hand in the prompts stay open under "Detective: notes from the pre-landing review".

**Completed:** 2026-12-13

### Match history screen

Past matches, round replays and averages for people and AI opponents are in «Statistics». The all-time wins table is tracked in issue #69.

**Completed:** v0.4.6 (2026-11-30)

### Spike reports of PR #24

The owner closed PR #24 without merging it on 2026-12-07. The reports of Detective spikes 1 to 3 stay in that pull request.

### Guess trails on replay maps

The final and statistics replays can show the viewer's own pin changes and AI checkpoints alongside the existing final pins. Other human draft pins stay private.

**Completed:** v0.5.8 (2026-12-08)

### Flaky tests in CI

**What:** Fix the tests that failed from time to time on unchanged code, before E2E and unit tests run in parallel with `retries: 0`.

**Done (2026-11-28):** the spawn test already waited for the pid on `main`. `audio.spec.ts` (GitHub issue #21) read `ended` at the start of a render quantum and expected the next track exactly one loop later; it now allows one quantum and a whole number of loops. The AI tabs test compares settled frames over two viewports. The avatar drag test waits until every drag packet has reached the server before it pauses delivery. The rapid-click test no longer counts receipts or times their spread. `restart()` in `web/tests/helpers.ts` retries a port another worker took.

**Follow-up (2026-12-12):** the playlist test of issue #21 failed once more, on another check: the mute click came after the queued track had started. Since PR #60 the test clicks while a track is queued.

### Sounds

**What:** Short sounds: the 3-2-1 countdown, the last 10 seconds, markers appearing, victory.

**Why:** Sound strengthens the feeling of a match, especially when everyone is in a voice chat.

**Context:** The first-version plan has only visual animation (section 8 of `PLAN.md`). Needed: a set of free sounds, a volume toggle in the interface, handling of browsers blocking audio until the first click. Start with the results screen.

**Effort:** S
**Priority:** P3
**Depends on:** milestone M4

**Completed:** v0.2.2 (2026-11-19)

**Delivery:** Original CC0 event sounds, a Suspense lobby loop and a continuous seven-track gameplay queue, with independent profile-owned volume and mute controls, reset, gesture activation and hidden/disconnected-tab silence. The timer warning covers the final 15 seconds. See [the audio reference](docs/audio.md).
