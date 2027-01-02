# Changelog

Notable changes to this locally run application are recorded here. Releases are identified by Git tags.

## [0.7.48] - 2027-01-01

### Fixed

- **Saved AI opponents (#197)** In account rooms, each host’s AI list now survives room closure and server restarts. Changes save immediately without playing a match. **Before upgrading**, record room-only settings while the old room is still open. Closing it or restarting the old server deletes those temporary files. Reapply the changes after the [upgrade](docs/rooms-migration.md).

## [0.7.47] - 2027-01-01

### Changed

- **Interface language (#106)** The game now opens in English by default. You can switch to Russian before signing in or in settings outside active play. Your browser remembers your choice and normally reloads the page. One-time sign-up, invite and password-reset forms switch languages in memory and reload only after successful sign-in or enrollment, without restoring the URL fragment.
- **Country statistics** Older rounds with recognized Russian country names now count alongside new rounds for the same country, including in the lists of countries you confuse. Past match journals keep their original text.

### Added

- **AI reply language** Hosts can choose from 19 languages in the lobby, independently of each player’s interface. Replies default to English. Changes take effect the next time bots launch. The Detective’s visual reports stay in English.

## [0.7.46] - 2027-01-01

### Changed

- **Lobby readiness** Guests can mark themselves ready or cancel from either button: above their character or below the match settings. Hosts can start with unready guests after confirming the list, but must confirm again if another guest withdraws readiness.

## [0.7.45] - 2027-01-01

### Added

- **Practice in «Дежавю»** Hosts can open «Фильтры истории» to choose from five adjustable presets or combine filters, such as places last seen at least 30 days ago where you missed by over 500 km. The time since the last visit applies to everyone. For the other filters, choose whether at least one player, a strict majority or everyone must meet all the conditions. The lobby shows how many shared panoramas qualify. Ghost is unchanged.

## [0.7.44] - 2026-12-25

### Changed

- **Logs are kept** The server no longer deletes log files and crash reports older than 14 days. They stay in the data folder until you remove them, and the diagnostics notice says so. Storage snapshots include the dated logs, so they grow over time.

## [0.7.43] - 2026-12-25

### Changed

- **More shared panoramas in «Дежавю»** A panorama now counts once everyone in the lobby has been in it, whichever way each of you faced. The same opening view is still required when NMPZ or Blink is among the selected camera modes. Games played before 0.7.39 count too, as long as the server logs still name their panoramas. When there aren’t enough, the lobby says what helps: play an ordinary match with the same group, choose fewer rounds or change the region.

## [0.7.42] - 2026-12-25

### Changed

- **Ready button in the lobby (#180)** The **«Я готов»** button is now much larger, no longer moves when you press it and turns green once the server confirms you’re ready. If you’re the last of several guests to confirm, the lobby says **«Все ждут вас»** and a **«Вы не готовы»** bubble appears above your character; press either the button or the bubble. Each guest’s status now shows beside their character. If confirming fails, the lobby tells you to try again.

## [0.7.41] - 2026-12-24

### Added

- **«Призрачное дежавю» (#178)** Race your past self or an offline friend against the same clock. Ghosts replay real guesses under matching camera rules. With push on, a ghost can hurry you, and you can make it miss. The match stays in history but never counts toward official wins.

## [0.7.40] - 2026-12-24

### Added

- **«Дежавю» (#176)** Revisit opening views you’ve seen before, solo or with players who saw them in other games. Try a different camera mode, then compare your latest previous pin with today’s at the reveal. The comparison stays with the replay. If the shared panoramas run out, the match ends without a winner.

## [0.7.39] - 2026-12-24

### Added

- **Private match history** The server now records which human players’ browsers displayed the opening panorama, even when they placed no pin. It saves the starting view and answer timing as metadata, not images. This lays the groundwork for Déjà Vu (#176) and ghost opponents (#178). Neither is playable yet.

## [0.7.38] - 2026-12-24

### Changed

- **AI journals (#172)** Compare bots’ explanations for the same round without leaving the results table. Switch tabs in **«Рассуждения ИИ»** and each bot keeps its reading position and expanded steps until you close the dialog. On the final screen and in past games, select a bot’s round score to read its journal without jumping to the replay.

## [0.7.37] - 2026-12-24

### Fixed

- **Round timer (#173)** In **«Последний выживший»**, only players and bots still competing for the win can shorten the timer by confirming a guess. If you join late, return after forfeiting or get knocked out, your guesses still earn points without cutting into the survivors’ time.

## [0.7.36] - 2026-12-24

### Changed

- **Round results** Compare more players at a glance on desktop. Each row shows the player’s score as a percentage of the round’s maximum alongside their points. In **«Последний выживший»**, you can see how much health each player lost and how much they have left in the same row.

## [0.7.35] - 2026-12-24

### Added

- **Match goals (#70)** Open **«Настройки партии» → «Условие победы»** to play to a points target or compete to be the last survivor. In **«Последний выживший»**, the gap to the best surviving player each round costs you health. You can keep guessing for points after a knockout. [See the rules and suggested settings](README.md#match-goals).

## [0.7.34] - 2026-12-24

### Changed

- **Account sessions (#161)** Stay signed in across server restarts and updates. Each device has its own 90-day inactivity window. Account settings let you sign out here or on all devices. The first upgrade requires a fresh sign-in. Operators should read the [rollback instructions](docs/rooms-migration.md#upgrading-and-rolling-back-player-access) before switching versions.
- **Browser diagnostics (#163)** Both launchers now require a one-time acknowledgement per profile instead of a browser switch. Read **«Подробнее»** before entry or **«Диагностика»** in settings. Reports go to the game server after you join a room. Creating a room does not grant access to reports.
- **Personal statistics (#157)** Completed games now appear by default. Switch to unfinished games or both, or exclude individual games from **«Прошлые игры»** and restore them from **«Исключённые»**. Your choices do not affect other players, lobby trophies or the win table.

## [0.7.33] - 2026-12-23

### Fixed

- **Country bonus (#166)** Misses no longer show a grey **+0** flag. Correct guesses now show **+0** when the cap or rounding leaves no extra points, and the tooltip explains why. Past games show **+0** only when the saved results confirm an eligible hit and a zero award. Scores and saved history are unchanged.

## [0.7.32] - 2026-12-23

### Changed

- **Flag previews** Enlarged flags now close immediately when you scroll, including in the country scores on the Statistics overview. One click or tap on another flag now switches the preview, even if both flags represent the same country.

## [0.7.31] - 2026-12-23

### Fixed

- **Lobby** With two characters on stage, the other character stands to your right, facing you. Groups of four and six now use staggered rows so nobody stands directly behind you.
- **Flag previews** Scrolling is smoother with an enlarged flag open. The cursor now shows a pointing hand over both the flag and its preview.

## [0.7.30] - 2026-12-23

### Added

- **Flag previews** Click or tap a country or territory flag to enlarge it in place without selecting a region or opening a replay. Click or tap anywhere or press Escape to close it.

### Changed

- **Lobby** See seven characters together on one page, even on a narrow phone. You stay front and center when you switch pages.

## [0.7.29] - 2026-12-23

### Added

- **Mixed matches** See which panorama mode you played in each round in «Очки по раундам» and on the review map, both at the finish and in «Статистика». Blink labels include the saved viewing time and camera setting.

### Fixed

- **Room links** If a linked room no longer exists, you stay signed in and can use the room list. Close the notice with × or let it disappear after 10 seconds.
- **Blink** When the image disappears, the compass holds the last direction you saw so you can line up roads on the map.

## [0.7.28] - 2026-12-23

### Added

- **Statistics** «Таблица побед» now shows each saved bot separately by default. Switch to «По моделям» to compare models as before. In either view, check «Только с другими людьми» to count only matches you played with at least one other person.

## [0.7.27] - 2026-12-23

### Added

- **Statistics** Open «Статистика» → «Таблица побед» to compare wins, games and win rates for players and AI models across your saved matches. Lobby trophies still show the last six hours.

### Fixed

- **Country borders** On land and place maps, new rounds now use the final panorama’s country when the detailed country bonus boundaries identify a single country on land. Saved scores and the rules for guesses on water are unchanged.

## [0.7.26] - 2026-12-23

### Changed

- **Lobby** Only AI opponents selected for the match appear alongside players on stage. Hosts now use a single menu, «Список ИИ», to add, edit, disable or re-enable opponents.

## [0.7.25] - 2026-12-23

### Fixed

- **API opponents** Vision checks and gameplay now accept room-specific game URLs. Previously, the API client rejected these URLs before sending a request to the AI provider.
- **Vision checks** «Проверить зрение» now distinguishes game connection and image problems from provider errors and missing model tool calls without exposing raw responses. Retry later after a rate limit, or choose a model that supports tool calls if it skips `observe` or `final_guess`.

## [0.7.24] - 2026-12-23

### Added

- **API opponents** Hosts can [connect OpenRouter or ai-proxy2](README.md#api-opponents) and play against an «Интуит» without installing an AI CLI. The default list offers free OpenRouter models and explicit Arena routes. Other models require operator approval. Choose a model in «Список ИИ» and run «Проверить зрение» to confirm it can read an image and call game tools before it plays.

## [0.7.23] - 2026-12-23

### Changed

- **Larger matches** Play solo against 11 AI opponents or bring eight people and four AI opponents. All rooms share the server’s limit of 11 active opponents. If a friend joins a full lobby, switch off an opponent before starting.
- **Saved opponents** Keep up to 12 opponents in «Список ИИ». Only active opponents take seats. When the match is full, new opponents start switched off.

### Added

- **Host load** Compare [MCP bridge discovery times and memory use](https://github.com/mikhailsal/geoaissr/actions/runs/51165447246/job/158021392872) for Intuits and Detectives. The synthetic benchmark runs only on Linux in GitHub Actions, not locally.

## [0.7.22] - 2026-12-22

### Added

- **AI opponents** Hosts can open «Список ИИ» in the lobby to see every opponent’s model and vision status, add or remove opponents and choose who plays. The list explains when all three saved slots are full, including opponents switched off for the match.
- **Copy an opponent** Try another play style or effort level without changing the original. A copy starts switched off with a new color, no wins and no vision check result. Automatic names still follow the model. Custom names get a numbered suffix.

## [0.7.21] - 2026-12-22

### Added

- **Player diagnostics** Hosts can run `bun run telemetry` to compare browser settings, avatar rendering, frame rates and errors by player in recent game logs. Use `--logs-dir <path>` to read another log directory.
- **Privacy** Reporting starts by default when you join. The host stores reports locally. Cleanup targets log files older than 14 days only after successful game history recovery, so files may stay longer. You can turn reporting off in your browser. The game still sends Google Maps error codes.

## [0.7.20] - 2026-12-22

### Changed

- **Maintenance** Quota and bot spending popovers open and close the same way with a mouse, keyboard or touchscreen. Their appearance and the game rules are unchanged.

## [0.7.19] - 2026-12-22

### Added

- **Blink** Hosts can now choose NMPZ alongside Moving and No Move. Players see one fixed frame until the timer runs out, then guess from memory. To alternate Blink with regular NMPZ rounds, select both modes in the cycle.

## [0.7.18] - 2026-12-22

### Changed

- **Maintenance** Five test setups now use independent copies of the same quota data. Game behavior is unchanged.

## [0.7.17] - 2026-12-22

### Changed

- **Maintenance:** View tests now share room setup code but create a fresh room for each scenario. Game behavior is unchanged.

## [0.7.16] - 2026-12-22

### Changed

- **Maintenance:** The city dataset generator and the game server now use the same bounding box calculation. The dataset was not regenerated.

## [0.7.15] - 2026-12-22

### Changed

- **Maintenance:** Removed unused code and a redundant direct dependency. Tests now exercise dataset loading, guess scoring and tunnel readiness directly.

## [0.7.14] - 2026-12-22

### Fixed

- **New invitations stay visible** when an earlier session check or room join finishes late in the same tab.
- **Server startup no longer waits indefinitely** for a bot CLI to report its version. Startup continues after the check times out.

## [0.7.13] - 2026-12-22

### Changed

- **Browsers that support gzip can download smaller scripts and stylesheets** from the game server, including the avatar worker. The original files remain available for browsers that need them.

## [0.7.12] - 2026-12-22

### Fixed

- **Final results open with the winners in view** even after you scroll down the round results. Keyboard focus moves to the top of the final results, and later score updates leave your scroll position alone.
- **Hidden map size controls no longer intercept clicks.** Hover over the map or use the keyboard to reveal them. On touchscreens, they stay visible.

## [0.7.11] - 2026-12-22

### Changed

- **CI balances Playwright files across the existing three jobs** using observed test durations. CI and GitHub Pages jobs now have timeouts. Individual test deadlines and retry settings are unchanged.

## [0.7.10] - 2026-12-22

### Fixed

- **Bots and tunnels no longer keep running after a failed launch** if the server can’t save their process details. Shutdown also finishes if the server can’t remove those records.

## [0.7.9] - 2026-12-22

### Fixed

- **Leaving a room or signing out now discards queued room actions** that haven’t started yet. Saves already in progress can still finish.

## [0.7.8] - 2026-12-21

### Fixed

- Room controls no longer flash while the lobby loads. If the connection stalls, players can retry or return to the room list.

## [0.7.7] - 2026-12-21

### Added

- **Mix camera modes across rounds.** Play the selected modes in order or shuffle them once per cycle.
- Hosts can turn off movement in Blink rounds independently of the other modes.
- Mixed-mode games now have their own statistics, separate from single-mode games.

## [0.7.6] - 2026-12-21

### Fixed

- **Lobby avatars clap palm to palm** instead of striking the backs of their hands together.
- Both thumbs point up for GG, hands face the belly during laughter, and palms turn inward for kick guards and flip landings.
- Avatars touch knuckles before putting on boxing gloves and keep their thumbs up on straight punches and squat reaches.

## [0.7.5] - 2026-12-21

### Fixed

- **Lobby avatars rest their free hand by their side** with the palm facing the thigh instead of holding it out toward the viewer.

## [0.7.4] - 2026-12-21

### Fixed

- **See when a country bonus earned no points.** Round results, match results and history now show +0 for eligible guesses by people and AI opponents.
- **Lobby avatars have correctly placed thumbs and clearer fingers** at rest and when waving. Long hair no longer leaves bright patches beside a full beard.

## [0.7.3] - 2026-12-21

### Fixed

- **End a match when the timer runs out without losing the round.** The game collects last-second pins and counts the round in the final scores and match history.
- **Create or rejoin a room without seeing the registration form flash.** The loading screen stays up until the room is ready and offers a retry if reconnection fails.
- **See how long results stay on screen.** The lobby now distinguishes a five-second pause from a pause that lasts until the host resumes play.
- **Bots can recover a lost camera reply without spending another turn.** If the entire MCP reply goes missing, the bot can repeat the same `look` or `move` with its original `operation_id` and all arguments unchanged while the camera is available. [New actions and corrections need a fresh ID](docs/bot-tools.md#paid-calls-over-mcp).

## [0.7.2] - 2026-12-21

### Changed

- **Check for active matches before restarting the server.** Anyone can read the running version and the totals for open rooms, active matches and people online at [`/healthz`](README.md#public-server-status). A match stays active even if everyone disconnects. Room and player details still require sign-in.

## [0.7.1] - 2026-12-20

### Changed

- **Ponchos take less CPU time to animate in the lobby.** The fabric keeps the same shape and shading as your character breathes and gestures.

## [0.7.0] - 2026-12-20

### Added

- **Explore past games in Statistics.** Switch between matches, follow each player's position round by round and select a round to revisit the map and guesses. Open a bot’s score to see any saved AI notes. The map and standings appear side by side on desktop.
- **Choose how many games to compare.** Switch between opponents and chart points, distance or correct countries over recent games or your full history. Expand the country comparison to see where you gained or lost points.
- **See how close everyone came to a perfect score.** Round and match results show each player's percentage and the combined percentage. Grey marks unearned points. New matches save the country bonus limit. For older matches, the game labels estimated percentages.

### Changed

- **Find your room and return to play.** The room list highlights your seat and suggests your last room name or a name based on your profile. Use the shared header to open your account, change your name and color between games or click the version to see the frame rate.
- **Read round points and running totals together.** The score table shows the round score above the total and position. Flags mark country bonuses, and the column headings show round growth. If you finish first in a live match, confetti falls over your character when motion is enabled.
- **Hosts can keep a compatible rollback option.** Before testing this version on a shared server, follow the [storage guide](docs/rooms-migration.md) and verify that the rollback build preserves the new country bonus settings.

### Fixed

- **AI players now earn the same country bonus as humans** for identical guesses in new games. Earlier results keep the scores awarded at the time.
- **Statistics use the player's saved appearance** when available. Opening a past match keeps the header and navigation in view.

## [0.6.12] - 2026-12-19

### Added

- **Blink gives players a brief look at a moving panorama.** The host sets the viewing time, which defaults to 10 seconds. Players can place, move and confirm a pin from the start. When the panorama disappears, the map stays open for guesses from memory. The round timer and push rules still apply.

## [0.6.11] - 2026-12-19

### Fixed

- **Enter can no longer end a match through the full-screen map.** On narrow screens, opening the map moves keyboard focus away from the hidden «Завершить» button. Escape closes the map and returns focus to the previous control if it is still available.

## [0.6.10] - 2026-12-19

### Added

- **Hosts can try a new build on a private copy of their game.** The storage commands create and verify snapshots, isolate rehearsals and restore a snapshot to a separate pair of directories.
- **Players can keep their progress when a host returns to the stable build.** Before an experimental build can accept live players, it must prove that the stable build can recover new accounts, profile edits, permissions and match results. Incompatible writes fail before publication.

### Changed

- **Existing installations need a one-time setup before the next start.** Stop the server and follow the [storage guide](docs/rooms-migration.md) to back up and register both directories with `bun run storage -- init`. The server refuses incompatible data and retired directories.

### Fixed

- Browser map and panorama loads still count toward quota if the separate usage log rejects an entry. The player can start the round once the panorama loads.

## [0.6.9] - 2026-12-19

### Fixed

- **The poncho stays visible as an avatar turns or waves.** In the lobby and wardrobe preview, you can now see the inside of the cloth behind the arm, with the tassels attached to the hem.

## [0.6.8] - 2026-12-19

### Fixed

- Room controls no longer push the lobby or panorama below the bottom of the screen. Open «Комната» in the lobby or the top-right menu during a round to return to the room list, leave or close a room.

## [0.6.7] - 2026-12-19

### Added

- Hosts can choose Moving, No Moving, or NMPZ. NMPZ locks the Street View camera to the same angle for everyone. People see the same Street View tile detail at a resolution set by the smallest player viewport. The fixed frame scales to fit each window, with a JPEG fallback and a separate tile budget; bots receive one JPEG of the same view. A Detective’s eyes describe that still; its brain guesses from their report and follow-up descriptions.
- Match history can reopen a bot’s NMPZ view after its live thumbnail expires. Each NMPZ round uses Static API quota even when only humans play.
- Run `eval:bots` with `--nmpz` to test bots on one repeatable, compass-aligned image per round.

## [0.6.6] - 2026-12-18

### Fixed

- Round buttons and the map stay in place when you switch between replay rounds with and without recorded pin movements. The trail button now shows when there are no movements to display.

## [0.6.5] - 2026-12-18

### Fixed

- Monthly quota details now stay visible without shifting the match settings dialog when you hover, focus or tap a reading.

## [0.6.4] - 2026-12-18

### Added

- **Country flags.** The lobby, round intro, results, replays and statistics now show a flag before each country name. The game reserves space for the flag so the text stays in place while the image loads.

## [0.6.3] - 2026-12-18

### Fixed

- Replay and results maps no longer show the crosshair used to place a guess. You can still pan and zoom.

## [0.6.2] - 2026-12-18

### Added

- **Where do you beat the field?** Compare your accuracy with a specific player, the humans, the AI or everyone who answered the same rounds. See your strongest leads and deficits by country, plus the countries you mistake for one another.
- **Did moving your pin pay off?** Your lobby statistics compare the first and final guesses in rounds where you changed your answer. See how many times each won, how many tied and how many points you gained or lost overall. Open the biggest gain or loss to replay that round.

### Changed

- **Separate accuracy from the score.** The overview now shows distance points out of 5,000 and the median miss beside your average distance and points per round. Skips still cost points, but no longer count as wrong-country guesses. The overview tells you when older matches lack individual results.

## [0.6.1] - 2026-12-18

### Fixed

- **Get credit for coastal guesses.** A pin in a fjord, bay, strait or other water outside land polygons counts for the nearest country within 12 nautical miles (about 22 km), including in the country accuracy statistics. Previously saved matches keep their original scores and country hits.

## [0.6.0] - 2026-12-18

### Added

- **Run a game without the server owner.** In the new `--rooms` mode, the owner can grant hosting to an existing player. Each host manages their own room, timers and bots; signed-in players can browse all open rooms.
- **Keep your profile when switching to a password.** Use your personal code once to choose a login and password without losing your appearance or results. New players register by invitation. Browsers can save the login for next time.
- **Read your match history from the room directory.** You do not have to join a game to see your previous results. Returning to a live room preserves your seat.

### Changed

- Rooms share the server’s provider limits. The installation owner can confirm quota recovery for all rooms without giving ordinary hosts that permission. The existing single-room mode remains available without migrating profiles.

## [0.5.23] - 2026-12-17

### Fixed

- **Keep the game open while you wait for a guest link.** If Cloudflare takes longer than three minutes, you can enter locally. The server keeps checking the link, requests a replacement if needed and tells you when the link works or retries run out.
- **Use a custom game address that only has IPv6.** The server checks IPv6 records when it cannot find an IPv4 address. If a proxy starts slowly, the server keeps checking in the background after one minute.

## [0.5.22] - 2026-12-16

### Added

- **See whether moving your pin helped.** Results and replays tell you privately when an earlier pin would have earned more points. Your statistics show how your first and final pins compare and how often moving helped.
- **Play several rounds without waiting for the host.** Choose a brief automatic results screen or pause after each block for scores and replays. Players can still read each bot’s explanation during a block pause.
- **Say you’re ready in the lobby.** Guests can press «Готов». The host can start early after confirming who isn’t ready.

## [0.5.21] - 2026-12-15

### Changed

- **Return to the lobby when you’re done reading the results.** Each player leaves the final screen independently. In the lobby, the avatars of players still reading are translucent.
- **Decide before moving on without everyone.** Starting a match while someone is still reading, or advancing when not everyone is ready between rounds, requires a checkbox. Cancel has focus by default.

## [0.5.20] - 2026-12-14

### Added

- **Explore the answer after every round.** Open the panorama, Google Earth, a topographic map, or the vegetation layer without waiting for the match to end.

### Changed

- **Get to the replay map faster.** The final screen and Statistics share a two-row header on wide screens. The answer country stands out, and the selected round and guess trail controls remain visibly selected.

## [0.5.19] - 2026-12-14

### Fixed

- **Poncho sleeves stay outside the fabric.** The poncho now makes room for both arms at rest and folds under the sleeves during gestures. Its stripes follow the folds in the lobby and wardrobe preview.

## [0.5.18] - 2026-12-14

### Changed

- **Warm up the starting panorama under the shutter.** Street View looks around in steps before the countdown ends, then goes back to the starting view. A slow panorama never delays the round for the sweep, and the camera only takes player input once the shutter opens.

## [0.5.17] - 2026-12-14

### Changed

- **Start each round behind a shutter with a 3-2-1-0 count.** The panorama loads behind a closed shutter. The count shows 3, 2, 1 and 0, each on its own beep, and the shutter opens on the round-start sound. The guessing map takes no keys until the shutter starts to open.
- **Play a round on a clearer screen.** Sound, your profile, the invitation and the early end of the match sit behind one menu button, and Escape closes the topmost thing first. Google's Street View buttons no longer show through the guessing map. The map's size buttons appear when you hover over the map or focus it. On a narrow screen the player list shows avatars, with a green check on each player who has answered.

### Fixed

- **Hear the count from its first beep.** The count sound used to start up to a quarter of a second late, which cut its first beep short. It now starts on time.

## [0.5.16] - 2026-12-13

### Added

- **Explore where a round was played.** Select a round in the final or past-game replay to open its location in Google Earth, view contour lines in Mapy.com, or see a pin amid the forests and cropland on Esri's Sentinel-2 land cover map. The links sit alongside the Street View panorama.

## [0.5.15] - 2026-12-13

### Changed

- **Push changes without waiting for local lint.** GitHub runs the full quality check before changes can merge. The local hook still checks outgoing commits for private environment files and stops if it cannot complete the scan.

## [0.5.14] - 2026-12-13

### Added

- **Choose and pin the guessing map size.** On desktop, the map expands when you hover over it. Use the controls above the map to choose a small, medium, or large size, and pin any of them across rounds.

## [0.5.13] - 2026-12-12

### Changed

- **See the frame rate throughout a match.** Click the version on any game screen to toggle the page's frame rate. The lobby also shows the slowest moving avatar's frame rate.
- **Download audio directly from GitHub Pages.** Music and sound effects use the same published client build as the other static assets. If an audio file cannot load or decode from Pages, the browser uses the host's bundled copy.

## [0.5.12] - 2026-12-12

### Added

- **See at a glance whether the avatars stutter.** Click the version number in the lobby header to show two frame rates: that of the slowest moving figure and that of the page. The first number turns red when the figures stay well below the rate they could run at for three seconds. Click the version again to hide the numbers. They are off by default, and the browser remembers the choice.

## [0.5.11] - 2026-12-12

### Fixed

- **Lobby avatars move smoothly again on computers with a graphics card.** With several players in the lobby the figures could drop to a few frames per second and stutter while the rest of the page stayed fast. All figures are drawn on one shared canvas, and that canvas was resized for every figure of every frame whenever the figures differed in size. The canvas now takes one size per frame that fits every figure. In a lobby of four in Chrome on a virtual machine's graphics card the figures went from 4-8 to 51-59 frames per second.

## [0.5.10] - 2026-12-09

### Changed

- **Avatars are drawn by code that passes the same checks as the rest of the game.** The character rig moved from untyped JavaScript in `vendor/orbit-rig` to typed TypeScript modules in `web/src/lib/orbit/rig`. The folder's exemptions from linting, formatting, type checking and the size limits are gone, and no file or function of the rig is over a limit. Players see the same figures. Tests compare the geometry of 56 looks, which together wear every option of every slot twice, and of the robot head with what the old rig built.

### Removed

- **Rig code the game never ran.** The prototype's own animator, item preview, camera fit and random look picker are deleted. The game poses the figures with its own animator and takes the choices from its own catalog.

## [0.5.9] - 2026-12-09

### Fixed

- **Avatars load after an update without reinstalling packages.** The game now reads the character rig straight from `vendor/orbit-rig`. Before, it used the copy that `bun install` made, so after `git pull` without `bun install` the client was built with the old rig and the lobby stayed on «Загружаем персонажей».

### Added

- **See at start when the client is not the published one.** For a game shared through a tunnel or `--public-url`, `bun run start` now says in its banner when GitHub Pages does not have the client build it just made, or did not answer, and the host's machine serves the game files instead. On an up-to-date `main` without local changes that means the installed packages are older than the lockfile, and the notice names the fix: `git pull` and `bun install`. The server log records the build and its state as `client_build`.

## [0.5.8] - 2026-12-08

### Added

- **See how your guesses changed.** In the final round-by-round replay or «Прошлые игры» within «Статистика», choose «Показать ход догадок» to see how you moved your pin and compare it with the bots' guesses. The map shows how far the first and final pins were from the answer. Other players still see only your final pin in the replay. Older matches do not have human trails.

## [0.5.7] - 2026-12-08

### Added

- **Let players catch up late in the match.** The host can turn on «Рост очков к концу партии» in the lobby. From the chosen round (2 by default), each round is worth the chosen percent (5 by default, 1 to 100) more than the round before it, and the country bonus cap grows the same way. Bots' scores grow too. A growing round shows its total growth over round 1, for example «очки +10,3%», next to the round number, on its results and in the final replay.
- **See which past matches had growing scores.** The match history keeps the setting. The replay names the rule and tags each growing round, and «Прошлые игры» marks such a match «с ростом очков».

### Changed

- **Compare rounds fairly in statistics.** The averages, the strong and weak countries and the per-mode table leave the growth out, and the overview says when it did.
- **Keep the growth start inside the match.** A start past the last round moves to the last round, also when the host lowers the number of rounds, and the host sees a warning.

### Removed

- **Set match settings only in the lobby.** The start flags `--rounds`, `--map`, `--region`, `--duration` and `--no-move` are gone; they also overwrote the settings saved in the lobby. Starting with one of them stops with a message that points to the lobby.

## [0.5.6] - 2026-12-07

### Changed

- **Play only where Street View has official coverage.** Capitals, cities, airports and highland cities now keep each place by its own measured coverage, not its country's. Places whose streets have only user-uploaded photos are gone, most of them small island capitals. Covered places in thinly covered countries stay.
- **Find official panoramas hidden behind user uploads.** Rounds now look for Google's own panoramas first, so the Vatican and other places crowded with user photos can start rounds. User photos whose author names contain "Google" no longer pass as official.

### Added

- **Measure coverage place by place.** `bun run scan:places` reads Google's Street View coverage layer and checks each place of the point maps with the round's own lookups. It needs the Map Tiles API allowed on the server key (README).

## [0.5.5] - 2026-12-06

### Added

- **See when the lead changed.** Final results and past-game replays show the score after each round, `+` points earned in that round, and arrows for changes in place. Each replay round opens in order of cumulative score.
- **See the points awarded for guessing the right country.** A flag and the bonus amount appear in round results and replays when the multiplier adds points. Replays can recover the amount for older games with the saved details needed to calculate it.

### Changed

- **Find a player's guess on the map.** Selecting a human answer in a replay highlights their pin. Selecting an AI answer opens its explanation or journal.

## [0.5.4] - 2026-12-06

### Fixed

- **Move your pin until the round screen changes.** You can still adjust it after the clock reaches zero. The score uses your last point, even if it reaches the server while the results are being prepared.

## [0.5.3] - 2026-12-06

### Fixed

- **Keep Street View controls stable across rounds.** The game reuses the rotation and zoom controls across matches, reducing the resources it retains in a tab.

## [0.5.2] - 2026-12-05

### Changed

- **Open the final standings faster.** The results appear while the game saves the match to history. A bot's journal loads when you open its card.
- **Get back to the lobby faster.** The host's button is now «В лобби». Players can use the lobby controls as soon as it opens while their characters finish loading.

## [0.5.1] - 2026-12-05

### Changed

- **Get to the lobby faster through shared links.** The browser can load the client and avatar renderer from the project's GitHub Pages site. The game uses its bundled files when the matching build or a startup file is unavailable.

## [0.5.0] - 2026-12-04

### Added

- **Play ten new gestures on the lobby stage.** The strip under the stage now holds eighteen gestures in two sets of nine. The emotions gain «Аплодисменты» and «Бокс». The stunts are «Поворот на 360°», «Прыжок», «Сальто», «Вертушка», «Шпагат», «Танец», «Приседания», «Звёздочка» and «Вприсядку». A phone shows one set at a time, with a button that swaps the sets.

### Changed

- **Press a gesture again to keep it going.** An emotion holds longer, a stunt adds another repetition, and a split, a squat dance or a boxing bout stays in its rhythm instead of starting over. A different gesture pressed during a stunt starts when the figure is back on its feet. Turning a figure by hand stops a spin and leaves the rest of its performance alone. With reduced motion each gesture stays one still pose, shown in its turn.
- **Watch stunts that keep their footing.** Feet that carry the weight stay where they stand, every jump falls under the same gravity, and hands stay clear of the head and the body. A skirt lies over a raised thigh and spreads on the floor in a split. A boxer wears gloves, and a deep squat shows whole knees.

## [0.4.9] - 2026-12-02

### Fixed

- **See confetti for your own first place.** The final standings play the celebration for the player who finished first.
- **See that your click went through.** «К итогам», «В лобби» and «Готов» show progress immediately and block repeat clicks while waiting. A rejected or missing reply lets you try again.
- **Keep your place on the results map.** Other players marking themselves ready leave your zoom and map position intact.

## [0.4.8] - 2026-12-02

### Changed

- **Manage the room from the lobby stage.** Open a character's nameplate to view its wardrobe or profile. The host can add an AI opponent on the stage, open its settings from its nameplate, and free an offline guest's seat from that player's profile.
- **Keep the common lobby controls close.** The eight gestures are centered, and the sound controls share one panel. The settings button shows the map, region and match format next to «Начать». The player and AI counts sit at the bottom left, and the version appears by the logo.
- **Spot clickable controls by their cursor.** Enabled buttons, links and selectors use a pointing hand. Maps, panoramas and text fields keep their usual cursors.

### Fixed

- **Keep lobby animation smoother and controls usable on small screens.** Stage avatars stop animating while a dialog covers them, and the lobby keeps gestures, map choices and character controls within short viewports.

## [0.4.7] - 2026-11-30

### Added

- **See recent wins on the lobby stage.** Every performer now carries the same six-hour trophy count as the participants list, on a plate under the figure, so a strong run is visible before the match starts.
- **Replay the match on the final screen.** Below the standings matrix, «Разбор партии» walks through each played round with the results map, every pin, the panorama link and the AI cards, so the match can be reviewed while it is still fresh.

## [0.4.6] - 2026-11-30

### Added

- **Compare results from the lobby.** Open «Статистика» to see strong and weak countries, average scores and distances by mode, and country accuracy. Switch between your own results and those of people or AI opponents from your shared matches.
- **Replay past rounds.** Select a match, switch rounds, and use the map or player list to compare guesses. Read the saved AI journal and open available Street View frames on demand. The replay map works with local country outlines.
- **Review the history already on the server.** Older matches contribute their saved results. When local logs contain enough evidence, the app also recovers AI pins and journal text.

## [0.4.5] - 2026-11-29

### Added

- **Give players a bonus for guessing the country.** The host can turn on «Множитель за угаданную страну» in the lobby and adjust the multiplier and score cap. With the defaults of 1.3 and 4000, a correct-country guess worth 2000 points earns 2600. A guess already worth 4910 keeps all 4910 points. The bonus applies to human players.

## [0.4.4] - 2026-11-28

No change in the game. This release speeds up how changes are checked and merged.

### Changed

- Commits no longer run the quality checks: the pre-commit hook is gone. The pre-push hook runs `bun run check` and now also rejects a push whose outgoing commits contain a `.env` file, even one untracked in a later commit.
- `bun run check` runs its steps in parallel and keeps an eslint and prettier cache in `node_modules/.cache/`: a repeat run takes about 17 s instead of about 2 minutes. CI runs the checks without a cache.
- `bun run test` runs test files in parallel (about 15 s instead of 52 s). Tests that waited real timeouts (the unauthenticated socket timeout, the round intro and countdown, the late-pin grace) now take shorter ones from the test.
- CI runs the checks, the unit tests and three E2E shards as separate jobs. A new push to a pull request cancels the run of the previous push; every run on `main` completes.
- E2E tests run with 2 workers, locally and in each CI shard. The known flaky E2E tests are fixed, two E2E tests that replayed a whole match are folded into others, and the price format and the two-round standings sum are checked by unit tests.

## [0.4.3] - 2026-11-27

### Added

- Tell the host you are ready to go back to the lobby. The final screen now has «Готов» for every player except the host, who has «Ещё раз», and a line shows how many are ready. If the host presses «Ещё раз» while a connected player is not ready, a question names them («Дима ещё не нажал(а) «Готов». Точно возвращаемся в лобби?») with «В лобби» and «Отмена». A «Готов» pressed on the last round's results does not carry over to the final screen.
- Hear when someone is ready. Another player's «Готов» plays the same sound as a rival's answer, and your own plays the sound of a locked guess, on the results screen and on the final screen.
- See who is ready. A ready player gets a green «✓ готов» mark and a stripe beside their row in the round table, the «Рейтинг за игру» tab and the final table.

## [0.4.2] - 2026-11-26

### Added

- Tell the host you are ready for the next round. On the results screen every player except the host has a «Готов» button where the host has «Дальше», and a line shows how many are ready («Готовы: 1 из 3»).
- The host is asked before starting without someone. If «Дальше» is pressed while a connected player has not pressed «Готов», a question names them («Вася, Петя ещё не нажали «Готов». Точно запускаем?») with «Запускать» and «Отмена». The question closes by itself when the last player becomes ready. A player who has dropped off is not waited for.

### Fixed

- Escape closes an open dialog. Before, during a round and on the results and final screens the key went to the screen behind the dialog.

## [0.4.1] - 2026-11-26

### Added

- Find a region by typing. «Регион» in «Настройки партии» opens a list with a search field: type a few letters of a country or continent and pick it with the arrow keys and Enter. A letter typed on the closed button opens the list with that letter.
- A line under the map explains what «Глушь» and «Север» mean and how they differ from the other maps.
- Measure where the round search finds Street View with `bun run scan:coverage`. It rewrites `server/maps/coverage.data.json`; run `bun run build:map-availability` after it.

### Changed

- «Стандартная» and «Глушь» start rounds only in countries where the search finds Street View panoramas, and the region list offers only those countries: 103 for «Стандартная», 101 for «Глушь». Before, a match in a country without coverage (mainland China, Iran) spent its whole search on nothing and ended with an error. Countries with thin coverage, Pakistan among them, are off the list for now.
- «Аэропорты мира», «Столицы», «Города» and the other place maps leave out places in countries where the scan found next to no panoramas.
- The guess map shows Google's place icons (hospitals, parks, shops) and uses a crosshair cursor, so a pin is easier to aim.
- Sound keeps playing while the game's tab is in the background, so a player in another window still hears a rival's answer and the start of the round.
- The bots are told that every panorama is official Google Street View, so they stop guessing countries Google has not covered.

### Fixed

- A pin moved in the last second of a round counts. Before, a click as the timer reached zero could arrive after the round had closed, and the older pin was scored. The map now locks when the timer shows zero, and a guess sent after that keeps its point without ending the round early.
- The answer sound and the «ответил» tag of a bot appear when the bot gives its final answer, not when its process exits several seconds later.
- The compass strip moves smoothly while the view turns.
- A standard round no longer repeats a country while another country of the region has not been played.
- A short server error of the Street View lookup is tried again and no longer reads as "no panorama here".

## [0.4.0] - 2026-11-25

### Added

- Choose the map and the region separately in «Настройки партии». «Карта» is the pool of places a round starts in. «Регион» narrows any map to the whole world, a continent or one of 175 countries. A line under the map says what it holds, and the AI opponents are told the same.
- Play seven new maps: «Глушь» (random points by country area, mostly roads far from any town), «Города» (the dense built-up area of cities of 500 thousand people or more), «Мегаполисы» (cities of 5 million or more), «Столицы» (national capitals, every country equally likely), «Высокогорье» (cities of 100 thousand people or more above 2,000 m), «Север» (north of 60° N) and «Ретро» (panoramas shot before 2012, in the 28 countries where Google still serves enough of them).
- Play a whole match inside one country. The score is scaled to that country, so a guess 100 km off costs far more than in a world match.
- The lobby greys out a map that has no places in the chosen region and a region the chosen map does not reach, and says why. The countries a map reaches come first in the list. A match does not start on a combination with no places.
- Set the map and the region at start: `bun run start -- --map capitals --region europe`, or `--region country:FRA` for one country.
- See what a map gives before you play it. `bun run maps:sample -- --map cities --region europe` rolls live rounds and prints the share that start in a settlement, the lookups and the seconds per round. The lookups are free and need `GOOGLE_MAPS_SERVER_KEY`.
- Rebuild the place lists from open data with `bun run build:places` and `bun run build:cities`, and measure again where old panoramas are still found with `bun run scan:retro`. Run `bun run build:map-availability` after any of them.

### Changed

- «Стандартная» starts half of its rounds in a town or village and half at a random point of a country. Before, every round started at a random point, so most rounds were roads through empty land. That mix is now the «Глушь» map.
- «Аэропорты мира» moved from the «Регион» list to «Карта», so airports can be played inside a continent or a country.
- **Upgrade note:** `settings.json` and the lines of `matches.jsonl` are now version 2 and carry the map next to the region. Older files are upgraded when they are read, and a saved airports region becomes the airports map of the whole world. A build older than this one does not read a version 2 `settings.json`: it starts with the default settings and leaves the file as it is.

### Fixed

- The search for a round stops at once with `GEO_GOOGLE_UNREACHABLE` when three lookups in a row cannot reach Google. Before, it spent its whole attempt budget on a dead connection.

## [0.3.9] - 2026-11-25

### Added

- Hosts can enable round pushes, set how many seconds remain after a confirmed guess (1–60, default 15), and choose whether AI opponents can trigger them. The same deadline applies to bots still thinking. Players who have yet to answer hear the usual countdown.

## [0.3.8] - 2026-11-25

### Added

- Play on a new map, «Аэропорты мира (до 5 км)». Pick it in the lobby's «Регион» list, and every round starts within 5 km of an airport with scheduled flights: 3,270 large and medium airports in 233 countries and territories. A match does not repeat a country. The round is named after the airport's country, and the score uses the world scale.
- Rebuild the airport list with `bun run build:airports`. It downloads the OurAirports data, which is in the public domain, and writes `server/maps/airports.data.json`.

### Fixed

- `bun run check` no longer runs out of memory when the checkout holds agent worktrees in `.claude/worktrees`. ESLint, Prettier and git skip that folder.

## [0.3.7] - 2026-11-25

### Fixed

- Hosts can release a disconnected guest’s seat from the lobby participant list. Offline guest seats expire after a ten-minute reconnect window in the lobby. Match results and permanent profile codes are preserved.
- Profile and audio preference changes use bounded, asynchronous saves. Acknowledged changes persist across reconnects.
- Player and bot name inputs reject terminal control characters. The host’s round summary also escapes unsafe characters in previously saved names.

## [0.3.5] - 2026-11-24

### Changed

- Round results open on the scores for that round. Players can switch to «Рейтинг за игру» to see the cumulative standings, ranked by the same rules as the final results. Hosts can turn off «Показывать рейтинг между раундами» in the lobby to save the overall standings for the end of the game.

## [0.3.4] - 2026-11-24

### Changed

- See all six lobby avatars at a larger size on wide screens. Groups of four to six stand on staggered podiums, with your character front and center and the players behind visible between their neighbors.

## [0.3.3] - 2026-11-24

### Added

- Let a bot play as a Detective. Set «Стиль игры» to «Детектив» in the bot's settings, and the bot runs as two processes that talk only through the server. The eyes see the frames, describe them, copy signs letter for letter and can drive along the road. The brain never gets an image. It reads the eyes' scene report, asks for descriptions, text or a drive, and places the pin. The server refuses a request phrased as a question or one that names a country, a city or a people, hides place names the eyes write in their own words, and tells the brain how far from the start a frame was taken. A Detective runs on `claude`, `codex` and `agy` and needs a round of 90 seconds or more. Otherwise the slot plays Intuit in that round, and the lobby says why.
- Run the eyes of a Detective on another harness and model than the brain. «Глаза детектива» in the slot settings offers «как у мозга» or any available harness with its models. The brain and the eyes each have their own effort («Усилия мозга», «Усилия глаз»); the eyes default to low. «Проверить зрение» tests the eyes at their effort. A check passed before the eyes moved to another harness no longer counts, and the lobby does not start a match while the eyes' harness of an enabled Detective is missing. The participants list names the eyes' model, the token badge names the model of each process, and the price adds up each process at its own model. The price stays unknown until both processes have reported their tokens. On `agy` the eyes read their frames from files, the brain may not open any file, and a round whose brain guard left no record is marked «Изоляция зрения не подтверждена» on the result card.
- The lobby and the player list mark a Detective bot. Its result card shows the eyes' scene report, every request with its answers and frames, the control check, the bot's confidence and the clue that decided the guess. A line on the card says the brain saw no frames. The token badge splits usage between the brain and the eyes.
- Check a real Detective round with `bun run test:harness --detective` (one round per available harness) or `--only <brain harness> --eyes <eyes harness>` for a mixed pair. It plays on fake images and prints the report, the answers, the final guess and the tokens of each process.
- Edit the bots' start prompts without touching code. They are text files in `server/bots/prompts/`: `intuit.txt`, `detective-brain.txt` and `detective-eyes.txt`. A file is read at every bot launch, so an edit applies from the next round. An unknown variable or an unclosed tag stops that bot's launch, and the host's diagnostics name the file and the problem. Syntax and variables: `server/bots/prompts/README.md`. Apart from the driving-side hint below, the Intuit prompt reads the same as before.

### Changed

- The AI settings tab of the character window says «Изменения сохраняются сразу» and closes with «Готово», because each change there is saved at once. Before, it offered only «Закрыть», while the wardrobe tab of the same window had «Сохранить образ».
- Bots judge the driving side only by other cars and road signs. A car whose back is seen drives away from the camera, one whose front is seen drives towards it, and the half of the road each uses gives the side. The camera's own lane no longer counts, because the frames face north, east, south and west and the direction the camera car drove is unknown. This applies to Intuit, to the Detective's eyes and to what the brain asks them.

### Fixed

- A bot whose final guess is recorded counts as finished («завершил ход») when the round or its time budget ends while its process is still exiting. Before, it was shown as timed out.

## [0.3.2] - 2026-11-22

### Added

- Bots can drive far along the road in one turn. `move` takes an optional `distance_m` from 20 to 2000 metres. The server walks the road from panorama to panorama and stops where the distance is covered, the road ends or the search runs out of lookups or time. A long move costs one paid turn, the same as a short step. Its reply names the distance really covered and why the walk stopped, and the step journal and the results timeline show that distance.

### Changed

- Bots are told that their score is the distance between their point and the start panorama. The round prompt names the driving side and the position of the sun as clues to check first, says the list of clues is open and invites the bot to invent its own checks, and explains when a long move is worth a turn. The answer still describes the start, so the prompt tells the bot to account for the distance it drove.
- A short `move` no longer steps backward at a dead end. A move with no road panorama ahead is refused and costs nothing.
- A round that ends while a bot is still driving leaves the bot where it was and requests no frame, so the billed image request is not made.

## [0.3.1] - 2026-11-21

### Added

- See why each bot answered the way it did. On the results screen, «почему?» opens a card with the bot's summary. Below it, a collapsed step-by-step journal shows, for every paid look or move, what the bot expected to see, what it found, how the clues shifted its thinking, and where its guess moved. Each step has its frames, which open in a full-size preview that shows the thumbnail at once and switches to the full frame when it loads.
- Measure one bot configuration on a fixed photo set with `bun run eval:bots`. It runs real rounds against 28 licensed street-level spots in `docs/evals/dataset` and writes `summary.json` and `rounds.jsonl`. The summary reports finish rate with a confidence interval, time to the final guess, distance error, rejected tool calls and the share of steps with a finding. `--help` lists every flag. Unknown flags, unknown spots and datasets that break a manifest rule exit with code 2 and one readable line. A harness that cannot start, a CLI that fails before its first tool call and a frame that does not decode are reported as infra errors rather than measured rounds. Only guesses made within the time budget count. A run never overwrites an earlier one. Reusing an `--out` folder or a `--label` exits with code 2. The summary records the selected spot ids and a fingerprint of the manifest and its photos, so two runs can be compared. Rules and results format: `docs/evals/README.md`.

### Changed

- Bots now write their reasoning as they play. Every `look` and `move` carries the hypothesis it tests, the finding from the previous frame and a current guess, and `final_guess` carries a summary and the last finding. An incomplete call gets one correction per step (`GEO_BOT_JOURNAL_FIELD_MISSING`) and is never charged as a paid turn.
- **Upgrade note:** the `draft_guess` and `submit_guess` bot tools are removed. The current guess now rides on `look` and `move`, and `final_guess` ends the round. Saved custom prompts or external MCP clients that call the old tools must switch to these fields.
- When every human has answered and the round end moves earlier, bots get the new deadline and wrap up before it.
- When the bot bridge cannot reach the game server, the bot gets a short coded message (`GEO_BOT_BRIDGE_UNREACHABLE`) instead of the raw exception text and local address. After a failed `look` or `move`, which may already be charged, the message tells the bot not to repeat it and to send `final_guess`.

### Fixed

- Keep the «почему?» button on screen on narrow phones: below 420 px it moves under the bot's name.
- Show «Кадр недоступен» in the preview when a frame and its thumbnail both fail to load, instead of closing the preview without a word.

## [0.3.0] - 2026-11-20

### Added

- Dress human players and bots with the Orbit Studio wardrobe. The lobby shows up to six animated characters per page. Open a character to inspect their outfit, or edit your own appearance, color and profile details. Hosts can also change bot appearance and AI settings in the same window.
- Wave, laugh and send other gestures to the room. Click an avatar to spin it, click again to accelerate, or drag to set its angle. Players on another page can follow a gesture notification to its performer.

### Changed

- Put roster and game settings in dialogs that close with Escape or a click outside. The stage waits for the first avatar frames and offers a keyboard-accessible way to enter if rendering stalls.
- Keep the guest's current session connected when their code is entered on the owner page. Confirm a bot wardrobe save after the host's settings reach disk, and clear stored angles between lineups and games.

### Fixed

- Keep the robot preview at a consistent size when switching between wardrobe and AI settings on small screens, with a scrollable layout for short windows. Keep the keyboard focus ring visible inside off-page gesture notifications.

## [0.2.3] - 2026-11-19

### Fixed

- Keep full bot snapshots ready in memory while the details card is open, so opening or reopening a preview avoids another image load. Show the loaded thumbnail until the full image is ready.

## [0.2.2] - 2026-11-19

### Added

- Hear event sounds for round loading, countdowns, map markers, accepted answers, opponents and results, with quiet seamless music during active rounds.
- Adjust effects and music independently through header volume panels with sliders, minus/plus buttons and mute. Save both levels and mute choices in the permanent user profile, restore them by code across tunnel hostnames, and apply volume changes without restarting music. Audio pauses in hidden or disconnected tabs and resumes without repeating past events.

### Changed

- Play all seven original background tracks in a continuous sequence, keeping their full endings and preserving the queue through round changes, answers, results and preparation.
- Repeat the calmer original Suspense track in the lobby at a reduced volume and use one background-music control for both lobby and gameplay.
- Default music volume to 60% while preserving explicitly saved levels and existing mute choices.

### Fixed

- Keep audio preferences with the authenticated profile across reconnects and changed tunnel addresses; reset both channels from the button beside mute.
- Retain pending audio edits when switching profiles and prevent a replaced tab from overwriting a newer save when another tab logs out.
- Let the loading phrase finish before the synchronized three-second countdown begins.
- Preserve the final timer hit and whistle after zero, and let event tails finish across normal screen transitions.
- Keep the previous background track audible until the next variant is ready to play.
- Reduce audio loading contention on a fresh lobby visit by prioritizing Suspense before effects preloading and loading playlist tracks as needed.
- Play the full swoosh at screen transitions and reserve the short swoosh for menus and panels.

## [0.2.1] - 2026-11-16

### Added

- Retain redacted bot usage counters, normalized totals, reference price estimates, and game-tool outcomes in daily application logs.
- Record bounded AGY tool and file-read attempts before bot workspace cleanup.
- Document the observed AGY vision-bridge image offload and its verification limits.

### Changed

- Display enlarged bot snapshots in an accessible dialog that stays within the viewport.
- Show quota usage as meters and reference API prices with three decimal places.

### Fixed

- Prefetch full bot snapshots and keep the loaded thumbnail visible while an image loads or fails.
- Reset human panorama zoom at the start of each round while preserving camera changes within the same round.
- Use reported AGY totals to count cached input once and leave ambiguous usage unavailable.
- Require facts, a conclusion, and an explicit rejected-alternatives list for game finals while preserving drafts and legacy tool compatibility.
- Keep bot deadline instructions consistent with the remaining round budget.

## [0.2.0] - 2026-11-16

### Added

- Restore a profile from the homepage using a permanent personal code after an address change, in another browser, or after a server restart.
- Resume an existing room seat, submitted guess, recent wins, and host authority when signing in with the same code.
- View and copy the personal code, or log out, during every game phase.

### Changed

- Allow players and AI opponents to share names and colors while keeping their identities and win counts separate.

### Fixed

- Show the installed release version in CLI diagnostics.
- Keep logged-out profiles signed out when delayed browser events arrive, while preserving a newer profile's saved credentials.
- Redact personal codes from crash diagnostics and serialized logs.
