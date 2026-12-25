# Plan

Phases are in DOJO.md section 13. Each ends with a stop for the owner to test on the real pad.

```
1 Controller + Pad Lab -> 2 Pitch feel -> 3 Forge, Power Lab, log, rule coach -> 4 AI server -> 5 Film Room
                                      \-> 6 Pitch Drills -> 7 Rest of curriculum -> 8 Match Mode, bosses
```

Phases 1 and 2 are one owner, serial. After Phase 3, 4 and 6 can run side by side; 5 needs 4.

## Boundaries

| Folder | Owns | May import |
|---|---|---|
| `src/contracts` | Shared types and schemas. One change at a time | nothing |
| `src/config` | Control presets, settings | contracts, input mapping schema |
| `src/input` | Pad to events. No DOM drawing | contracts, config |
| `src/ui` | Screens and drawing | everything above |
| `src/sim` (Phase 2) | 120 Hz ball and player simulation, no DOM | contracts |
| `src/coach` (Phase 3) | Attempt log, mastery, drill choice, no DOM | contracts |
| `server` (Phase 4) | API keys and AI calls | contracts |

## Gates

`npm run check` = types, lint, unit tests, build, secret scan. `npm run e2e` drives the built app in Chromium with a simulated pad.

## Phase 2 tasks

1. Fixed-step loop with interpolated drawing; prove the same inputs always give the same result.
2. Ball: friction, bounce, spin, curve, height.
3. Player: acceleration, turning cost, sprint touches, control radius.
4. Passing and shooting from hold power, with the aim assist slider and the 150 ms input buffer.
5. Tuning panel, pad navigable, with export and import.
6. Stop: is it fun for five minutes?
