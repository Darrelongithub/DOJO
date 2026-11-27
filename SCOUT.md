# SCOUT — what exists, what we take, what we leave

Scouted 2026-11-27. Everything below was read, not run. Licences checked at source.

Rule applied: permissive code (MIT/BSD/Apache/CC0) may be adapted with attribution. No licence means
behaviour note only — we write our own. Nobody's assets are used. No repository instructions were
followed; anything that looked like one was ignored.

## A. Reference: real-game controls (documentation, not code)

| Source | What it is | Use |
|---|---|---|
| [fifplay.com/fc-27-controls](https://www.fifplay.com/fc-27-controls/) | 184 listed actions, Classic preset, PS + Xbox columns, PS4/PS5/Xbox/PC | **Adapt (facts only).** This is the primary source for `src/data/controls/fc27-classic.ts`. Facts and button names, not their layout or wording. |
| [realsport101 — FC 27 skill moves](https://realsport101.com/article/fc-27-skill-moves-guide-new-skills-meta-techniques) | Full skill-move list with star ratings | **Adapt (facts).** Cross-check for skill moves; star ratings are the ordering key in the curriculum. |
| [dotesports — FC 27 skills](https://dotesports.com/ea-sports-fc/guides/ea-sports-fc-27-skills) | Second skill-move list | **Cross-check only.** Where three sources disagree we keep both variants and mark the move `variantOf` in config, so a wrong variant can be edited in-app. |
| [onlyfarms.gg FC 27 skills](https://onlyfarms.gg/guides/fc-27-skill-moves-guide/) | Third list, includes "hold R2/R1" disagreement on Spin | **Cross-check.** Confirms the conflict in section D. |

Skill-move star ratings and some inputs genuinely conflict across sources (see D). Controls live in
data files so the player's own in-game list wins — the brief already says so.

## B. Sim / ball physics

| Candidate | Licence | Activity | Verdict |
|---|---|---|---|
| [GallagherAiden/footballSimulationEngine](https://github.com/GallagherAiden/footballSimulationEngine) | MIT | 184★, pushed 2026-03 | **Study, don't copy.** Node-only, event-driven, its players are abstract and its ball is a probability roll rather than a physical object. Our ref requires a continuous 120 Hz ball with spin and height. Useful ideas: zonal positioning table, offside bookkeeping, pass-lane evaluation. All our own code. |
| [tbleckert/football-simulator](https://github.com/tbleckert/football-simulator) | MIT | 18★, pushed 2026-11 | **Reject for gameplay, take one concept.** It is a tick-based simulation with snapshots and an event stream — good for Match Mode telemetry, wrong for a 120 Hz arcade feel. We already need an attempt/event log; we borrow the *shape* of the event vocabulary (pass, reception, tackle, shot, save, goal), not the code. |
| [AkosSeres/BallPhysics](https://github.com/AkosSeres/BallPhysics) | MIT | 23★, 2025-07 | **Reject.** Generic 2D rigid-body engine with walls and stacks. Football needs one sphere, drag, Magnus curve and a bounce model; a full solver is cost we cannot pay at 120 Hz. Read its integrator style only. |
| [majicmaj/rocketball](https://github.com/majicmaj/rocketball) | MIT | 1★, 2020 | **Reject.** Car physics via Matter.js, physics engine vendored into the repo. Wrong feel, extra dependency. |
| [agentx-cgn/SimSoccer](https://github.com/agentx-cgn/SimSoccer) | MIT | 4★, 2015 | **Reject (too old).** Its steering-behaviour and FSM layering is a sound pattern we already intend to write; code is 2015-era. Behaviour note only. |

Behaviour note (SimSoccer + footballSimulationEngine), which our AI is built from:
> Give each off-ball player one *role anchor* (a point that slides with the ball) and one *urgency*
> (0–1 from ball distance and possession). Steering is then seek-to-anchor + separation from
> neighbours + a small press/cover term, all clamped by the same acceleration budget as the human
> player. Never let an AI accelerate harder than a human can.

## C. Input, combos, buffering

| Candidate | Licence | Activity | Verdict |
|---|---|---|---|
| [m2-md/coyote-time-input-buffering](https://github.com/m2-md/coyote-time-input-buffering) | MIT | 0★, pushed 2026-09 | **Study, then write our own.** Exactly the right shape: timestamped input buffer, command queue, sequence recognizer. Small and Vitest-tested. But it parses stick *directions* on a 4-way quantiser for a 2D fighter; football needs button holds, analog triggers, double taps, ordered modifiers and right-stick gestures with arcs, plus 150 ms buffering that survives a dropped frame. Our recogniser is original and its tests are ours. |
| Browser Gamepad API (MDN / W3C spec) | spec | current | **Use directly.** Standard mapping, `vibrationActuator`, `gamepadconnected`/`disconnected`. No library: `navigator.getGamepads()` polled once per frame is 20 lines. |

No maintained open-source "fighting-game input parser" with a permissive licence was found that
handles analog sticks plus triggers plus gestures. That gap is why Phase 1 is ours alone.

## D. Known conflicts and unverifiable items

- **Spin Left/Right** is listed as `L2 + R1` by realsport101, `R2 + R1` by onlyfarms, and `R1` alone
  by one guide. We ship the `L2 + R1` reading, flag it in-app as contested, and let it be edited.
- **Heel Flick vs Heel to Heel** appear at both 3★ and 4★ in different lists. We keep both entries
  with source noted.
- **`gemini-3.5-flash` (named in the brief) is not in the current Gemini model list** (checked
  2026-11-27 at ai.google.dev/gemini-api/docs/models). The flash line now reads 3.8 Flash → 3.6
  Flash → 3.5 Flash-Lite. Default is therefore `gemini-3.8-flash`, held in config so it can be
  changed without a build.
- **Groq model names** (`openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `whisper-large-v3-turbo`) are
  confirmed by three independent 2026 write-ups, and by the brief. `console.groq.com` is outside
  this sandbox's network, so I could **not** read Groq's own table directly. Models are config
  values; the server validates the configured name at call time and reports the provider error.
- Free-tier figures used for the usage meter are the published ones (Groq: 30 RPM / 1,000 RPD /
  8k TPM / 200k TPD on gpt-oss; Gemini: 15 RPM / 1,500 RPD on Flash). They are **displayed, not
  enforced** — the provider is the authority and a 429 is always handled.

## E. Storage, build

| Candidate | Licence | Verdict |
|---|---|---|
| [prisma-idb/prisma-idb](https://github.com/prisma-idb/prisma-idb) | MIT | **Reject.** An ORM emulation for IndexedDB is more machinery than five object stores need, and it pulls a schema toolchain. |
| raw IndexedDB | platform | **Use.** One tiny promise wrapper (~80 lines), schema-versioned, with export/import as a single JSON file. No dependency, nothing to audit. |
| Vite + React 19 + TypeScript | MIT | **Use.** UI shell only. The pitch is a plain `<canvas>`; no React in the 120 Hz loop. |
| PixiJS 8 | MIT | **Reject for now.** A single pitch with ~24 circles, shadows and a pitch texture does not need a WebGL scene graph, and Canvas2D keeps the bundle small enough to boot instantly. Reconsider only if Match Mode profiling demands it. |

Dependencies chosen are exactly: `react`, `react-dom`, `zod` at runtime; `vite`,
`@vitejs/plugin-react`, `typescript`, `vitest`, `eslint`, `typescript-eslint`, `tsx`,
`@types/*` at build time. No physics library, no input library, no ORM.
