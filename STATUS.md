# STATUS

Updated: phase 1 complete, awaiting your pad test.

## What is built and verified

| Thing | State | Evidence |
|---|---|---|
| Contracts (input, world, drill, coach, tuning, curriculum, controls, save) | frozen | `src/core/contracts/*`, manager-owned |
| Gamepad source, standard mapping, triggers, d-pad, hotplug | done | `src/core/gamepad/{standardMapping,sources}.ts` |
| Radial deadzone, rescaled, continuous at the edge | done | `math.ts:radialDeadzone` |
| Buffer of 150 ms, press/release/hold length | done | `buffer.ts` + tests |
| Flick / hold / rotate gestures with hysteresis and anti-zig-zag | done | `gestures.ts` + 8 tests |
| Chord + sequence + modifier + double-tap recognition | done | `combos.ts` + 14 tests |
| Context switch (Contain when defending, Ground pass when attacking) | done | `setContext`, tested through recognition |
| Keyboard fallback (WASD + JKLI, numpad right stick) | done | `KeyboardSource` |
| Fake pad for no-hardware demo | done | `FakePadSource`, Pad Lab “fake” button |
| Pad Lab screen: live pad, checklist, trigger depth, reaction time, settings | done | `ui/screens/PadLab.tsx` |
| Controls sheet, 106 actions, searchable, contested marked | done | `ui/screens/Controls.tsx` |
| Tuning panel with 45 registry-driven numbers | done | `ui/screens/Tuning.tsx` |
| `npm run verify` gate (typecheck, lint, 32 tests, build, secret scan) | green | see below |

## Verified how

```
npm run typecheck   # strict, noUncheckedIndexedAccess
npm run lint        # eslint + typescript-eslint, no `any`
npm run test        # 32 tests
npm run build       # 372 kB js / 114 kB gzip
npm run scan        # secret scan
```

## What I could NOT verify

- **The real pad.** I have no DualShock 4 here. Standard mapping indices match the W3C spec and the
  brief's table, and the fake/keyboard paths are tested, but "every input, combo and gesture registers
  on the real pad" needs your hands. Tell me which of the sixteen buttons never lights.
- **Vibration.** `vibrationActuator` is only present on some pads/browsers. The code degrades to
  nothing; I could not confirm a DualShock on Chrome pulses.
- **L3/R3 as buttons 10/11.** Correct per spec; some third-party pads report them elsewhere, which is
  exactly what the remap wizard exists for (settings, phase 1 follow-up).

## Known limits, stated honestly

- The remap wizard for non-standard mappings is **not built yet**. A pad that does not report
  `mapping === "standard"` will light the sticks but not the buttons.
- Trigger-as-button threshold is 0.35 (`TRIGGER_DOWN_AT`). FC reacts to a pull, not a click; if it
  feels late on your pad, that constant moves.
- Recognition context defaults to “everything” in Pad Lab, so Cross shows both Ground pass and Contain.
  Drills will narrow it.

## Next, per PLAN

Phase 2: fixed 120 Hz loop, player movement with turn cost, ball as a body with spin and height,
power-from-hold, and the empty pitch. I stop for your feel test when moving, passing and shooting stay
fun for five minutes on an empty pitch.
