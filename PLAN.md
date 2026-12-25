# Plan

Phases are in DOJO.md section 13. Each ends with a stop for the owner to test on the real pad.

```
1 Controller + Pad Lab -> 2 Pitch feel -> 3 Forge, Power Lab, log, rule coach -> 4 AI server -> 5 Film Room
                                      \-> 6 Pitch Drills -> 7 Rest of curriculum -> 8 Match Mode, bosses
```

Phases 1 and 2 are one owner, serial. After Phase 3, 4 and 6 can run side by side; 5 needs 4.

## Who this is for

The owner has a DualShock 4 but no console, and plays the real game at a friend's place. The target is to hold their own against that friend. So:

- DOJO is the main training, and time on the real game is rare. Nothing may depend on daily real matches.
- The Section 10 homework becomes **match night**: before it, a short plan of two or three things to try; after it, a quick journal entry.
- Film Room (Phase 5) works from phone clips filmed on match night. It stays optional.
- The feel cannot be checked against the real game often. Drills should train things that carry over regardless: which buttons, how fast, which decision.
- Defending against a human and composure move up the order in Phase 6. A human punishes diving in.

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

## Next

- **Phase 4, AI coach:** local server holding the keys, Groq debriefs through `acceptReply`, rule coach as fallback. Check model names and limits against current docs first.
- **Phase 6, pitch drills:** starts after the owner's feel test. Defending first, since the opponent is human.
- **Skill moves:** drill built. Next: a skill followed by an exit (roll, then shoot), then using them against a defender in Phase 6.
- **A defender that learns your habits:** part of Phase 6. Tracks turn direction, shot timing and repeated moves, then takes them away.
