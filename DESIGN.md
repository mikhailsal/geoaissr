# DESIGN.md — geoaissr visual language

The image: **asphalt and road markings**. The panorama and the map fill the whole screen; the interface lies on top of them in dense dark panels with a crisp `1px solid var(--line)` border. The scenario: an evening, friends in a voice chat, each at their own monitor.

## Principles

1. **No glass or decorative icons.** Glow and gradients are reserved for the Orbit lobby stage, where illuminated podiums mark each character’s place. Text never sits directly on the panorama or the map — on a dark panel (`--asphalt-800` or `--asphalt-900`). The idle desktop round minimap is translucent; it becomes opaque on hover, focus, or expansion. Results maps and mobile open maps remain opaque. Emoji in the interface are forbidden.
2. **Colors only from `web/src/styles/tokens.css`.** In `.svelte` files the literals `#rrggbb`, `#rgb`, `rgb(...)`, `rgba(...)` are forbidden (checked by the `scripts/check-colors.ts` script in `bun run check`).
3. **Light map, dark interface.** The live answer map (Google Maps JS API) uses the standard light scheme with Google's place icons, a crosshair cursor and English labels (`language=en`). The statistics replay map draws local country outlines. The panels do not clash with daytime panoramas.
4. **One yellow accent (`--paint`).** Used only for the screen's primary action, the timer ring and the focus ring (`2px solid var(--paint)` with a `2px` offset).

## Language

Examples below use the English default. Offer **Interface language** before sign-in and in settings outside active play. Switching between English and Russian saves the choice in this browser (`geoaissr.uiLanguage`) and normally reloads the page. On a pending one-time sign-up, invite or password-reset link, update the form in memory without reloading. Reload after successful sign-in or enrollment without restoring the URL fragment. Leave room for both translations, including on narrow screens.

**AI reply language** belongs to the host’s match settings, not the browser. It defaults to English and affects the next bot launch. Detective requests and eyes reports stay in English. Render replies as plain text with `dir="auto"` and allow font fallback for scripts outside the bundled fonts. Never translate quoted frame text, player names or past journal entries.

## Typography

The fonts are bundled in the repository (`@fontsource-variable/unbounded`, `@fontsource-variable/onest`, OFL, no requests to external servers):

- **Display (`--font-display`):** `'Unbounded Variable', sans-serif` — the `geoaissr` name, timer, scores, screen headings.
- **UI (`--font-ui`):** `'Onest Variable', sans-serif` — everything else.
- **Numerals:** `font-variant-numeric: tabular-nums` everywhere.
- **Size scale:** `14px` (captions and labels), `16px` (body text, the minimum for body), `20px`, `28px`, `40px`, `64px`.

## Color palette (`web/src/styles/tokens.css`)

| Token           | Value     | Purpose                                                        |
| --------------- | --------- | -------------------------------------------------------------- |
| `--asphalt-900` | `#14171B` | Screen background, countdown shutter, text on top of `--paint` |
| `--asphalt-800` | `#1B1E23` | Dense interface panel                                          |
| `--asphalt-700` | `#2A2E35` | Hover, secondary surface                                       |
| `--line`        | `#3A3F47` | Panel borders and dividers (`1px solid`)                       |
| `--paper`       | `#F4F1EA` | Primary text                                                   |
| `--paper-dim`   | `#B9B4A8` | Secondary text and captions                                    |
| `--paint`       | `#FFD23F` | Primary accent, focus, main button, timer                      |
| `--signal`      | `#FF6369` | Errors, the last-10-seconds countdown, unready lobby guests    |
| `--ok`          | `#3DBB7A` | Success, confirmed answer, connection healthy, «✓ ready» mark  |

### Participant palette (`--p-1` … `--p-12`)

The yellow accent is not part of the participant palette. The color of the letters on top of an avatar (light `--paper` or dark `--asphalt-900`) is chosen automatically for a contrast of >= 4.5:1.

- `--p-1: #E8590C` (orange)
- `--p-2: #C2255C` (crimson)
- `--p-3: #9C36B5` (lilac)
- `--p-4: #7048E8` (violet)
- `--p-5: #339AF0` (blue)
- `--p-6: #1098AD` (turquoise)
- `--p-7: #0CA678` (emerald)
- `--p-8: #74B816` (lime)
- `--p-9: #8D5524` (brown)
- `--p-10: #868E96` (gray)
- `--p-11: #F06595` (pink)
- `--p-12: #22B8CF` (light blue)

## Geometry, spacing, shadows

- **Spacing scale:** `4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`.
- **Corner radii:** `4px` for fields and buttons (`--radius-sm`), `8px` for panels (`--radius-md`), `6px` for the square AI avatar, `50%` for the round human avatar.
- **Panel shadow:** `0 2px 0 rgba(0, 0, 0, 0.35), 0 8px 24px rgba(0, 0, 0, 0.35)`.
- **Interactive elements:** minimum height of buttons and input fields is `44px`, except compact map marker buttons (`22–28px` participants and `24px` targets) and the overhead readiness action on compact lobby stages (`38px`, see **Lobby readiness**).
- **Cursor:** enabled click targets use `cursor: pointer`, including buttons, links, selectors, checkboxes and disclosures. Text fields keep their text cursor. Map and Street View surfaces keep their navigation cursors.

## Motion

Curve: `cubic-bezier(0.16, 1, 0.3, 1)`, no bounce.

- `120ms` — press, hover
- `240ms` — panel expansion, state change
- `400ms` — table row reordering
- `800ms` — results map fly-over (`flyTo`)
- `400ms` — the round shutter parts
- `300ms` — the 0 of the round count holds the shutter closed
- With `prefers-reduced-motion: reduce`, motion and animations are turned off, leaving an instant change of states.

## Room directory

The account directory uses a full-width header with the game name, package version, statistics, invitation and account controls. At narrow widths the account and navigation buttons keep their accessible names and drop secondary text. The illustrated panorama pairs a sunset road with a separate asphalt panel. It shows the reserved room and a yellow return link whenever the viewer has a seat. Otherwise hosts see an editable name and the yellow create action. The suggestion is scoped to the profile on this device and changes only after successful creation. Guests without a seat go straight to the room list.

Other rooms appear as illustrated cards in three columns, switching to horizontal rows on smaller screens. The images are local artwork, independent of the round location. The secondary action beside «Return to room» lets players leave or hosts close their room. Closing requires confirmation. A full room still lets seated players return. Opening the directory during a live round keeps the existing panorama mounted.

## Room navigation

In account games, the lobby header has a «Room» button that opens a dialog. The round menu contains the same actions, including during preparation. The round and final results use the same «Room» control in the shared header.

## Round screen

The panorama is the screen; the interface keeps to its edges and shows only what a player reads during a round.

- **Top left:** the round chip, and under it the player list. Below `1280px` the list shows avatars only, and a green check on the avatar marks who has answered.
- **Top centre:** the compass tape and the timer, on the centre line of the screen. Below `600px` they move to a second row.
- **Top right:** one menu button. Sound and music, «Profile», the invitation, room actions in account games, the build version and, for the host, «End match» open from it. Nothing else is added to this corner. The menu is never taller than the screen: on a phone held sideways it scrolls, and the confirmation of «End match» scrolls into view when it opens. Escape closes one thing at a time, the topmost first: the full-screen map over an open menu, then the menu, then the pinned size of the map. The frame meter, once switched on from the menu, stands above the player list and is switched off there.
- **Bottom right:** the guess map with «Guess». Its size buttons show while the pointer or the focus is on the map, and stay in view on a map enlarged past its small size. The map lies under the timer: in a low window a map pinned at its large size reaches the top row, and the timer stays readable over it. Until the round shutter starts to open, the map takes no key and no focus. Below `900px` the full-screen map takes focus and the controls behind it become inert. Closing the map restores focus to the previous control when available. Google's own Street View and map buttons (pan, zoom, motion tracking, camera pad) are off: they would lie under the guess map. The wheel, a pinch, a drag and the keyboard move both cameras.
- **Round shutter:** before a round two asphalt leaves close the screen and meet on a dashed `--paint` road line that runs while the round is prepared. The upper leaf names the round, the map and region, the time limit and the current camera mode. Mixed matches highlight the mode in `--paint`. For Blink, the shutter shows the viewing time and the selected camera mode. The lower leaf shows the loading state and then the count, the largest numeral in the game (`clamp(64px, 22dvh, 180px)`, the one size outside the scale). The count sound has four beeps, a second apart. The count shows 3, 2, 1 and 0 in time with the beeps. A numeral lands at once, at full strength and a little oversized. It shrinks and dims until the next beep. A numeral never eases in, because the beep has no attack and an entrance would trail it. The round is due on the fourth beep. The shutter stays closed on the 0 for `300ms` more, until the round-start sound is at its loudest, then the leaves part in `400ms` and uncover the panorama together with the HUD, which lies under them. Only the menu button stays above the shutter. The 0 does not ride the leaf. It fades where it stood while growing by a quarter, outlined in `--asphalt-900` so it reads over any panorama. With reduced motion the road line stands still, the shutter disappears at once and the 0 fades without growing. The title and the count stand `--sp-8` from the line. On a screen under `420px` high they stand `--sp-3` from it, and a failed preparation that is still taller than its leaf scrolls there, so the host always reaches «Retry».
- **Blink:** the lobby offers three camera modes for Blink (moving, no-move and NMPZ), independent of standalone NMPZ in the round cycle. The shutter opens instantly when the round becomes active so the entire viewing interval is playable. A second readout under the round clock counts down the panorama time. When it expires, the image gives way to «Time’s up. Guess from memory.» on asphalt. The compass stays above the timer at the last heading shown this round. It stays hidden if the player saw no heading on this page. The map, existing pin and round timer stay in place.
- **End of a round:** the last frame of the panorama stays under a «Calculating round results…» panel until the results arrive. The menu does not offer «End match» during that wait: the round is already played, and ending the match there would leave it out of the history.

## Results and replay

On the round results screen, the correct country and its four location links sit in a toolbar above the map. The links wrap without covering the menu button or map pins. The answer marker still opens the panorama. Desktop results keep the map on the left and the scores on the right even for a solo game. On a phone the scores follow the map.

The **«Wins table»** tab in **«Statistics»** hides the player selector because the table covers the viewer’s entire match history. The counting rules sit beside the standings on wide screens and above them on narrow screens. **«You»** marks the viewer’s row and **«AI»** distinguishes AI opponents from people without relying on color.

**«By character»** defaults to one row per saved bot, labeled with its latest safe archived public name. Distinguish namesakes without showing internal IDs. **«By model»** groups bots by recorded model and uses public aliases for API models. Neither view exposes private routes or vision model names. **«Only with other people»** starts unchecked and filters whole matches in either view. Another human player qualifies even without a guess. Spectators do not qualify, and AI rows remain visible for qualifying matches.

The final and statistics replays place the title and round controls above the country and location links. On desktop the standings sit beside the replay map. The groups wrap on narrow screens and keep 44 px targets. Selected round and trail buttons have a light fill, distinct from both hover and focus. The subtler links leave the country as the main answer. The trail legend appears below the map so toggling it does not push the map down.

The finish screen and past games share the winner portrait, position chart and score table. Only a live victory triggers confetti above the portrait, and reduced motion disables it. Round points lead each cell, followed by the running total, rank and any country bonus. A single bar colors each human player’s contribution and leaves unearned points grey. Mixed games compare the two teams against their respective limits. Both layouts show individual and combined percentages. Older games without a recorded country bonus limit mark these percentages as approximate.

## Avatars, markers and states

- The lobby stage and wardrobe display the participant’s dressed Orbit character. Select the nameplate to inspect the character.
- The look in the wardrobe is a draft, and the footer offers «Cancel» and «Save look». The AI settings tab of the same modal applies every change at once, so for the host its footer shows the caption «Changes are saved instantly» in the slot hint style and a primary «Done» button. A viewer who cannot edit sees «Close».
- Compact human avatars show the first letter of the nickname inside a circle.
- Compact AI avatars show the initial and a chip icon inside a square with a `6px` corner radius.
- **Lobby stage.** Center the viewer in front on every page. Mirror a full group of seven around them. At 1280 × 720, 1366 × 768 and 1920 × 1080, stagger four smaller figures behind the front three. Only on very narrow stages such as 375 × 812, split the back row into two mirrored pairs. For two, four or six characters, use the positions and figure sizes of the next larger group without showing an empty podium. Place the second character on the right facing inward. For four, stagger one figure behind a gap in the front three. For six, omit an inner rear position on wide stages or one position from the farthest pair on narrow stages. Never place anyone directly behind the viewer. Keep faces, trophy counts and clickable nameplates clear of neighbors and controls. Truncate long names. Reflow without changing the page, order or membership. Revealing an off-page gesture brings the performer into view and keeps them selectable.
- **Lobby readiness.** Keep the lower-right action and settings summary above it 260px wide on desktop, with a 64px-tall button. The host sees «Start». Guests have two equal actions from the moment they join: in the footer and centered above their own character on every page, clear of headwear and profile notices. Both show yellow «READY!», then green «✓ Ready · Undo» after confirmation. They share one pending state and stay in place. The overhead target is at least 160 × 48px on desktop; compact stages allow 38px height because the footer remains full height. On compact screens the host’s summary moves beside the button. Other connected guests have a passive green «✓ Ready» or red «Not ready» above the character, beside the trophy or in the nameplate. Hosts, bots, disconnected players and final readers have no label. Only the last unready guest among several sees «Everyone is waiting for you» and a soft pulse on both actions, with a steady glow under reduced motion. Final readers prevent the cue. Cancelling silences it until the guest confirms again or enters a new lobby, even across reconnects.
- **Flag previews.** Use `cursor: pointer` on country and territory flags and their enlarged previews. A click or tap enlarges the same SVG to 4× each dimension without moving the layout, changing focus or activating the parent control. Center one preview over its flag, above dialogs and sticky rows, without dimming. Shift only enough to stay in the viewport and scale down proportionally only if necessary. Reposition on resize or when the picker moves without scrolling. As soon as the page, a nested panel or the visual viewport scrolls in either direction, remove the preview without tracking the flag, animating out or consuming further input. Dismiss when it leaves view, disappears, changes or the screen changes. A single click or tap on a different flag image, even for the same country, removes the old preview and its animations immediately and starts enlarging the new flag without moving focus or activating its parent. A click or tap on the original image, the preview or any non-flag target, or a press of Escape, dismisses only the preview without activating anything underneath. Opening and dismissal by click, tap or Escape each take 150 ms, or happen instantly with reduced motion. Remove the preview immediately when the round shutter starts opening so the panorama receives the first input.

- **Recent wins:** a meaningful trophy icon and a 14px count beside participant avatars, with an accessible name describing the six-hour window. On the lobby stage the same trophy and count hang on their own plate under the figure, just above the nameplate and out of flow, so neither the wardrobe button nor the figure's turn target changes size. Open the viewer’s nameplate to change their appearance or profile. Bot nameplates open their settings, with the wardrobe in the same dialog. The eighteen gesture buttons stay visible and centered below the stage in two rows of nine: nine emotions with their emoji above (applause and boxing among them), the nine moves of the whole figure with line icons below. A phone, upright or on its side, shows one set of nine at a time in two rows of five; the tenth button swaps emotions and stunts. In short landscape layouts the buttons are centered within the side controls. Every button is at least 44px wide and tall. Final-result administration stays below the standings.
- **Map markers:** compact circular participant buttons with a dark outline (light when selected); the target is a circular yellow star button. Fake maps use compact circular participants and a star target.
- **Lobby metadata:** the seat and active AI counts sit at the bottom left. The stage uses one continuous bottom gradient behind the controls and counts. The build version sits beside the wordmark and is a button (`VersionMeter.svelte`): it shows or hides the frame meter, the frame rate of the slowest moving figure and of the page, in caption size below the wordmark, outside the header row so that it does not push the lobby controls (on an upright phone, up to 700px wide, it stands beside the version). The first number turns red when the figures stay slow for three samples in a row. The meter is off by default and the browser remembers the choice.
- **Icons:** only `@lucide/svelte`, and only meaningful ones. Emotion gestures show Fluent emoji; gestures that move the whole figure (spin, jump, flip, spinning kick, split, dance, squat, jumping jacks, squat dance) show Lucide icons through `GestureIcon.svelte`.
- **Stage camera:** a standing figure keeps one frame whatever it does, so gestures never zoom the card. A stunt that needs more room than that frame (a tall hat in a narrow card) pulls the camera back for as long as it lasts and no further than it needs. With reduced motion a stunt is one still pose on the feet, and a split, a squat, a squat dance and a boxer's guard (gloves on) are each shown as one held pose.
- **Stunts stay physical:** a foot that carries the weight does not slide or sink, a jump rises and falls under one gravity, and the whole figure never turns flat in the plane of the screen. A flip is shown at a three-quarter view for that reason. A gym squat and a boxing bout are shown at that view too, so that the reach of the arms can be seen, and the figure turns there and back with a small hop, never on planted feet. Boxing gloves pop on after the fists knock together and come off before the figure stands at rest. A skirt is cloth, not a bell: it lies over a raised thigh, spreads on the floor in a split, shows a darker lining underneath, never holds the figure up, and hangs exactly as it was sewn once the legs are back. A move the short arms or the plinth cannot carry (cartwheel, handstand) is replaced, not faked.
- **Shared state components:** `StatusBanner.svelte` (connection and warnings for the host) and `InlineState.svelte` (loading, empty, error with an action button).

## AI play style in the lobby

Lay out and paginate the stage using only people and active AI opponents. Opponents switched off for the match appear only in «AI list» and leave no gaps on stage.

The host’s «AI list» stays below the stage even when the list is empty or full. The dialog counts active opponents separately from saved slots and lists every saved opponent regardless of stage page. At 12/12 saved, keep Add and Copy visible but disabled in the list. Explain that only removal frees a saved slot.

The match has 12 seats for up to eight people and up to 11 active opponents. When seats run out, prevent enabling another opponent but allow Add to save it switched off. Copies always start off. If a person joins a full lobby, keep the host’s selection and explain how many opponents to switch off before starting. Use distinct colors in play without overwriting saved preferences.

Each row shows participation and vision status separately. Confirm removal in the row with focus on Cancel. Closing settings returns to the same row when it still exists.

When the host has an API catalog, «Harness (CLI or API)» offers API for «Intuit» only. Keep the CLI selector otherwise. Group «API model» by «OpenRouter · free», «Arena» and «Added by the host», omitting empty groups. Show input and output prices per million tokens where known, or «price unknown» when neither is known. Never ask for a URL, key or custom API model. Explain why Detective is unavailable. Keep «Test vision» next to the status, distinguish «Checking vision and tool calls…» from «Check passed» and explain how to retry. An enabled API opponent needs a current pass to start a match.

The slot settings show «Play style» as two buttons, «Intuit» and «Detective»; the selected one uses the primary button style and `aria-pressed`. A hint under them, in the same small caption style as the other slot hints, says what the selected style does, and for a Detective ends with «Detective needs at least 90 s». When a slot set to Detective will play Intuit in this match (round shorter than 90 seconds), a bordered note (`1px solid var(--paint)`, `role="note"`) under the hint says why, and the nameplate exposes the same sentence as its accessible description and tooltip. For a Detective the style block also holds «Detective eyes», a bordered fieldset with «Eyes CLI harness» (first option «Same as brain (harness · model)», then every CLI harness, the missing ones disabled with their reason), «Eyes model» once the eyes have a harness of their own, and «Eyes effort», low by default. A caption under them says that low effort is usually enough for the eyes and that the brain's effort is set lower down. The harness, model and effort selects of the slot read «Brain CLI harness», «Brain model» and «Brain effort» for a Detective. A slot that will play Detective shows « · Detective» in the nameplate description, followed by «, eyes: harness · model» when the eyes run on another model. During a round the bot's status in the player rail reads «detective · turn N/M».

## AI result cards

Round and block results, final scores and past games share one native modal reader, «AI reasoning». It opens over the dimmed, inert results, up to 960 px wide and 90% of the viewport tall. Only the reading area scrolls vertically. Keep the title, round number, country when known, bot tabs and × visible.

List the round’s bots in result order, including those without pins. Omit the tab list for one bot. Use participant colours and mark the selected tab visually and with `aria-selected`. Left and Right wrap through the tabs and keep the active tab in view. Remember scroll position and step expansion separately for each bot until the reader closes. A round or match change closes the reader and any preview.

The card shows available score, distance, moves and time, then the bot’s story, step-by-step disclosure, coordinates and accounting (always last).

The story block has a small caption «Bot story» and the bot's first-person summary at a minimum of 16 px with 1.5 line height. The «Draft» badge sits beside it when the scored pin came from a checkpoint. Without a summary the card says «No summary recorded» and still lists the steps. A legacy result without a journal hides the disclosure, shows its conclusion as the story when present and keeps the old snapshot timeline below it.

The disclosure «Step by step (N steps)» is a native button (at least 44 px tall, chevron icon, `aria-expanded`, `aria-controls`) and starts collapsed. N counts every step, including «First look». Steps mount only when the disclosure opens. Live results load thumbnails. In past games, only «Open image» requests an archived frame, even when restoring expanded steps.

Each step row is separated by a 1 px `--line` divider (no nested shadows, no per-entry animation) and shows, in order: title, frames, «Why:», «Finding:», shifts and the pin line. «First look» shows its four frames in a wrapping 2×2 grid. Other steps are titled from the action and camera ("Zoom 2.0× · heading 90°", "Step 1 · heading 0°"). Frames are image buttons named «Frame for step N: …» with a reserved square box while loading and «Frame unavailable» on error. On narrow screens the frame stacks above the text. On wide screens a single frame grows into a larger left column.

State copy: a missing finding reads «no finding recorded»; a finding cut off by the round end (or still pending on the last step) reads «round ended before the finding». Shifts are text labels with their reason, never colour alone: «Ruled out» (`--signal`), «Less likely» (`--paper-dim`), «More likely» (`--ok`). The pin line reads «first pin», «pin moved N km» (tabular numerals), «pin did not move» or «new pin not recorded». All model text is plain text with `overflow-wrap: anywhere`.

A Detective card keeps the same order and adds what the two processes said. The header shows the tag «Detective» beside the name (1 px `--line` border, 14 px, `--paper-dim`). Under the story come «Confidence: …», «Decisive clue: …» and the fixed line «The brain saw only the answers from the eyes, not the frames», all in 14 px `--paper-dim`. «First look» shows every frame taken before the report and then «Eyes report»: a panel on `--asphalt-800` with the report's sections as small headings and each line followed by «(frame N)». Every request of the brain is a step titled «Request N», the control one «Request N · control check». Its frames sit in a wrapping row above the text; «Why:» is followed by the exchange, each item two lines tagged «BRAIN» and «EYES» behind a 1 px `--line` left rule. An answer ends with «(sure · frame N)» or «(unsure · frame N)». A request without an answer shows its status in words in `--paper-dim`, never by colour alone: «not visible», «unreadable», «could not drive there», «the eyes did not answer», «the eyes disconnected», «round ended before the answer». Every Detective frame carries its number on a dark tag in the top left corner, with « · N m from start» when it was taken after a drive, and its button is named «Frame N: …».

Escape closes a frame preview first and restores focus to the frame button. Close the reader with ×, the backdrop or Escape. Return focus to the opener or its surviving answer control without scrolling the results. A score cell opens the reader above the table without changing the replay round and takes focus back even after a bot switch. The «why?» button is at least 44 px tall.

Token and estimated-cost details use one compact metric button. For a Detective its tooltip adds one line with the split by process: «Brain: N · Eyes: N». Its tooltip works with hover, keyboard focus and tap; Escape closes the tooltip before the surrounding card, and clicking outside dismisses it. Reference API prices show three decimal places and the label “API price for reference”; approximate model matches are explicit.

Live accounting updates preserve the selected card’s reading position, expanded steps, focus, open tooltip and image preview. Selecting a different bot or round resets those inspection controls.

Monthly quota readings use thin usage meters with icons and percentages, transparent backgrounds and no button borders. Their color communicates quota status; they have no selected state. Hover, keyboard focus and tap reveal usage and forecast details.
