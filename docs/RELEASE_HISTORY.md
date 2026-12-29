# Strait Navigator: release history

Only versions that can be found in this repository are listed. Dates are commit dates. Nothing here was rebuilt or reconstructed.

| Milestone | Version found | Date | Tag |
|---|---|---|---|
| M0 The Beginning | `f709c1f` (first commit) to `3d0a1ab` (last 2D commit) | 2026-04-12 to 2026-04-13 | Proposed only |
| M1 Going 3D | Not in this repository | Unknown | None |
| M2 The Playable Game | Not in this repository | Unknown | None |
| M3 Competitive Era (v20) | `47e0239`, merged to `main` as `aff608f`; lobby added in `42e7757` | 2026-11-05 to 2026-11-06 | Proposed only |
| M4 Season 2 (v21) | `084854e81197e6822491a871769a5d459448f0ec` | 2026-11-27 | `sn-m04-season2-baseline` |
| M5 Cinematic Evolution | The release commit on top of M4 (see `git log`) | 2026-12-22 | `sn-m05-cinematic`, once released |
| M6 Season 3 prototype and mobile polish | Local branch `season3-prototype` (not released) | 2026-12-22 to 2026-12-24 | None |
| M7 Season 3 | `eef2392` on `main`, from branch `season3-m7` | 2026-12-24 to 2026-12-27 | None; proposed `sn-m07-season3` |
| M8 Presentation and entry screen | Local branch `m8-presentation` (release candidate, not released) | 2026-12-29 | None |

## M0: The Beginning

- React 19 and Vite 8 single-page game with a 2D board, ten levels, a daily challenge, drones, interception and scoring.
- Backend: the browser writes scores directly to two Supabase tables (`scores`, `daily_scores`) with the public key, configured through `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. No server validation, no replay.
- Reproducibility: needs `npm install` and a Vite build. Not run for this document. Without the two settings the leaderboard calls fail; whether the game itself then stays playable was not checked.

## M1 and M2

No commit between `3d0a1ab` (2D) and `47e0239` (v20, already 3D) exists in this repository, and no archive of those versions was found locally. They are recorded as missing, not reconstructed.

## M3: Competitive Era (v20)

- Three.js game in plain ES modules, no build step: patrol ship, captain, drones, missiles, supplies, interception.
- Backend: Netlify function `/api` with Supabase tables `sn_runs`, `sn_entries`, `sn_rate_limits`. Each completed ranked voyage is re-simulated on the server from its replay.
- Board `v20-1`, replay `v20-replay-1`, package 20.1.0. The board stays readable as the archived season.
- Runs offline in practice mode from a static server.

## M4: Season 2 (v21), the pre-cinematic baseline

- Cruise steering, paced encounters and an itemised score ledger.
- Board `v21-1` (active), replay `v21-replay-1`, archived board `v20-1` still served. Package 21.0.0. No schema change from M3.
- Equal to public `main` and, apart from Netlify's rewriting of page links, to every text file served in production on 2026-12-22.
- Runs offline in practice mode from a static server. All checks pass.

## M5: Cinematic Evolution

- Adds a cinematic coast, dynamic sea, modelled vessel and scenery, a larger captain with a close camera, a skippable course introduction, impact feedback, and redrawn missiles and supply drops.
- All of it is cosmetic and on by default. `?look=classic` shows the M4 look. Review tools (comparison keys, review panels, per-feature options) exist on `localhost` only.
- Gameplay, scoring, replay and backend files are byte-identical to M4. 126 recorded voyages give identical results through the M4 and M5 replay code.
- Models: patrol vessel, drones, launchers, harbour houses, cranes, dhows and the captain were generated with Tripo AI and reduced for the web; each has a desktop and a phone version. About 11.8 MB is downloaded on a computer and 5.7 MB on a phone.
- Runs offline in practice mode from a static server.

## M6: Season 3 prototype and mobile polish (local only)

- Season 3 rules behind a local review switch: one floating mine field, and a stored, tap-to-use boost (boost crates store up to 2 charges; one tap gives 8 s). Season 2 hull (2 points) and Season 2 scoring; a mine hit is an ordinary hit.
- Thumb Arc mobile HUD: steering on the right, Intercept and Boost on the left, two-handed simultaneous touch, one notification stack.
- Cinematic defeat sequence (the ship sinks, the captain faces the camera with a raised fist, a final archive line), and a mobile victory sequence with the scorecard after the speech.
- Practice only. Never on the public site.

## M7: Season 3 (approved for public release 2026-12-27)

- The plain entry runs Season 3 (variant D: mines and stored boost, no starting boost) with the Thumb Arc HUD on phones and desktops alike. Ranked on the new Season 3 board.
- Desktop keys, by physical key so any keyboard layout works: arrows sail and steer, W intercepts, Space boosts; keys combine, and the equipment buttons show their key.
- Defeat sound: the final line ends underwater on its trailing word, followed by a single last bubble (an approved mix of two CC0 recordings), then the scorecard. Mute, Skip, restart and backgrounding stop it cleanly.
- Backend: board `v22-1` and replay `v22-replay-1` beside Season 2, routed by each ticket's own version and open by default in the deployed function; `SN_SEASON3=off` closes it. Season 2 becomes a read-only archive. No database migration.
- Prototype panels and review tools stay behind the local review switch. A local test server with an in-memory leaderboard (`tools/season3/rc-server.mjs`) is for private testing only.
- Checked by the automated suites, browser checks on the Mac and one owner test on an Android phone (2026-12-26).

## M8: Presentation and entry screen (release candidate, not released)

- Defeat: the impact stays on the gameplay camera, then a close three-quarter view holds the captain's face and the waterline through the last line, then the empty water as before. Timing, sound and Skip unchanged. With "reduce motion" on, the earlier wide view stays.
- Victory: the captain's whole figure, close, clear of the score card, with both hands closed through the dance. Hands open again on restart.
- Entry screen: the live sea behind a title, one name, Start voyage, How to play and Leaderboard. A first visit shows one line of controls for the device in use. The leaderboard loads when it is opened.
- Privacy page: names boosts and drops an old version number.
- No change to rules, scoring, replay, boards, server, database or hosting settings. No new assets.
