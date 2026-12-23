# Season 3 prototype: status and next-milestone requirements

Status as of 2026-12-23. Branch `season3-prototype`, based on the M5 candidate `bf87418`, with the released M5 (`88ba14b`, tag `sn-m05-cinematic`) merged in. Local only: not pushed, not deployed.

## Scope (agreed after the Phase B0 review)
- Floating mines: one authored field, Season 2 hull and damage.
- Stored, tap-to-use boost: a boost crate stores a charge (maximum 2), and one tap spends it for 8 s.
- Season 2 hull (2 points) and Season 2 scoring. A mine hit is an ordinary hit: −1 hull point, −700 points.
- Not built: percentage hull, deck equipment, new scoring, production leaderboard or backend changes, migrations.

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
| `tools/season3/hud-check.mjs` | Multi-touch, layout and screenshot harness (headless Chrome over the DevTools protocol, throwaway profile). |

Season 2 is frozen. `dist/logic.js`, `scoring.js`, `replay.js`, the server, the Netlify function and both migrations are byte-identical to `bf87418`, and the tests pin them by hash. With both features off, the Season 3 module reproduces Season 2 voyage by voyage across 126 voyages, and those recordings verify on the Season 2 replay.

## Variants (localhost only)
`?look=public&s3=A|B|C|D`, plus `&charge=1` to start with one stored boost (C and D only). The lobby panel sets the same parameters.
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
- The supply cue still says "Speed ×2" (Season 2 wording). The boost is ×1.84.
- No physical phone has been tested. Only the desktop browser and emulated viewports were checked, for the HUD as well.
- Fixed in the M5 release (`88ba14b`) and merged here: Chrome makes no click for a tap while another finger is held, so the classic Intercept, map, camera and cruise-stop buttons ignored taps while steering. They now answer the touch itself. In the Arc HUD a tap on the open map also closes it on the touch, not only on a click.
- Classic HUD in phone landscape (width over 600 px) shows the desktop arrow pad, not the joystick.

## Requirements for the next milestone: version routing (not implemented)
1. **New versions.** Season 3 gets `BOARD_VERSION` `v22-1` and `REPLAY_VERSION` `v22-replay-1`. Season 2 `v21-1` stays the active board until the official Season 3 release, then moves to the archive selector next to `v20`. No historical score is changed or removed.
2. **Server routes by version.** `server/api.js` validates a ticket and replay with the rules of the ticket's own version: frozen `logic.js` / `replay.js` for `v21`, Season 3 rules for `v22`. A `v21` ticket opened before the cutover should remain submittable until its 30-minute TTL expires, instead of returning 409. The client's handling of a 409 on a queued `v21` run must be checked before the cutover.
3. **Season 3 replay protocol.** Season 3 adds a boost event `['b']` beside `['i']`. Mines need no event, because they are deterministic from the run. The replay must reject an impossible boost, as it already rejects an impossible interception.
4. **No schema change while health stays 0–2.** The existing `sn_entries` constraints accept Season 3 runs. `verified_run` can carry `minesHit` and `boostsUsed` as extra JSON keys.
5. **Release gate.** Season 2 voyages recorded before the cutover verify unchanged after it (the 126-voyage equivalence check plus the Season 2 replay suite). A `v22` voyage never appears on the `v21` board, and the reverse.
