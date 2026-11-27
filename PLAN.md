# PLAN — task graph, owners, boundaries, tests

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
