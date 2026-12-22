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
