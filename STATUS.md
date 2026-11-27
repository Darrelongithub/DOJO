# STATUS

Updated: 2026-11-27. Phase 2 (sim + feel), phase 3 (theme, loop, Combo Forge, screens, keeper) and the
first half of phase 4 (coach, saves) are built. **I am stopping here: phase 2 needs your five-minute feel test on the empty pitch, and phase 3
needs you to walk one skill through all five stages.**

## What is built and verified

| Thing | State | Evidence |
|---|---|---|
| Contracts (11 files, manager-owned) | frozen | `src/core/contracts/*`, barrel exports every file |
| Gamepad layer: standard mapping, deadzone, buffer, gestures, chords, sequences | done | `src/core/gamepad/*`, 40 tests |
| FC 27 Classic preset, 184 rows, dated source, contested rows flagged | done | `src/data/controls/fc27Classic.ts`, `ui/screens/Controls.tsx` |
| Pad Lab: live pad, checklist, trigger depth, reaction time, fake pad | done | `ui/screens/PadLab.tsx` |
| Tuning panel, 45 numbers, persisted, reset per group | done | `ui/screens/Tuning.tsx` |
| 120 Hz fixed step, render-only interpolation, injectable scheduler | done | `core/sim/loop.ts` + `tests/loop.test.ts` |
| Player movement: accel/decel, turn cost by speed, sprint, shield, strafe, energy | done | `core/sim/player.ts`, `tests/sim.test.ts` |
| Ball: rolling friction, air drag, Magnus curve, spin decay, bounce, height | done | `core/sim/ball.ts` |
| Kick: power from hold at release, aim from stick, cone assist slider | done | `core/sim/kick.ts` |
| AI: one anchor per role, closest presses, same `stepPlayer` as you | done | `core/sim/ai.ts` |
| Live pitch renderer, broadcast camera, goal flash, fps/ticks/drops readout | done | `core/sim/render.ts`, `ui/usePitch.ts` |
| Empty pitch screen (the phase-2 feel test) | done | `ui/screens/FreePitch.tsx` |
| Five-stage loop: mastery rules, day qualification, demotion | done | `core/train/mastery.ts`, `tests/loop.test.ts` |
| Combo Forge: watch, do (self-scoring), read, pressure, real game | done | `ui/screens/ComboForge.tsx` |
| Skill catalogue: 5 authored skills with useWhen / leaveWhen / scenarios | done | `src/data/skills.ts` |
| Skill map with per-stage reason, gap ledger, honest missing screens | done | `ui/screens/{SkillMap,Placeholders}.tsx` |
| One theme file, tokens from the design screens, Barlow via one `@import` | done | `ui/theme.css`, imported in `main.tsx` |
| Coach: rule engine that cites the rep it came from, no key needed | done | `src/core/coach/rules.ts`, `tests/coach.test.ts` |
| Coach server: Groq then Gemini, cached, rate-limited, replies re-validated | done | `server/index.ts`, `.env.example` |
| Coach screen + session plan fitted to the session length | done | `ui/screens/Coach.tsx`, `ui/useCoach.ts` |
| Save: IndexedDB attempt log, versioned export/import, refuses bad files | done | `core/storage/save.ts`, `ui/screens/Data.tsx`, `tests/save.test.ts` |
| Keeper who dives, predicted from the ball's path, and a `saved` result | done | `core/sim/world.ts`, `tests/keeper.test.ts` |
| `npm run verify` gate: typecheck, lint, **121 tests**, build, secret scan | green | see below |

```
npm run typecheck   # strict, noUncheckedIndexedAccess, + test tsconfig
npm run lint        # eslint + typescript-eslint, no `any`
npm run test        # 121 tests, 9 files
npm run build       # 440 kB js / 136 kB gzip
npm run scan        # secret scan clean (46 tracked files)
```

## Bugs found and fixed this session (all had tests added)

0. **The pitch rendered as a sliver in the bottom corner.** `project` lerped twice and clamped to the
   viewport, so everything outside a narrow camera window piled onto the frame edge. Rebuilt: the view is
   now down the pitch (your own end wide at the bottom, the far goal small at the top, exactly as
   design/pitch-drill.html draws it), with a real integrated perspective and no clamping. `tests/render.test.ts`
   pins the geometry: far end narrower than near, monotonic in depth, height drawn upward, and an
   off-pitch point leaves the frame instead of sticking to it. Player marks were also redrawn (the old
   facing line made every player look like a lollipop) and opponents no longer render as faint grey.

1. **Every kick flew 27° wide.** `performKick` treated the aim as an offset from facing while every
   caller passed an absolute direction. Shots missed the goal by construction; the assist was hiding it.
2. **The ball was struck downward.** The vertical impulse was negative, so every struck ball went under
   the turf, lost spin and gravity, and rolled. `strike` now lifts.
3. **Goals were credited to the wrong team.** Goal detection tested only one end of the pitch, so a ball
   in the far net read as an own goal, and the near net could never be scored.
4. **A lone player had no player.** `createWorld({perSide: 0})` returned no humans, so the drill screens
   had nothing to control. `humans` is now the floor.
5. A ball resting over the line scored every tick (`awaitingRestart`).

## What I could NOT verify — your hands needed

- **The real pad.** None here. Standard mapping + keyboard + fake pad are tested; "every button and combo
  registers" needs you. Tell me which of the sixteen buttons never lights up.
- **Vibration.** `vibrationActuator` is patchy; the code degrades silently and I could not confirm a
  DualShock pulses on your Chrome.
- **Feel.** I cannot feel a pad. That is the whole point of the phase-2 stop: if the empty pitch is not
  fun for five minutes, the numbers in Tuning are wrong and I should hear that before building drills on
  top of them.
- **The AI coach's model answers.** No key is set here, so the *rule* coach is what is tested. The Groq
  and Gemini paths have only been exercised for their failure modes (no key, bad body, malformed
  reply → falls back to rules). I have not seen a real model reply to a real rep log.
- **Film Room, match journal, placement test, difficulty ladder, belts.** Not built. The Film Room
  screen says so and lists what it needs; it does not show fake clips.

## Read this before you play

- Keyboard fallback: WASD move, J ground pass, K shoot, L through ball, I lob, Shift sprint.
- Kicks fire on **release**, because power is only known then. A tap is a pass; holding Circle for a
  second is a shot.
- If the pad is not detected, `dist/*` is the built app; the dev server is the one with hot reload.

## Next, per PLAN

Phase 3d restyle is done for Home and the shell; Pad Lab, Controls and Tuning still carry phase-1
layouts and should be re-skinned to the design. After your feel test: 3e the coach (local server, rules
first, then keys), then phase 4 Film Room, 5 journal and belts.
