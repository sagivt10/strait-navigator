# Strait Navigator: rollback

Updated 2026-12-29 for the M8 release candidate (presentation and entry screen). **M8 is not released.** Production runs Season 3 (M7).

## Known-good state

| | Value |
|---|---|
| In production now | `eef2392` on `main` (Season 3, released 2026-12-27) |
| Before that | `88ba14b` (last Season 2 production build) |
| Season 2 baseline tag | `sn-m04-season2-baseline`, on `084854e` |
| Hosting | Netlify site `strait-navigator`, domain `straitnavigator.com`, deploys from `main` |
| Boards | Live `v22-1` (replay `v22-replay-1`); archives `v21-1` and `v20-1` |

## Rolling back M8

M8 with the mine fix issues `v22-replay-2` on the same board. Publish client and function together. The updated service still processes existing `v22-replay-1` tickets with the previous rules. An older page needs a reload to obtain new ranked tickets. Rolling back to `eef2392` preserves stored scores but its function cannot process pending `v22-replay-2` submissions. Allow active voyages to finish before a planned rollback. No database change.

**Keeping scores in a rollback.** The local branch `rollback/m7-replay2` is production (`eef2392`) with only the mine fix added: the old presentation, with a server that accepts both replay versions. Prefer it to `eef2392` if the new presentation must go but the ranking works. Deploy permalinks no longer reach the ranking (see `server/BACKEND.md`); test a rollback on the production address.

**Fastest: Netlify.**

1. Netlify, site `strait-navigator`, Deploys.
2. Open the production deploy built from `eef2392` and choose **Publish deploy**.
3. Check: `https://straitnavigator.com/entry.css` is gone (404), `/api/leaderboard` returns `"version":"v22-1"` with the same entries, and `?season=v21` and `?season=v20` still answer.

Publishing an old deploy may lock automatic publishing. Unlock it only after Git is reverted too, or the next push to `main` brings M8 back.

**Then Git.** Never force-push and never reset `main`. If M8 was merged as a pull request with merge commit `M`:

```bash
git revert -m 1 M
```

Then `git diff eef2392 HEAD -- dist server netlify supabase netlify.toml` must be empty. Push normally.

**When to roll back:** the page does not start on a common phone or browser; finished ranked voyages are not saved; an ending freezes or never reaches the scorecard. A wording or layout flaw is a normal fix, not a rollback.

Players who already have the page open keep the old version until they reload. That is harmless: both versions use the same voyages and boards.

## Going back to Season 2 (only if Season 3 itself must close)

Season 3 was released on 2026-12-27. It changed gameplay and replay, so this is a bigger step than the rollback above. It is built to be switched off without a database step.

| | Before Season 3 | With Season 3 |
|---|---|---|
| Live board | `v21-1`, replay `v21-replay-1` | `v22-1`, replay `v22-replay-1` |
| Archives | `v20-1` | `v21-1`, `v20-1` |
| Server switch | none (Season 2 only) | `active` by default in the function; `SN_SEASON3` in Netlify overrides it |

**Fastest rollback.** In Netlify, open Deploys and publish the last Season 2 production deploy (commit `88ba14b`): it carries the Season 2 site and function together and needs no setting. To close only the Season 3 ranking, set `SN_SEASON3=off` and redeploy. Either way, the API serves exactly Season 2: `v21-1` is live again, Season 3 tickets are refused, Season 3 entries stay stored and are no longer served.

**Then the client.** Publish the last Season 2 production deploy (it carries the Season 2 client and function together), or revert the Season 3 merge (`git revert -m 1 eef2392`). A Season 3 page left open in a player's browser asks for `?season=v22` tickets; with the switch off it gets 409 `season` and plays practice voyages, with no error. Season 3 replays waiting in an outbox are refused (410 or 409) and dropped, as for any expired ticket.

**Check after a rollback:** `/api/leaderboard` returns `"version":"v21-1"`; `/api/leaderboard?season=v20` returns `"version":"v20-1"`; `POST /api/runs?season=v22` returns 409; `/game.js` equals the Season 2 file.

**What is not lost.** Season 2 entries are never changed by Season 3 (separate `version`). Season 3 entries made before a rollback remain in `sn_entries` with `version = 'v22-1'`; a later re-release serves them again. No DROP, DELETE, TRUNCATE or migration is part of either direction.

**Ticket window during a cutover or rollback.** Tickets carry their board version, and submissions are replayed by that version's rules, so a voyage started on one side of a switch and submitted on the other is still judged by its own season, within its 30 minutes. After the switch to `active`, a Season 2 ticket opened before it remains valid for its 30 minutes; after a rollback to `off`, a Season 3 ticket opened before it can no longer be submitted (409 `version` in either build): the voyage is lost from the board, and that is the price of switching off.
