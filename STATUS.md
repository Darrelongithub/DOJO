# Status

All eight phases in DOJO.md are built and pass the machine tests. **No real DualShock 4, real Groq or Gemini key, or real match clip has touched it yet.** The checklist below is what is left.

## Test it, in this order

About 45 minutes. Stop at the first thing that feels wrong and write it down.

1. **Start.** `npm install`, `npm start`, open the page, plug in by USB, press a button. Top right should say "Pad connected".
2. **Pad.** Pad tab, Checklist: tick everything, in both Attacking and Defending. If DOJO ever names the wrong action, that is the most important bug you can report.
3. **Drift and rumble.** Settings: Measure drift with your hands off, then Test rumble.
4. **Cable.** Pull it out mid-press, plug it back in. Nothing may stay stuck.
5. **Feel.** Pitch tab, five minutes. Is moving fun? Do shots go where you meant? If not, open Tune the feel.
6. **Placement.** Today tab, Find my level. Did it put you roughly where you belong?
7. **Skill library.** Hands, Skills, All 110 moves. Drill Heel chop left (buttons), Ball hop (R3) and Around the world (full circle). Does DOJO accept what feels right?
8. **Session.** Start a 10 minute session. Are drills too hard, too soft, or about right? Name the ones that are not.
9. **Match and boss.** One 5 a side match at level 3, then The Thief.
10. **Refresh the page.** Your numbers must still be there. Then Settings, Back up.
11. **AI coach, optional.** Copy `.env.example` to `.env`, add a free Groq key, Coach tab, Debrief my last training.
12. **Film, optional.** Add a free Gemini key, open a 10 second clip in Real game, press Review this. Check each time it gives you.
13. **Match night.** Real game tab: get tasks before you go, log the match after. In the game, open the skill moves list and check the Stepover combo first: it is the one input nobody agrees on.

## What is built

| Phase | Where |
|---|---|
| 1 Controller | Pad tab: live view, checklist, reactions. Remap wizard, deadzone, keyboard fallback, fake pad |
| 2 Feel | Pitch tab, every number on a slider |
| 3 Hands | Hands tab: combos, chains, pressure, power by feel, a guided path of 22 skill moves, a library of all 110, skill then finish |
| 4 AI coach | Coach tab: debrief, chat, voice, weekly plan, drills it changes for you. Works from rules without a key |
| 5 Film and journal | Real game tab: tasks, match journal, difficulty ladder, clip review, photo of the stats |
| 6, 7 Curriculum | Drills tab: 31 drills in 8 areas. Decide tab: "What now?" and tactics. Match tab: pressure situations |
| 8 Match | Match tab: 5, 7 or 11 a side against four styles, seven bosses. Progress tab: belts, skill map, weekly report, gap list |

## Could not be tested here

- **The real pad**, its rumble on Fedora, and how any of it feels.
- **Timings.** 200 ms tap or hold for L1 and R1, 400 ms for two-press moves, 120 ms near miss, and every number in Tune the feel are our guesses, not EA's.
- **Difficulty.** Checked with a simple bot: every drill can be won at level 1 and is lost by standing still. On the higher levels the bot often scores nothing (Edge of the box, Finesse to the far post, Keep ball from level 5), so those may be too hard.
- **Groq and Gemini for real.** Tests use invented answers. How good the coaching and clip reviews are is unknown.
- **Voice**, because this machine has no microphone.
- **Frame rate on the EliteBook.** Our own code takes about 1 to 2 ms per frame on the build machine, out of 16.7.

## Choices made without asking

- **Off-Balance Dribbling** is not trained. EA lists it for PS5, Xbox Series, PC and Switch 2 only. If your mate has a PS5, it will be in the real game.
- **Defending comes first** in the plan, because the opponent is human and FC 27 defenders no longer tackle for you.
- **Belts** go by your level in the twelve areas. Black also needs the last boss, which uses your own habits against you.
- **Placement** gives a starting level per area, never a belt.
- **Film Room sends still pictures**, cut in the browser, never sound. That also fixes the frame rate, whatever the video format.
- **Four misses end a set.** Four good out of five moves you up a level.
- **Pro foul** (R1 + Cross) is left out on purpose.
- **Side camera** is the default. Settings has the view from above.

## AI limits and models

Checked on 25 Dec 2026. Names live in `server/models.ts`.

- **Groq, free:** 100 requests a day and 10 a minute for each model ([limits](https://console.groq.com/docs/rate-limits)). The Coach tab counts them.
- **Gemini:** DOJO.md names `gemini-3.5-flash`, which Google [no longer offers](https://ai.google.dev/gemini-api/docs/deprecations). DOJO uses `gemini-3.8-flash`, [free on the free tier](https://ai.google.dev/gemini-api/docs/pricing). Newer `gemini-helium` and `gemini-4-hydrogen` are free too. If clip reviews are weak, swap the name in that file; DOJO has not been tried with them. **Could not verify:** its free daily limit, shown only inside your own AI Studio.
- Keys are read by the local server only. What goes out: your statistics, your notes about yourself and your question to Groq; frames and stats photos to Gemini. Never switch on billing.

## Not simulated

The full list with reasons is on the Progress tab. The main ones: EA's animations, player ratings, weak foot, tiredness, weather, corner routines on the D-pad, second kickers and moving the wall.

## How the overload works

- **Combos:** the first 10 hint-free tries of a move set your target, just under your own median. After every 10 more, 8 or more inside it tightens it by 7%; 4 or fewer eases it by 7%. "Solid" still uses the fixed Target time in Settings.
- **Chains:** 2 to 4 moves in a row over nine levels. Seven of eight inside the time moves up, three or fewer moves down.
- **Pressure:** three lives, no hints, and the clock shrinks 6% for every four you survive. The coach points out moves that are fine when calm but fail here.
- Chains and pressure open once three moves on that side are 80% right over 10 tries.
- These step sizes are first guesses, checked only with simulated players.

## Skill moves

**Guided path:** 22 moves in `src/config/moves.ts`, 12 essentials (left and right counted apart, so a weak side shows up) and 10 spicy. **Library:** all 110 in `src/config/library.ts`, by stars, with 9 juggling tricks. Every one can be drilled. Progress is shared between the two.

**Source.** [pcgames.de](https://www.pcgames.de/EA-Sports-FC-27-Spiel-78781/Tipps/Spezialbewegungen-Tricks-5-Sterne-Spieler-Uebersicht-1554443/) photographed the list inside FC 27 on 21 September 2026 (Xbox, German). DOJO follows those photos for inputs and stars, translated to PS4 buttons, and takes English names from the guides. They were compared with [fifplay](https://www.fifplay.com/fc-27-skill-moves/), [keymap](https://keymap.io/controls/ea-sports-fc-27/skill-moves/), [FIFA U Team](https://fifauteam.com/fc-27-skill-moves/) and [RealSport101](https://realsport101.com/article/fc-27-skill-moves-guide-new-skills-meta-techniques) on 25 December 2026. Where a guide disagrees, the game's list wins, not the majority, and the library says so on that move.

**Fixed in the guided path** after seeing the photos: body feint left and right were swapped, the simple rainbow is back then forward, roulettes sweep three quarters of the way round, and the ball roll cuts carry the game's names (after the roll, not the cut).

**Unconfirmed:** Stepover combo. The game says "stick forward + direction" without saying which stick. DOJO checks only the flick.

**New in 27:** Kneeling header, Ball roll spin, Fake turn and Stepover combo. Another group is missing from the [FC 26 launch list](https://www.pcgames.de/EA-Sports-FC-26-Spiel-75277/Tipps/Skills-Spezialbewegungen-5-Sterne-Skiller-FIFA-1482707/), but guides disagree on whether FC 27 or an FC 26 update brought them, so they are marked "After FC 26 launch".

**Could not be read:** Red Bull, games.gg, Driffle and Dot Esports refuse automated readers. No YouTube or TikTok video was watched. The photos are from launch; keymap says no input has changed since (checked up to 22 December 2026).

**Limits.** Many moves share an input, and the game picks one by stars and movement. DOJO names the twins but cannot tell them apart. The pitch and matches still recognise only the 22 guided moves. The 200 ms line between a flick and a hold, the time allowed between Square and Cross, and which moves are essential are our judgement. A move you know comes running up, left or right, because the stick follows the way your player faces.

## Differences from DOJO.md

- A kick released early is remembered for 350 ms, not 150, so first-time shots are possible. It is a slider.
- The pad is read every 4 ms instead of once per frame, for truer timings.
- Settings use localStorage; reps, journal and progress use IndexedDB. Back up and Restore cover all of it.
- Reps with the hint showing do not count towards mastery.
- The controls were compared with [fifplay](https://www.fifplay.com/fc-27-controls/) on 25 Dec 2026. The in-game list still wins.
