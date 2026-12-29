# Season 3 private playtest package

Prepared on 2026-12-25 for the M7 release candidate. **Nothing here has been sent, deployed or shared.** No one has been contacted. The plan below waits for Sagiv's approval.

## 1. Who and how

- 5 to 10 players, chosen and invited by Sagiv personally. Mix: at least two people who never played Strait Navigator, at least two Season 2 players, at least three on phones (Android and iPhone), at least one on a computer.
- Each player plays at least three voyages, then answers the questionnaire. About 15 minutes in all.
- No analytics, tracking scripts, accounts or sign-up. The only data is what players type into the questionnaire, plus their own scores on the private test board.
- Questionnaire tool: whatever Sagiv already uses (a plain message reply is enough). Nothing is collected automatically.

## 2. What to tell players (send as is)

> Thanks for trying the next season of Strait Navigator before anyone else. It's a private test version, so scores may be wiped.
> Play at least three voyages: win or lose, it doesn't matter. Please don't read any instructions beyond what the game shows you; we want to see what is clear on its own.
> Then answer the questions below. Short answers are fine. Honest is better than kind.

## 3. Questionnaire (English)

Device and setup
1. What did you play on? (phone model or computer and browser)
2. Portrait, landscape, or both?

Controls
3. How easy was it to steer? (1 = very hard, 5 = very easy) What, if anything, got in the way?
4. Did you ever press something by accident? What, and when?
5. On a phone: could you steer and use Intercept or Boost at the same time? Did it feel natural?

Objective
6. In your own words, what is the goal of a voyage?
7. Was it clear how far you were from the harbour?

Mines
8. Did you notice the sea mines before hitting one? (yes, sometimes, no)
9. When you hit a mine, was it clear that the mine was what hit you?

Stored boost
10. Did you understand that boost crates are stored for later, not used at once? When did you realise?
11. Did you know when you had a boost ready, and when you had none?

Boost decision
12. Did you ever save a boost for a better moment? Where did you use it, and why there?
13. Was the Boost button where your thumb or hand expected it?

Cause of death
14. When a voyage ended, did you know what sank you? (drone, missile, mine, other)
15. Did the defeat scene feel too long, too short, or right? Did you skip it?

Docking
16. Did you reach the harbour? If yes, was it clear how to dock (slow down)? If no, how far did you get?

Fairness
17. Did any loss feel unfair? Describe the moment.
18. Did the score at the end make sense to you?

Replay
19. After your last voyage, did you want to play again? (1 = not at all, 5 = immediately) Why?

Sharing
20. Would you show or send this game to a friend? What would you say about it?

Open
21. One thing to change before release?
22. Anything that broke, froze, or looked wrong? (please describe, a screenshot helps)

## 4. Real-device checklist (for Sagiv, before inviting anyone)

Desktop emulation and headless tests do not replace these. Record each as pass, fail or not tested, with the phone model and browser.

Android phone (Chrome), on the private Wi-Fi review server:
- [ ] The page opens with no query parameters; the lobby shows the LOCAL TEST label and no prototype panel.
- [ ] Thumb Arc HUD appears; steering on the right, Intercept and Boost on the left.
- [ ] Steer with the right thumb while tapping Intercept with the left; then while tapping Boost.
- [ ] Boost with zero charges shows "No boost stored" and nothing else happens.
- [ ] Collect a boost crate: the Boost badge shows 1; one tap runs the boost for 8 s; the badge returns to 0.
- [ ] Mines are visible ahead in daylight; the "Mines ahead" warning appears before the field.
- [ ] A mine hit removes one hull point, with hit feedback.
- [ ] Defeat: the ship sinks, the captain faces the camera with a raised fist, the line ends underwater, one last bubble, then the scorecard. Sound is clean, no crackle.
- [ ] Skip during the defeat (in each phase: sinking, line, after the bubble): the scorecard opens at once and the sound stops.
- [ ] Try again starts a new ranked voyage at once, with no sound left from the previous one.
- [ ] Mute before a defeat: no defeat sound at all; unmute: the next voyage sounds normal.
- [ ] Switch to another app during the defeat and come back: scorecard shown, no sound replay.
- [ ] Rotate to landscape mid-voyage and back: HUD stays inside the screen and off the notch.
- [ ] Reach the harbour once: victory speech, then the scorecard; Sail again works.
- [ ] The scorecard says "Replay verified" and the voyage appears on the test leaderboard.
- [ ] Five voyages in a row: no slowdown, no growing delay, no heat warning.

iPhone (Safari), if available: the same list, plus the safe areas (notch and home indicator) in both orientations and audio after the silent switch is toggled.

Computer (Chrome, and Safari or Firefox if available):
- [ ] Thumb Arc HUD, a little larger than on the phone; W and Space badges on Intercept and Boost; both buttons work with a mouse click.
- [ ] Hold ↑ and ← (or →) together, then press W: the ship keeps accelerating and turning while it intercepts.
- [ ] Collect a boost crate, then press Space during a turn: the boost starts and the turn continues. Holding Space uses one charge only.
- [ ] Switch the keyboard to Hebrew: arrows, W and Space still work.
- [ ] ↓ slows down, then reverses. Esc pauses; Esc, Enter or Space skip the defeat.

## 5. Private preview deployment plan (not executed)

Goal: let 5 to 10 invited players reach the release candidate on their own phones, with a Season 3 board that is not the public one and with production untouched.

Recommended: **a separate Netlify site and a separate Supabase project**, both on free tiers, created by Sagiv.
1. Sagiv creates a new Supabase project for the preview (never the production project) and applies `supabase/migrations/202611050001_leaderboard.sql`, then runs `supabase/smoke.sql`. Same schema; no migration is needed for Season 3.
2. Sagiv creates a new Netlify site from the `season3-m7` branch (manual deploys only, no automatic publishing from `main`), with server-only environment variables: the preview project's `SUPABASE_URL` and `SUPABASE_SECRET_KEY`, a new random `LEADERBOARD_RATE_SALT`, and `SN_SEASON3=active`.
3. Optional privacy: Netlify site password protection (a paid feature on some plans; skip if it costs anything), or simply an unlisted URL shared only with the invited players.
4. Checks after the preview deploy: `/api/leaderboard` returns `v22-1`; `POST /api/runs?season=v22` returns a `v22-replay-2` ticket; one real voyage by Sagiv shows "Replay verified"; production `straitnavigator.com` still returns `v21-1`.
5. After the playtest: export the questionnaire answers, then delete the preview site and pause or delete the preview Supabase project. Nothing from the preview moves to production.

Not recommended: a Netlify deploy preview on the production site (it would share production environment variables unless they are scoped away), or `SN_SEASON3=preview` in production (it would open Season 3 tickets on the production database before release approval).

Cost: none expected on free tiers. If any step asks for payment, stop and decide first.

Alternative with no deployment: the private Wi-Fi review server (`node tools/season3/rc-server.mjs`) for players in the same place as Sagiv's Mac, one at a time or together on the same Wi-Fi. Scores live only in memory and vanish when it stops.
