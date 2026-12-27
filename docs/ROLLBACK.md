# Strait Navigator: rollback

Prepared on 2026-12-22 for the cinematic release. **No release has been pushed**, so nothing needs rolling back yet. Use this when a release goes out.

## Known-good state

| | Value |
|---|---|
| Remote `main` before the release | `084854e81197e6822491a871769a5d459448f0ec` (verified with `git ls-remote` on 2026-12-22) |
| Baseline tag | `sn-m04-season2-baseline`, annotated, on that commit |
| Production | Netlify site `strait-navigator`, custom domain `straitnavigator.com`. Every JavaScript, CSS and JSON file served on 2026-12-22 equals `084854e`; the three HTML pages differ only by Netlify's rewriting of links. |
| Previous deploy ID | Not available without Netlify access. Find it in Netlify, Deploys: the last published production deploy built from `084854e` |
| Boards | Active `v21-1`, archived `v20-1`, replay `v21-replay-1`. Tables `sn_runs`, `sn_entries`, `sn_rate_limits` |

## Fastest recovery: Netlify

1. Netlify, site `strait-navigator`, Deploys.
2. Open the last production deploy built from `084854e` and choose **Publish deploy**.
3. Check `https://straitnavigator.com/game.js` equals `git show 084854e:dist/game.js`, `/api/leaderboard` returns `"version":"v21-1"`, and `/api/leaderboard?season=v20` returns `"version":"v20-1"`.

This restores the site and its function together. Automatic publishing may need to stay locked in Netlify until Git is also reverted, or the next push to `main` will publish again.

## Git recovery

Never force-push and never reset `main`. Revert instead, then push normally:

- If the release went out as one release commit `R` on top of `084854e`:

  ```bash
  git revert --no-edit R
  ```

- If it went out as the full branch, revert the whole range newest first:

  ```bash
  git revert --no-edit 084854e81197e6822491a871769a5d459448f0ec..R
  ```

After the revert, `git diff 084854e81197e6822491a871769a5d459448f0ec HEAD -- dist server netlify supabase` must be empty except for documentation. Leave the tags in place.

## Database

The release changes no backend file, schema or migration. The previous backend works with the unchanged database, so a rollback needs no database step. Do not run DROP, TRUNCATE or any migration as part of a rollback.

## Risks during a release or rollback

- Ranked tickets last 30 minutes. A voyage started on one version and submitted after a switch is still valid, because gameplay, scoring and replay code are identical on both sides.
- Replays waiting in a player's browser outbox use `v21-replay-1` on both versions and are accepted either way.
- Players with the page already open keep the old scripts until they reload. That is harmless for the same reason.
- If a future release changes gameplay, scoring or replay, this no longer holds: it needs a new board and replay version (a Season 3), and a rollback must then also keep the two seasons apart.

## Season 3 (M7 release candidate): additional rollback steps

Approved for release on 2026-12-27. The Season 3 release changes gameplay and replay, so the "identical on both sides" assumptions above no longer hold. It is built to be switched off without a database step.

| | Before Season 3 | With Season 3 |
|---|---|---|
| Live board | `v21-1`, replay `v21-replay-1` | `v22-1`, replay `v22-replay-1` |
| Archives | `v20-1` | `v21-1`, `v20-1` |
| Server switch | none (Season 2 only) | `active` by default in the function; `SN_SEASON3` in Netlify overrides it |

**Fastest rollback.** In Netlify, open Deploys and publish the last Season 2 production deploy (commit `88ba14b`): it carries the Season 2 site and function together and needs no setting. To close only the Season 3 ranking, set `SN_SEASON3=off` and redeploy. Either way, the API serves exactly Season 2: `v21-1` is live again, Season 3 tickets are refused, Season 3 entries stay stored and are no longer served.

**Then the client.** Publish the last Season 2 production deploy (it carries the Season 2 client and function together), or revert the Season 3 release commit as described above. A Season 3 page left open in a player's browser asks for `?season=v22` tickets; with the switch off it gets 409 `season` and plays practice voyages, with no error. Season 3 replays waiting in an outbox are refused (410 or 409) and dropped, as for any expired ticket.

**Check after a rollback:** `/api/leaderboard` returns `"version":"v21-1"`; `/api/leaderboard?season=v20` returns `"version":"v20-1"`; `POST /api/runs?season=v22` returns 409; `/game.js` equals the Season 2 file.

**What is not lost.** Season 2 entries are never changed by Season 3 (separate `version`). Season 3 entries made before a rollback remain in `sn_entries` with `version = 'v22-1'`; a later re-release serves them again. No DROP, DELETE, TRUNCATE or migration is part of either direction.

**Ticket window during a cutover or rollback.** Tickets carry their board version, and submissions are replayed by that version's rules, so a voyage started on one side of a switch and submitted on the other is still judged by its own season, within its 30 minutes. After the switch to `active`, a Season 2 ticket opened before it remains valid for its 30 minutes; after a rollback to `off`, a Season 3 ticket opened before it can no longer be submitted (409 `version` in either build): the voyage is lost from the board, and that is the price of switching off.
