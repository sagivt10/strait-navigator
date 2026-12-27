# Season 3 prototype: status and next-milestone requirements

Status as of 2026-12-26 (M7 release candidate, see the last section). Branch `season3-m7`, from `season3-prototype` (`c7a9284`). Local only: not pushed, not deployed, Season 3 board inactive in production.

Until M7: branch `season3-prototype`, based on the M5 candidate `bf87418`, with the released M5 (`88ba14b`, tag `sn-m05-cinematic`) merged in. Local only: not pushed, not deployed. M6 recovery point: local branch `season3-m6-base` (`9dfb77a`).

## Scope (agreed after the Phase B0 review)
- Floating mines: one authored field, Season 2 hull and damage.
- Stored, tap-to-use boost: a boost crate stores a charge (maximum 2), and one tap spends it for 8 s.
- Season 2 hull (2 points) and Season 2 scoring. A mine hit is an ordinary hit: −1 hull point, −700 points.
- Not built: percentage hull, deck equipment, new scoring, migrations. (M7 adds the Season 3 board and replay version behind a server switch that is off in production.)

## Where things are
| File | What it is |
|---|---|
| `dist/season3-logic.js` | Season 3 rules: a fork of the Season 2 step plus mines and the stored boost. Practice only. |
| `dist/season3-prototype.js` | Local experiment switch (A–D), mine visuals (procedural, instanced), Boost button, HUD badge, minimap dots. |
| `dist/game.js` | Small hooks. They do nothing unless the host is local and `?s3=` is set. |
| `season3-tests.mjs` | Freeze, equivalence, mine, boost, replay, scoring and switch checks. Picked up by `npm test`. |
| `season3-simulate.mjs` | Autopilot and balance table: `node season3-simulate.mjs`. |
| `tools/season3/serve.mjs` | Review server: `127.0.0.1` only, `/api` refused. |
| `dist/hud-arc.js` | Thumb Arc mobile HUD (Option B) and the lobby HUD switch. Presentation only. |
| `hud-arc-tests.mjs` | HUD switch, presentation-only, practice-only, geometry, state and contrast checks. Picked up by `npm test`. |
| `tools/season3/hud-check.mjs` | Multi-touch, layout, screenshot and end-state harness (headless Chrome over the DevTools protocol, throwaway profile). |
| `tools/season3/lan-review.mjs` | Wi-Fi review server for a phone on the same network: private addresses only, `dist/` only, `/api` refused. |
| `lan-review-tests.mjs` | Checks the Wi-Fi review server on loopback. Picked up by `npm test`. |
| `dist/defeat-audio.js`, `dist/last-bubble.wav` | M7: the underwater ending of the defeat line and the approved last bubble. |
| `dist/season3-replay.js` | M7: Season 3 replay `v22-replay-1` (Season 2 events plus `['b']`) and board `v22-1`. Shared by the browser and the server. |
| `dist/season3-leaderboard-client.js` | M7: asks for Season 3 tickets; practice when the server has Season 3 off. |
| `tools/season3/rc-server.mjs`, `memory-store.mjs` | M7: release-candidate server for a phone on the same Wi-Fi, with the real API and an in-memory test board. Never deployed. |
| `season3-backend-tests.mjs`, `release-integration-tests.mjs`, `rc-server-tests.mjs`, `defeat-audio-tests.mjs` | M7 checks. Picked up by `npm test`. |

Season 2 is frozen. `dist/logic.js`, `scoring.js`, `replay.js`, the Netlify function and both migrations are byte-identical to `bf87418`, and the tests pin them by hash; `server/api.js` changed in M7 for version routing only and is pinned by its new hash. With both features off, the Season 3 module reproduces Season 2 voyage by voyage across 126 voyages, and those recordings verify on the Season 2 replay.

## Variants (localhost only)
`?look=public&s3=A|B|C|D`, plus `&charge=1` to start with one stored boost (C and D only; review option, off by default, so normal runs start with zero charges). The lobby panel sets the same parameters. A Season 3 voyage without `?hud=` uses Thumb Arc on every device (touch only until the unified HUD on 2026-12-26); `&hud=classic` keeps the comparison locally.
- A: original M5 gameplay.
- B: mines only.
- C: stored boost only.
- D: mines and stored boost.

All four are practice: no ranked ticket is requested and nothing is submitted. On any other host, or without `?s3=`, the game is the M5 candidate.

## Thumb Arc HUD (localhost only, added 2026-12-22)
`?hud=arc` or `?hud=classic`, independent of `?s3=`. The lobby panel has a HUD row (Classic / Thumb Arc) and a "Preview future slots" box (`&slots=1`). For example `?look=public&s3=D&charge=1&hud=arc`. Both HUDs run the same rules, and every `?hud=` voyage is practice. The Arc layout applies on any device, so a desktop with a mouse previews it directly; the keyboard (arrows, Space/E, Q/F) keeps working, and Escape pauses.

What it does:
- Right thumb: the existing joystick element, moved to the bottom-right (centre 314,749 at 390×844, 120 px ring, 42 px thumb) and restyled. Same handlers, `helmDrag` maths, dead zone and cruise.
- Left thumb: Intercept (58 px, cyan, charge badge, ready/unavailable/empty) and Boost (46 px with a 48 px hit area, amber, charge badge, 8 s ring). Both fire on pointerdown, ignore repeats within 300 ms and work while another finger holds the joystick. Boost appears only in C and D.
- Shield and repair slots are a preview only (`&slots=1`): dashed, not buttons, no new mechanics.
- Top bar: hull pips (a `--hull` fraction is already set, for a later continuous bar), distance to the harbour, knots, pause. The chevron below it opens the existing minimap.
- One notification stack under the bar: threat readout, then the mine warning, then feedback and dialogue (at most two lines), then the passive crate cue. A subtitle can never hide a warning.
- Pause menu: the existing pause overlay, plus Restart, Camera, Sound, Camera shake, How to play and voyage time. Pausing stops the run clock, damage, boost time and replay frames. After resuming, a finger still on the joystick is ignored until it is lifted, so no input is stuck.

Deviations from the reference: the bar is 24 px from the top or 6 px below the safe area, whichever is lower. The map is the existing rectangular course map, not the reference's round radar. The chevron's 56×48 touch area reaches up into the bar. Elapsed time moved to the pause menu. The classic supply panel became a one-line cue.

Checked in headless Chrome (emulation, not a phone): 19/19 multi-touch checks, 11/11 layout checks (eight sizes from 320×568 to 1440×900, both iPhone safe-area cases, rotation mid-voyage). Performance was measured in the desktop browser on the same scripted voyage: Arc p95 18.1–18.2 ms against Classic 17.7–17.8 ms, about 2–3 %, with identical frame counts.

- The mine field's effect on win rate is not yet measured with people. The autopilot is tuned to Season 2 timing, so its win rates mostly reflect arrival-time shifts at the next drone pair.
- Boosting at missile warnings looks like the dominant use of the stored boost (autopilot: 27/40 wins vs 22/40 for A). Owner play should confirm or refute this.
- Physical phone: the owner played Variant D with Thumb Arc twice on Android before M6 (one win at 6,392 with one hull point and one starting boost; one loss without a starting boost, judged fair). Two runs say nothing about general difficulty or retention. On 2026-12-23 the owner tested the M6 build on the same Android phone over the Wi-Fi review server and reported it passed; the details of that session are not recorded here.
- Fixed in the M5 release (`88ba14b`) and merged here: Chrome makes no click for a tap while another finger is held, so the classic Intercept, map, camera and cruise-stop buttons ignored taps while steering. They now answer the touch itself. In the Arc HUD a tap on the open map also closes it on the touch, not only on a click.
- Classic HUD in phone landscape (width over 600 px) shows the desktop arrow pad, not the joystick.

## M6 mobile polish (local, 2026-12-23)
Everything below applies to review voyages only (`?s3=` or `?hud=` on a local or Wi-Fi review host). The public game, Season 2 rules, scoring and replay are unchanged.

**End of voyage (the defect from the owner's Android victory screenshot).** Cause: during the closing speech the game splits the screen and reserves up to 58 % of a portrait screen (or 44 % of a landscape one) for seven live leaderboard rows. Review voyages are practice and never load the board, so the panel held about 106 px of content and the rest showed as an empty navy block. The 3D view had already been shrunk to make room. The equipment and joystick also stayed on screen because nothing hid them after docking. Now:
- Review voyages keep the full 3D view during the speech (`game.js` skips the split when the HUD choice is set) and show a compact card: speech status, score, practice note and a 48 px **Skip speech** button. Skip stops only the speech clip and opens the scorecard at once; without it, the speech plays as before.
- Controls are hidden from docking on; the top bar, map and notifications are hidden once the voyage is won or lost. Restart brings everything back.
- Scorecard and defeat: unchanged content and figures; **Sail again** stays pinned at the bottom of the panel (a lost review voyage says **Try again**, see below).

**Controls.** Thumb Arc is the default on touch devices for Season 3 review voyages. Pull-to-refresh, overscroll and pinch zoom are disabled on the sea for review voyages; overlays still scroll.

**Boost.** Normal runs start with zero charges (`&charge=1` is the review option). The Season 3 crate cue says `Boost +1` and the active cue `Boost active · 8s remaining` instead of the Season 2 `Speed ×2`; the toast says `Boost on for 8 seconds. N stored.`. Season 2 keeps its wording. On the Arc HUD: ready Boost is filled amber with a glow, empty is grey with a dashed ring and `0`, active shows the 8 s ring, and a collected charge gives one short pulse. Boost duration, speed, damage, spawn rates and difficulty are unchanged.

**First-time players.** The Arc controls are icons only, unlike Classic's text buttons. On the first voyage in a browser tab, short captions (`Drag to steer`, `Intercept`, `Boost · collect crates`) show for the first 12 s and then fade. No tutorial or extra screen. Existing guidance was already there for the rest: mine distance warning, `Dock on the right: slow to 6 knots and align`, `Auto-docking`.

**Phone on the same Wi-Fi.** `node tools/season3/lan-review.mjs` (port 4195) prints a URL with `?look=public&s3=D&hud=arc` (Variant D, Thumb Arc, zero boost). It listens on the Mac's private Wi-Fi address only, answers private and loopback clients only, checks the Host header, serves `dist/` only and refuses `/api`. The prototype switch stays local-only in the code; the server opens it for its own address alone by editing the two served copies in memory. Stop it with Ctrl+C. The lobby's leaderboard read is refused there (503), as on the localhost review server.

**Checks (headless Chrome emulation unless stated).** `npm test` 52/52 suites, `npm run verify` PASS, `test:replay` PASS (22 voyages). Touch 19/19, layout 11/11 (320×568 to 1440×900 plus both iPhone safe-area cases and rotation), end states 48/48 (Arc and Classic at 390×844, 844×390 and 360×800: no controls at docking, speech, scorecard or defeat; full 3D view with no empty panel during the speech; Skip; restart restores controls; scorecard shows the total). Frame time, in-app browser on the Mac's GPU, 22 s scripted voyage, Arc: 390×844 p95 18.2 ms before and after; 844×390 p95 18.1 ms before, 18.0 ms after; 1320 frames each. Not measured on a phone.

**Known limitations and deferred.**
- One owner phone test after M6 (Android, reported passed). No other phones, no iPhone, and no frame-time measurement on a phone.
- The fixes are review-only. The public game has the same split speech view; there it is normally filled by the live leaderboard, but a public voyage with no board data would show the same empty area. Bringing the end-state changes to the public game would be a separate release decision.
- The speech dialogue is not subtitled during the speech view, as before.
- The 12 s captions show once per browser tab, not once per player.
- The harness reaches the minefield, harbour and loss by moving the ship in the test browser; those screenshots are not natural play.

## M6 addendum: defeat sequence "Our country is winning again" (local, 2026-12-23)
Review voyages only, like the rest of M6. The public game still opens the scorecard at once when the last hull point goes, with the same sound.

**What happens.** On the final hit the run ends exactly as before: `finish()` settles the result once, ranking (where it applies) is finalised then, and the run is never stepped again. `dist/defeat-cinematic.js` then plays a 5.1 s presentation on top of the finished run:
- 0–0.4 s: the existing hit reaction and shake; input off; controls, equipment, map, notes and top bar hidden at once.
- 0.4–1.2 s: the engine fades out (through the sound module's own fader, called from `game.js`; the approved sound module is unchanged), drone beams and lock rings go, the ship coasts on its last speed and the camera pulls back and swings to a three-quarter view (closer in portrait).
- 0.9–2.2 s: the captain turns on deck to face the camera, closes both hands and raises his right fist straight up to the sky; he holds it as the ship goes under, so the raised fist is the last thing above water as the line ends. The game lifts the arm and turns the figure; `captain-v2.js` steadies the elbow, faces the head forward and curls the model's own finger bones (all 30 joints). All of this is off unless the review cinematic asks for it.
- 1.2–2.0 s: bow-first settling with a slight roll to the open-water side; the hull's dry-deck mask is released so the sea floods the deck; spray and bubbles reuse the existing sea-motion spray.
- 2.0–4.41 s: the archive clip `trump-country-winning-again.mp3` plays once, ducking the sea; the subtitle "Our country is winning again." shows even when muted. The ship is about three-quarters under when "again" lands.
- 4.41–5.1 s: the ship is gone; bubbles, two soft rings and about half a second of empty water.
- 5.1 s: the scorecard. Review losses read **MISSION FAILED** / "So much winning.", the cause from the run's own last hit (`FINAL HIT · MISSILE`, `· MINE` or `· DRONE LOCK`), voyage time, metres left to the harbour (1,800 minus the whole metres the scorecard counts), missiles dodged, the unchanged score breakdown, and **Try again**.

The sinking is a visual transform applied after the normal ship pose each frame; the run's coordinates, score and replay data are not touched (checked: a snapshot of the run is identical before and after the sequence). Review voyages keep this clip out of the random captain lines, so it is never heard just before the defeat.

**Skip.** A subtle **Skip ›** (48 px) bottom right; a fresh tap or click anywhere, or Esc, Enter or Space, also skips. Nothing skips in the first 0.45 s, and fingers already on the screen at the hit are ignored, so the last steering or equipment press cannot skip by accident. Skip stops the clip and opens the scorecard at once; Try again works immediately. Hiding the tab or losing focus also jumps to the scorecard; nothing replays on return.

**Review shortcut.** `&defeat=1` (drone lock) or `&defeat=mine` on a review voyage ends it 3 s in through the game's own damage rules. It exists only where the review switch exists (local or the Wi-Fi review server), never on a ranked voyage, and nothing is submitted (review voyages are practice). The Wi-Fi review server prints this link too. Refused requests to it (`/api`, writes) now close their connection, so a client can never reuse a connection that is still sending a refused body (this was the cause of an occasional `socket hang up` in its test).

**Checks (headless Chrome emulation unless stated).** `npm test` 53/53 suites (new `defeat-cinematic-tests.mjs`: timeline, sinking pose, camera, and source rules), `npm run verify` PASS (29 approved assets byte-identical, 120 modules), `test:replay` PASS. `hud-check.mjs defeat` 43/43: drone, mine and missile final hits (the missile is a real salvo after the test browser lowers the hull to one point), boost active at the hit, two fingers held through the hit, map open, muted, Skip in each phase with immediate restart, five defeats in a row, a win after a defeat, landscape, desktop mouse and keyboard, and backgrounding. Touch 19/19, layout 11/11, end states 48/48. Frame time, in-app browser on the Mac's GPU: normal play p95 18.1 ms (390×844) and 18.2 ms (844×390), the same as the committed M6 build; during the sequence p95 18.1 ms in both, worst frame 18.6 ms. Recordings and screenshots are kept locally and not committed. `tools/season3/defeat-video.mjs` records the vertical MP4s (the full sequence, and gameplay from the last seconds before the hit to the scorecard) in headless Chrome, with the game's own sound: a real missile salvo ends the voyage, the recording latency is measured with two marker tones and removed, and the quote lands in the soundtrack within 10 ms of the moment the game starts it. Chrome writes fragmented MP4 with incomplete duration headers; the tool fills them in from the fragments so players show the full length.

**Known limitations.**
- One owner phone test (Android, 2026-12-23, over the Wi-Fi review server, with the raised-fist pose): reported passed. No other phones, no iPhone, and no frame-time measurement on a phone; the detailed checks above are emulation.
- The shortcut and the harness reach the defeat by changing the run in the test browser (hull to one point, or moving onto a mine); the sequence itself then follows from the game's own rules.
- If the browser's audio is not running at 2.0 s (muted, blocked, missing clip or suspended), the clip is not played at all rather than late; the subtitle and timeline carry on and the scorecard arrives on time.
- The public game is unchanged; bringing this sequence to it is a separate release decision.

## M7: Season 3 release candidate (local, 2026-12-24 to 2026-12-25)

**The plain entry is Season 3.** With no query parameters the game runs variant D (mines and stored boost) with no starting boost, the Thumb Arc HUD on every device (see Unified HUD below), the defeat sequence and the M6 victory view, and it asks for a ranked Season 3 ticket. The lobby help names the mines and the stored boost. The Boost button is the only boost counter (the prototype badge text is hidden in the release). Prototype panels, the HUD switch, `&charge=`, the defeat shortcut and the debug handle stay behind review voyages (`?s3=` or `?hud=` on a local host), which remain practice. `?debug=1` on a local host exposes only the read-only debug handle. No marketing capture override exists in the shipped game.js (a test enforces this).

**Defeat sound (M6 closure).** The line "Our country is winning again" now matches the approved reference: it plays normally, then on its trailing "and" (2.082 s into the clip) the dry voice fades out in 0.12 s while a 490 Hz low-passed copy fades in; one last bubble plays at 2.142 s at the game's own output level; the sea comes back at 2.952 s. In cinematic time: under water 4.08 s, bubble 4.14–5.02 s, sea back 4.95 s, scorecard 5.1 s as before. The bubble (`dist/last-bubble.wav`, 48 kHz stereo, 0.874 s, 168 KB) is the approved mix, byte-identical to the reference, made from two CC0 recordings (Freesound 700576 and 717838; the saved source pages show CC0 1.0). No synthetic sound, no new voice, no global filter: the filter exists only on that one voice and both voices are registered with the existing voice list, so mute, Skip, restart, backgrounding and the next voyage stop them like any other clip. `audio.js` is unchanged; the sea's dip is a gain envelope applied only during the moment. Compared with the reference over 2.0–3.1 s: mean envelope difference 1.6 dB, bubble peak −16.9 dB against −16.6 dB; the sea returns about 60 ms more slowly (minor). Before/after recordings with sound are archived with the project media (not committed). If the bubble fails to load, the line still ends under water, without the bubble.

**Backend.** Season 3 board `v22-1`, replay `v22-replay-1`, held behind the server switch `SN_SEASON3` (`off` in production, `preview`, `active`). Submissions are replayed by the rules of the ticket's own version; a Season 2 ticket opened before the cutover remains valid for its 30 minutes. Impossible boosts and invalid replays are refused; scores come only from the server replay; no entry can cross seasons. No migration: the `sn_entries` limits already fit Season 3. Details: `server/BACKEND.md`; rollback: `docs/ROLLBACK.md`.

**Unified HUD and desktop keys (2026-12-26).** Thumb Arc is the HUD on desktops too. Phones and tablets keep the approved layout, unchanged in size and position (the owner's Android test of 2026-12-26 predates this change); on a screen at least 900 × 620 with a mouse or trackpad, the same layout is 1.2× larger and sits 18–22 px off the edges. Keyboard, by physical key (`KeyboardEvent.code`, so a Hebrew or other layout keeps the same keys): ↑ accelerate, ↓ slow down or reverse, ← → steer, W intercept, Space boost. The old WASD, E, Q and F bindings are gone. Keys combine (steering, throttle and equipment at once); a held W or Space acts once per press; Space's keyup is kept from pressing a focused button. The Intercept and Boost buttons carry W and Space badges where a mouse or trackpad exists (`any-pointer: fine`), never on a touch-only phone, and stay clickable. Pressing W or Space flashes its button as a tap does, and the joystick thumb leans with the arrows (presentation only). Lobby help, the pause menu's How to play, the first-voyage hints, toasts and accessibility labels (`aria-keyshortcuts`) name the new keys. Rules, scoring, replay and equipment availability are unchanged: the replay records the resulting controls and actions, not keys.

**Local test environment.** `node tools/season3/rc-server.mjs` serves `dist/` with the real API in `active` mode and an in-memory board, on the Mac's private Wi-Fi address and loopback only, with a "LOCAL TEST" label in the lobby. Its Mac address opens with `?look=public`, because the game draws the old graphics on localhost otherwise. Scores vanish when it stops.

**Playtest.** Questionnaire, real-device checklist and an unexecuted private-preview plan: `docs/SEASON-3-PLAYTEST.md`.

**Checks.** See `docs/VALIDATION.md` (M7 section).

**Known limitations.**
- One owner phone test of the M7 build (Android, 2026-12-26, over the Wi-Fi release-candidate server): reported passed, as a whole rather than item by item against the checklist in `docs/SEASON-3-PLAYTEST.md`. No other phones, no iPhone, and no frame-time measurement on a phone; the detailed checks are emulation and the Mac's browsers.
- A startup hitch of 0.3–0.9 s in the first half-second of a voyage appears in about half the runs on both the M6 and M7 builds (in-app browser, Mac GPU). It predates M7.
- A Season 3 voyage started while the server's switch is `off` is practice (by design), so the client and the switch must go live together.
- The Season 3 board and its client are tested against an in-memory store and the existing database rules; the hosted function and a real PostgreSQL transaction were not run (no deployment authorised).
