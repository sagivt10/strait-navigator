# Season 3 prototype: status and next-milestone requirements

Status as of 2026-12-22. Branch `season3-prototype`, based on the M5 candidate `bf87418`. Local only: not pushed, not deployed.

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

Season 2 is frozen. `dist/logic.js`, `scoring.js`, `replay.js`, the server, the Netlify function and both migrations are byte-identical to `bf87418`, and the tests pin them by hash. With both features off, the Season 3 module reproduces Season 2 voyage by voyage across 126 voyages, and those recordings verify on the Season 2 replay.

## Variants (localhost only)
`?look=public&s3=A|B|C|D`, plus `&charge=1` to start with one stored boost (C and D only). The lobby panel sets the same parameters.
- A: original M5 gameplay.
- B: mines only.
- C: stored boost only.
- D: mines and stored boost.

All four are practice: no ranked ticket is requested and nothing is submitted. On any other host, or without `?s3=`, the game is the M5 candidate.

## Open issues
- The mine field's effect on win rate is not yet measured with people. The autopilot is tuned to Season 2 timing, so its win rates mostly reflect arrival-time shifts at the next drone pair.
- Boosting at missile warnings looks like the dominant use of the stored boost (autopilot: 27/40 wins vs 22/40 for A). Owner play should confirm or refute this.
- The supply cue still says "Speed ×2" (Season 2 wording). The boost is ×1.84.
- No physical phone has been tested. Only the desktop browser and a 375×812 emulated viewport were checked.

## Requirements for the next milestone: version routing (not implemented)
1. **New versions.** Season 3 gets `BOARD_VERSION` `v22-1` and `REPLAY_VERSION` `v22-replay-1`. Season 2 `v21-1` stays the active board until the official Season 3 release, then moves to the archive selector next to `v20`. No historical score is changed or removed.
2. **Server routes by version.** `server/api.js` validates a ticket and replay with the rules of the ticket's own version: frozen `logic.js` / `replay.js` for `v21`, Season 3 rules for `v22`. A `v21` ticket opened before the cutover should remain submittable until its 30-minute TTL expires, instead of returning 409. The client's handling of a 409 on a queued `v21` run must be checked before the cutover.
3. **Season 3 replay protocol.** Season 3 adds a boost event `['b']` beside `['i']`. Mines need no event, because they are deterministic from the run. The replay must reject an impossible boost, as it already rejects an impossible interception.
4. **No schema change while health stays 0–2.** The existing `sn_entries` constraints accept Season 3 runs. `verified_run` can carry `minesHit` and `boostsUsed` as extra JSON keys.
5. **Release gate.** Season 2 voyages recorded before the cutover verify unchanged after it (the 126-voyage equivalence check plus the Season 2 replay suite). A `v22` voyage never appears on the `v21` board, and the reverse.
