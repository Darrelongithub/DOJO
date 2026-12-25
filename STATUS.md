# Status

**Phase 1 (controller layer, Pad Lab):** built, waiting for a test on the real pad.
**Phase 2 (player, ball, pitch, tuning panel):** built, waiting for the feel test.
**Phase 3 (Combo Forge, Power Lab, saved progress, rule-based coach):** built. The owner was busy and asked for work to go on without the Phase 1 and 2 tests, so all three phases still need a real pad.
**Next:** Phase 6 pitch drills should wait for the feel test, because they are built on it. Phase 4 (AI coach) can go ahead and needs free Groq and Gemini keys to try for real.

## Feel test

Play on the Pitch tab for five minutes. Then answer: is moving fun on its own? Do shots go where you meant? Does sprinting feel risky but worth it? Anything off, open Tune the feel, or just say what felt wrong.

## Pad test

1. Plug in by USB, start DOJO, press a button.
2. Checklist tab: do everything on the list, switching between Attacking and Defending. Goal: all 62 ticked.
3. Settings, Measure drift with your hands off the pad. Test rumble.
4. Pull the cable out mid-press and plug it back in. Nothing should stay stuck.
5. Note any time DOJO names the wrong action. That matters most.

## Checked by machine, not on hardware

Unit tests cover every action at 4 ms and 16.7 ms sampling, near misses, overlaps, random mashing and an oddly wired pad. The browser test uses a simulated pad. No real DualShock 4 has touched this yet.

## Training test

1. Train tab, do two sets of combos. Get some wrong on purpose: does it name what you really did?
2. Refresh the page. Your numbers should still be there.
3. Do another set. The ones you missed should come up more.
4. Do Power by feel until the bar disappears.
5. Once three moves are ready, play Chains and Pressure. Is the clock too harsh, too soft or about right?

## How the overload works

- **Combos:** the first 10 hint-free tries of a move set your target, just under your own median. After every 10 more, 8 or more inside it tightens it by 7%; 4 or fewer eases it by 7%. "Solid" still uses the fixed Target time in Settings.
- **Chains:** 2 to 4 moves in a row over nine levels. Seven of eight inside the time moves up, three or fewer moves down.
- **Pressure:** three lives, no hints, and the clock shrinks 6% for every four you survive. The coach points out moves that are fine when calm but fail here.
- Chains and pressure open once three moves on that side are 80% right over 10 tries.
- These step sizes are first guesses, checked only with simulated players.

## Not verified

- **Controls:** fifplay.com was unreachable from the build machine, so the list is DOJO.md section 4 as written. Search summaries agreed on several (driven pass, finesse, jockey, sprint jockey, hard tackle, hard slide, contain), but the in-game list wins.
- **Left out rather than guessed:** D-pad quick tactics, free kicks, corners, throw-ins, penalties, goalkeeper controls, the skill move list. Needed by Phase 7, skill moves sooner.
- **Our timing guesses, not EA's:** 200 ms tap or hold for L1 and R1, 400 ms for two-press moves, 120 ms near-miss window.
- **L1 + R1 with Cross or Square** has no listed action; DOJO uses whichever modifier was pressed last.
- **Rumble on Fedora.**

- **Every number in the tuning panel** is our starting guess, not EA's.

## Not on the pitch yet

Skill moves, trigger run, call for support and defending do nothing on the Pitch tab: they need a verified skill list, team-mates or opponents. Pass and go is an ordinary pass until there is someone to run past. The four striped boards bounce passes back for first-touch practice.

## For the gap ledger

- Search summaries say FC 27 defenders no longer tackle for you automatically. If so, manual defending deserves extra weight. Check in the game.

## Differences from DOJO.md

- A kick released early is remembered for 350 ms, not 150, so first-time shots are possible. It is a slider.
- The pad is read every 4 ms instead of once per frame, for truer timings.
- Settings use localStorage; every rep goes into IndexedDB. Back up and Restore in Settings cover both.
- Reps with the hint showing do not count towards mastery.
- The placement test and daily session plan (section 10) are not built. They need the pitch drills.
