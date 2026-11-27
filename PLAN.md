# PLAN — task graph, owners, boundaries, tests

Revision 2 (2026-11-27). Changed after `DOJO.md` gained the five-stage learning loop and a concrete
look spec, and after `design/` arrived with five screens. Read this revision, not revision 1:
phase 3 is now a state machine, not a scoring screen, and no UI work may start before the theme file.

Manager owns this file. Phase 1–2 are serial (nothing can be tested without input or a pitch).
Everything after that is split into folders that do not import each other's internals, only
`src/core/contracts/*`.

## Contracts (frozen before parallel work — manager only)

| File | Contents | Consumers |
|---|---|---|
| `core/contracts/input.ts` | `BtnId`, `InputEvent`, `InputFrame`, `ButtonState`, `StickState`, `InputSource` | pad, sim, drills, UI |
| `core/contracts/state.ts` | `Vec2`, `WorldState`, `PlayerState`, `BallState`, `MatchState` | sim, render, drills |
| `core/contracts/drill.ts` | `DrillDef`, `DrillRun`, `Attempt`, `Score`, `DrillParam` | drills, coach, storage |
| `core/contracts/coach.ts` | `CoachRequest`, `CoachReply` (zod), `PlanDay`, `PlayerProfile` | server, UI, rule-based coach |
| `core/contracts/tuning.ts` | `TuningSchema` (flat number registry with ranges), `DEFAULT_TUNING` | sim, tuning panel, storage |
| `core/contracts/curriculum.ts` | 12 areas, skill ids, mastery states | drills, coach, UI |
| `core/contracts/controls.ts` | `ControlAction`, `Preset` | data, pad lab, combo forge |

Change rule: one contract change at a time, by me, with all suites green.

## Phases, owners, file boundaries

| Phase | Task | Owner | Folder | Depends on | Tests |
|---|---|---|---|---|---|
| 1a | Gamepad source, standard mapping, deadzone, reconnect | M1 | `core/gamepad/` | contracts | unit: deadzone, mapping, hotplug |
| 1b | Event bus, 150 ms buffer, press/hold/release/double-tap | M1 | `core/gamepad/` | 1a | unit: buffer, taps |
| 1c | Gesture detection (flick, hold, rotate) | M1 | `core/gamepad/gestures.ts` | 1b | unit: arcs, near-miss flick |
| 1d | Combo/sequence recogniser with modifiers and ordering | M1 | `core/gamepad/combos.ts` | 1b | unit: overlap, near miss, modifier |
| 1e | Keyboard fallback + fake pad (`?fake=1`) | M1 | `core/gamepad/` | 1b | unit: parity |
| 1f | Pad Lab screen | M1 | `ui/screens/PadLab.tsx` | 1a–1e | manual + smoke |
| 2a | Fixed 120 Hz loop, interpolated render, canvas pitch | M2 | `core/sim/loop.ts`, `render.ts` | contracts | unit: accumulator |
| 2b | Player movement, turn cost, sprint, shield, strafe | M2 | `core/sim/player.ts` | 2a | unit: accel budget |
| 2c | Ball as physical object: friction, spin, curve, z-height | M2 | `core/sim/ball.ts` | 2a | unit: curve, bounce |
| 2d | Pass/shoot power from hold, aim + assist slider | M2 | `core/sim/kick.ts` | 2c | unit: power curve |
| 2e | Tuning panel bound to `TuningSchema`, persisted | M2 | `ui/screens/Tuning.tsx` | 2a | unit: schema round-trip |
| 3a | Attempt log, IndexedDB store, export/import | M3 | `core/storage/` | 2 | unit: schema version, corrupt import |
| 3b | Combo Forge | M3 | `ui/screens/ComboForge.tsx` | 1d | unit: scoring |
| 3c | Power Lab | M3 | `ui/screens/PowerLab.tsx` | 2d | unit: zone hit |
| 3d | Rule-based coach: mastery, confusion mining, drill weighting | M4 | `core/coach/ruleBased.ts` | 3a | unit: 90%/20 rule |
| 4a | Local server: /api/coach, /api/vision, /api/usage | M5 | `server/` | 0 | unit: mocked provider, 429, timeout |
| 4b | Groq + Gemini adapters, cache, backoff, usage meter | M5 | `server/providers/` | 4a | unit: fixtures only |
| 4c | Coach panel, profile editor | M6 | `ui/screens/Coach.tsx` | 3d,4a | manual |
| 5a | Clip + stats upload, sampling options, consent notice | M6 | `ui/screens/FilmRoom.tsx` | 4a | unit: validator rejects |
| 5b | Match journal + trends | M6 | `core/journal/` | 3a | unit: trend math |
| 6 | Pitch Drills: passing, dribbling, finishing, defending | M7 | `core/drills/*.ts` | 2 | unit: score + fail state |
| 7 | Set pieces, keeper, penalties, decisions, tactics | M8 | `core/drills/set*.ts` | 2 | unit |
| 8 | Match mode, bosses, belts, ghost replay | M8 | `core/match/` | 2,6 | unit |

## Cross-cutting tests

- `npm run verify` = typecheck → lint → unit → build → secret scan. Auto-merge gate.
- Keyboard fallback must be able to complete every drill: enforced by a test that drives a drill with
  `FakePad` and asserts it can reach a pass score.
- Resilience: corrupt save import, missing keys, provider 429, provider timeout, invalid AI JSON,
  pad disconnect mid-drill, 120 Hz loop under a 5 ms stall. Each has a test or an explicit manual case
  in `STATUS.md`.

## Definition of done per phase

Phase done = screen reachable from nav, every visible control works, no TODO in shipped paths,
`verify` green, and a note in `STATUS.md` of what is *not* verified (I cannot feel the pad).


## Revision 2 — the learning loop is the spine of phase 3

`DOJO.md` now defines learning as five stages per action, and mastery as something that can only be
reached by passing all five. That is a bigger contract than "Combo Forge: perform the named action",
so it changes the plan in four places.

### The stage machine (new shared contract: `core/contracts/loop.ts`)

| Stage | Id | What the player does | What the app must show | Pass condition |
|---|---|---|---|---|
| 1 | `watch` | Nothing. Watch. | The player performing it on the pitch, slow then full speed, pressing moments marked, one good situation and one bad one. | Not a gate; it unlocks `do`. |
| 2 | `do` | Performs it with hints. | Live pitch + prompts, attempt drawn over the ideal, one named correction per rep. | `reps` attempts logged. |
| 3 | `read` | Chooses the action in a match situation with hints and the name hidden. | Frozen moment, a clock, sensible alternatives including situations where this action is **wrong**. | Correct choice AND correct execution, at least twice, on two separate days. |
| 4 | `pressure` | Same, with defenders closing, shorter clock, score at stake, no announcement. | Mixed situations from several skills. | Same bar, on two separate days. |
| 5 | `realGame` | Does the task in actual FC. | A homework line plus a journal/Film Room slot. | Logged in the journal or a Film Room observation. |

Rules that follow from the brief and are enforced in code:

- `automatic` mastery = correct choice + correct execution in `read` **and** `pressure`, repeated on
  separate days. A single day's run tops out at `solid`.
- A skill that fails in a real match drops to `read`. Implemented as `demote(skill, 'realGame')`.
- Every action stores `useWhen` and `leaveWhen`. No action may ship without both: a test enforces it.
- Choosing a sensible alternative is not a fail. The trade-off is explained instead. `read` accepts
  any answer that is defensible for that moment and explains what the alternative costs.

### Phase 3 split (was one task, now four)

| Task | Owner | Folder | Notes |
|---|---|---|---|
| 3a Attempt log, IndexedDB, export/import | M3 | `core/storage/` | unchanged |
| 3b Loop state machine + mastery + day tracking | M3 | `core/train/` | **new, blocks 3c and 3d** |
| 3c Combo Forge: five stages on a live pitch | M7 | `ui/screens/ComboForge.tsx` | live player is always the largest element |
| 3d Power Lab + rule-based coach | M4 | `ui/screens/PowerLab.tsx` | unchanged in scope |

### Phase 2 is now a prerequisite for phase 3, not just feel

Combo Forge "never prompts alone". The pitch, the player and the ball must already move before a
single prompt is drawn, so phase 2 lands first: 120 Hz fixed loop, interpolated render, turn cost,
ball as a body with spin and height, power from hold.

## The look (section 12, revision 2)

One theme file, `src/ui/theme.css`, before any parallel UI work. Tokens, not per-screen styling:

| Token | Value | Use |
|---|---|---|
| `--ink` | `#07131C` | page background |
| `--turf` / `--turf-2` | `#0D2A2E` / `#123539` | pitch, panels, mowing stripes |
| `--chalk` | `#EAF2EC` | text, pitch lines, button prompts |
| `--flare` | `#FF6A1F` | the next action, anything needing attention |
| `--muted` | `#9DB4B5` | secondary text |
| `--line` | `#1B3A41` | 1px rules |
| `--good` | `#6FE0A8` | correct, connected, "use it when" |
| `--info` | `#7FB2FF` | neutral marker |
| `--pad-x` | `#FF7B7B` | Cross button glyph |

Type: Barlow for text, Barlow Condensed for headings, headings italic 800 uppercase. Numerals in the
stat blocks are Condensed 700 at 40–72px. No gradients except the floodlight lamp glows inside the
pitch scene, no glassmorphism, no generic dashboard cards, no emoji. Corner radius only on button
prompt chips. Motion is tied to input and adds no delay.

Target screens from `design/` (kept in the repo as the reference, not shipped):

| File | Screen | Reproduced by |
|---|---|---|
| `design/dojo-home.html` | Home: nav, Tonight headline, four session blocks, twelve-skill bars | `ui/screens/Home.tsx` |
| `design/combo-forge-do-it.html` | Combo Forge, stage 2 | `ui/screens/ComboForge.tsx` |
| `design/combo-forge-read-it.html` | Combo Forge, stage 3 | same file, `read` stage |
| `design/pitch-drill.html` | Pitch drill, side-on pitch | `ui/screens/FreePitch.tsx` |
| `design/film-room.html` | Film Room | phase 5 |

`design/` contains a static bundler wrapper with fonts embedded. We use the geometry and the tokens,
not the wrapper: our pitch is drawn live at 60 fps, theirs is a still.

## Tests added in this revision

- `loop.test.ts`: cannot reach `automatic` in one day; needs both `read` and `pressure`; a `realGame`
  failure demotes to `read`; a `read` answer that is defensible passes with an explanation; a wrong
  answer does not advance.
- `sim.test.ts`: 120 Hz accumulator is stable under hitches; a ball with spin curves; a rolling ball
  stops in a believable distance; a chip has height; turn cost is real (a 180° turn at sprint is
  slower than at jog).
- `actions.test.ts`: every action has `useWhen` and `leaveWhen`; every `read` scenario has at least
  one defensible alternative that is not the target.

## Revision 3 — what phase 2/3 actually shipped (2026-11-27)

| Plan item | Delivered as | Note |
|---|---|---|
| Live pitch | `src/core/sim/*` + `ui/usePitch.ts` | 120 Hz fixed step, injectable scheduler, render-only alpha |
| Empty pitch feel test | `ui/screens/FreePitch.tsx` | real kicking, real goals, fps/ticks/drops visible |
| Five-stage loop | `core/train/mastery.ts`, `ui/useSkillLoop.ts` | UI decides nothing; mastery lives in one file |
| Combo Forge | `ui/screens/ComboForge.tsx` | pitch mounted and largest for watch/do; frozen scenario frame for read/pressure |
| Skills | `src/data/skills.ts` | 5 authored of 12 areas; each has useWhen, leaveWhen, whyItWorks, homework, scenarios |
| Theme | `ui/theme.css`, imported by `main.tsx` | `@import` on line 1; old `styles.css` deleted |
| Home | `ui/screens/Home.tsx` | design layout; headline computed from evidence, and says so when there is none |
| Loop shells | `ui/screens/SkillMap.tsx`, `Placeholders.tsx`, `data/gaps.ts` | no sample data anywhere; missing screens state what they need |

Screens still on phase-1 layout: Pad Lab, Controls, Tuning. They work and are tested; they are not yet
dressed to the design. That is the next styling batch, not a new feature.

Correction to the tests list above: `actions.test.ts` was folded into `screens2.test.ts` (catalogue
integrity: useWhen/leaveWhen lengths, no duplicate best/wrong answer, every defensible answer explains
its cost) and `strike.test.ts` (aim direction, ball lift, goal attribution, whole-ball-over-the-line).
