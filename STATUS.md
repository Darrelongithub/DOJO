# Status

**Phase 1 (controller layer, Pad Lab):** built, waiting for a test on the real pad.
**Phase 2 (player, ball, pitch, tuning panel):** built, waiting for the feel test. Phase 3 has not started.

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
- Settings use localStorage. The attempt log (Phase 3) will use IndexedDB with export and import.
- Reaction results are not saved until the attempt log exists.
