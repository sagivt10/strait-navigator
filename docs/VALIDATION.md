# Validation report — 2026-11-05


## Launch candidate (2026-12-29, branch `release/season3-m8`)

M8 plus the mine fix, and these launch fixes:

- **Start button.** It stays disabled ("Loading the game…") until the game is ready. If a game file cannot download or start, a panel says so and offers "Try again". After 25 s of loading a note offers a reload. A graphics context lost for more than 4 s is reported too (`dist/boot.js`).
- **Preview deployments cannot reach the ranking database** (`netlify/functions/leaderboard.mjs`), whatever secrets they hold.
- **Public nicknames.** Web addresses, long numbers and common slurs are stored under the default name; the voyage still counts (`server/name-filter.js`).
- **Link preview** image and tags.

Checked locally on a Mac, headless Chrome and Node, against `rc-server.mjs` and its in-memory ranking: see the pull request for the counts. Not checked: a physical phone, Safari, the hosted function, real PostgreSQL concurrency.

## M8 release candidate (2026-12-29)

Local only, on a Mac, headless Chrome with emulated phones. No physical phone, no iPhone, no hosted preview.

- `npm test` 59/59 suites (new: `ending-camera-tests.mjs`); `npm run verify` PASS, 29 approved assets byte-identical.
- `hud-check.mjs`: `endings` 24/24 (framing, waterline, closed hands, reset, at three sizes), `entry` 40/40 (six sizes, first and returning visit), `win` 9/9 (a whole ranked voyage won with real key presses, same score in the page, the scoring module and the board; archives), `save` 7/7 (lost connection, retry, reload, the same voyage twice, a changed copy refused, practice without the service, mute), `defeat` 51/51, `all` 30/30, `keys` 23/23, `rc` 15/15, `soak` 5/5.
- One check was rearranged, not relaxed: `defeat` takes its "sinking" picture at 1.5 s instead of 1.8 s. A capture freezes the page for about 0.3 s, and the closer view made it run into the line at 2.0 s. All limits are the same. Without captures the line comes at 2.016 s before M8 and 2.017 s with it.
- Frame times through the defeat, phone size: 16.7 ms median, 16.8 ms worst, before and after.
- `node tools/season3/load-check.mjs`: the real ranking code on loopback with the in-memory store; 1 to 200 players at once, 900 genuine voyages, no errors, every accepted voyage stored once. This is the capacity of the code on one Mac, not of Netlify or the database.
- Not verified: real phones; the hosted function under load; concurrent submissions on a real PostgreSQL (none available locally).

## Passed locally

- `npm test`: **36/36 test suites passed**. Includes all 31 inherited v20 gameplay/presentation suites, replay tests, browser-client tests, ranked flow integration, server API tests and legacy migration preparation tests.
- Replay coverage: **22 complete real simulation trajectories** at 20/30/60/120/240 fps and mixed zero/variable frame times. Server replay exactly reproduces local state and score, including 30 ordered interceptions, 40 physical supply pickups, docking progress, wins and losses. This is simulated steering, not human playtesting.
- Backend: **9 tests** with injected in-memory store, including actual replays, client score spoofing, run token separation, same-name multiple voyages, exact concurrent retry, changed-payload conflict, uncertain committed write recovery, wall-clock/expiry/version bounds, payload caps, rate handling and secret-key header format.
- Client: outbox per run without last-three eviction, lost response retries, expired receipt reconciliation, blocked/full storage fallback, throwing IndexedDB getter safety, server-seed integration, repeated Start, Help and blur while connecting, stale response isolation, real rank announcements and escaped nicknames.
- Replay time/event/encoded-byte caps turn an ongoing run visibly into practice. Existing physical gameplay does not change.
- Legacy import preparation: **11 tests**, strict source identity, exact raw data preservation, explicit conversions, duplicate/rejected row accounting, unchanged reruns, changed-key conflicts and safe review-SQL escaping.
- Supplied legacy exports: all 100 ordinary + 15 daily rows prepared, no rejected/duplicate rows. Original score sums: 529158 and 117697. This does not establish complete live-source counts. Zero times and scores are preserved rather than guessed.
- Browser smoke test of local static preview: leaderboard unavailable state contains no fabricated rivals; Refresh remains usable; privacy page renders. The browser reports WebGL unavailable, so the full sea/game renderer was not validated there.
- Independent code review checked replay, SQL authorization/idempotency, ranking, outbox and legacy separation boundaries.

`npm run verify` additionally checks byte hashes of untouched approved v20 files/assets and parses all JavaScript modules. `docs/V20-BASELINE.json` records those hashes. Gameplay `logic.js` and `scoring.js`, all models/audio and unmodified visual controllers are byte-identical to the approved v20 bundle. UI/backend-related additions are intentional.

## Not run here; required before production cutover

- Real PostgreSQL migration, Supabase grants/RLS smoke test and two-client transaction concurrency. There is no local PostgreSQL binary or authorized database connection in this preparation environment. Run the included SQL smoke checks in staging.
- Netlify function bundling, deployed route rewrites/path configuration and real server-only environment secrets. A static server cannot prove these paths. Use a complete Functions deployment, not static drag-and-drop.
- Actual live-source schema/count confirmation for the old tables. CSV headers and data do not prove SQL types, defaults, keys, grants or RLS. Confirm the project/table identity and complete exports before applying the prepared legacy SQL.
- Legacy archive DDL and data import. No SQL was executed. Private import files are supplied separately from source; never put them in Git, dist or Netlify.
- Physical phone/GPU performance, mobile controls and audible playback. Existing automated/headless tests do not replace these checks.

## Scope and limits

No new hosting project, login, deployment, DNS change, database mutation, credential creation or external infrastructure change was performed. No existing old-game row was changed. Verification is replay feasibility, not proof of human play: bots, assisted inputs and nickname impersonation remain possible. No best-per-player policy or retry penalty was introduced.

# Validation report — M7 Season 3 release candidate, 2026-12-25

Local only. Nothing was deployed, pushed or written to a production service. "Headless" means headless Chrome on the Mac over the DevTools protocol with touch emulation; "in-app browser" means the desktop app's browser on the Mac's GPU. Neither is a phone.

## Automated

- `npm test`: **57/57 suites**. New: `season3-backend-tests.mjs` (version switch, 168 recorded Season 3 voyages replayed by the server with identical scores, including 57 mine hits and 137 boosts; impossible boosts and malformed replays refused; deterministic mines; off, preview and active modes; cross-season refusal; pre-cutover Season 2 tickets; queued Season 2 outbox items), `release-integration-tests.mjs` (the shipped game.js: ranked Season 3 entry, empty boost refused and not recorded, natural loss with the defeat sequence before the scorecard, v22 replay re-sails to the same score, Try again, a boost the voyage never earned refused by the replay check), `rc-server-tests.mjs` (test server and in-memory store), `defeat-audio-tests.mjs` (timing, envelopes, voice lifecycle, missing bubble, asset hash). The shared Season 2 integration suites run game.js in its Season 2 configuration.
- `npm run verify`: PASS, 29 approved assets byte-identical, 129 modules parse. `npm run test:replay`: PASS (22 voyages, 20–240 fps). Season 2 rules, replay and migrations pinned by hash; 126 voyages: Season 3 with both features off equals Season 2 and verifies on the Season 2 replay.
- `node --test server/api.test.js`: 10/10.

## Correction: graphics used by the localhost checks (2026-12-27)

On localhost the game draws the old Season 2 graphics unless `?look=public` is given. The release-candidate server's Mac address did not add it, so these earlier runs used the old graphics: `hud-check.mjs rc`, `soak` and `keys`, their screenshots, and the "M7 release entry (Classic, mouse)" performance row. The Wi-Fi address (the owner's phone test), `all`, `defeat` and the two Arc performance rows used the new graphics and stand.

- The server now redirects the Mac's plain address to `?look=public`; `rc-server-tests.mjs` checks it, and `rc` and `keys` assert that the modelled captain and patrol vessel load.
- Rerun in the new graphics: `keys` 23/23, `rc` 15/15, `soak` 5/5 (six voyages, no console errors, no voices left, heap 14.7 → 15.9 MB, 413 page nodes throughout), `npm test` 57/57.
- `hud-check.mjs perf`, desktop release entry with the Thumb Arc HUD, 1440×900 at DPR 2, headless Chrome on the Mac GPU, 20 s of sailing, 2 runs: median 16.7 ms, p95 16.7–16.8 ms, p99 16.8 ms.

## Unified HUD and desktop keys (2026-12-26)

- `npm test` 57/57 after the change; `npm run verify` and `npm run test:replay` PASS. `release-integration-tests.mjs` section 5: arrows + W + Space combine without interrupting throttle or steering; held and auto-repeated keys act once; the Hebrew layout (key text `׳`, code `KeyW`) intercepts; WASD, E, Q and F do nothing; Space's keyup is prevented during a voyage. `integration-tests.mjs` now intercepts with W.
- `hud-check.mjs keys` 21/21, real key events through headless Chrome with no touch, at 1440×900 and 1280×800 on the release entry: Thumb Arc on the desktop; ↑ + ← together with the thumb leaning; W while accelerating and turning (a real intercept, button flash, movement kept); held W once; Hebrew W; Space during a right turn (boost on, one charge); legacy keys inert; ↓ reverses; a mouse click on Boost; 1.2× layout off the edges. Phone 390×844 with touch: approved sizes and positions unchanged (Intercept 58 px at 24 px from the left, joystick 120 px), no key badges or key hints.
- `hud-check.mjs rc` 14/14 (desktop now expects Thumb Arc with W and Space badges; phone shows none), `all` 30/30, `defeat` 51/51.
- Screenshots: desktop lobby, start, intercept and boost-in-a-turn at both sizes; phone portrait and landscape (review folder, not committed).
- Frame time with the Arc HUD at desktop size: see the correction above.

## Browser checks (headless, against the release-candidate server)

- `hud-check.mjs rc` 12/12: plain entry with no panels, HUD switch or debug handle; Thumb Arc on touch and (before the unified HUD) Classic with a mouse; ranked Season 3 voyage ends through the rules alone; defeat line with its underwater ending; the server re-sailed the replay and saved it with the same score; Try again; `&defeat=1` and `&charge=1` ignored outside review voyages; landscape; review voyages still practice.
- `hud-check.mjs all` 30/30 (multi-touch, layout at eight sizes, safe areas, rotation). `hud-check.mjs defeat` 51/51 (drone, mine and missile defeats; muted; Skip in each phase with immediate restart; five defeats in a row with no voices left; a win after a defeat; landscape; desktop; backgrounding; audio: two voices at the line, sea under at 4.4 s, sea back at 5.05 s, no voices at the scorecard).
- `hud-check.mjs soak` 5/5: six consecutive ranked voyages in one page, each verified and saved; no console errors or exceptions (after adding an empty favicon link; the page used to request a missing `favicon.ico`); no voices left at any scorecard; heap after forced GC 12.3 → 12.2 MB; page nodes constant (406) apart from one leaderboard row per saved voyage; listeners constant (131).

## Performance (in-app browser, Mac GPU, 472×717 viewport at DPR 2, same scripted voyage, 25 s of sailing)

| Build | Runs | Median | p95 | p99 | Worst (excluding start hitch) |
|---|---|---|---|---|---|
| M6 (`season3-prototype`), Arc review voyage | 3 | 16.7 ms | 17.3–17.4 ms | 17.6 ms | 17.7–33.3 ms |
| M7, Arc review voyage | 3 | 16.7 ms | 17.3 ms | 17.6 ms | 17.7 ms |
| M7 release entry (Classic, mouse), old graphics: superseded, see the correction above | 2 | 16.7 ms | 16.8 ms | 17.3 ms | 17.5–33.3 ms |

- Desktop p95 target ≤ 20 ms: met. No difference between M6 and M7.
- In about half the runs of both builds, one 0.3–0.9 s stall happens in the first half-second of the voyage. It predates M7 and is listed as a known issue.
- Page load to the load event: 340–414 ms (M6) and 347–387 ms (M7) from a local server; not representative of a network.
- Download size: `dist/` grows by 180,228 bytes (+0.8 %), of which the bubble is 167,942 bytes.
- The M6 document's 18.1–18.2 ms p95 was measured at 390×844 and 844×390; this comparison uses one viewport for both builds on the same day.

## Not done here

- One owner phone test only (Android, 2026-12-26, over the Wi-Fi release-candidate server): reported passed, as a whole rather than item by item against the real-device checklist in `docs/SEASON-3-PLAYTEST.md`. No other phones and no iPhone.
- No frame-time measurement on a phone.
- The hosted Netlify function and a real PostgreSQL transaction for Season 3 were not exercised (no deployment authorised). The database rules were applied through an in-memory store that mirrors `sn_submit`.
