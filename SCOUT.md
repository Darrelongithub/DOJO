# Scout report (25 Dec 2026)

Licences were read from each repo's licence file or package manifest. "Not checked" means GitHub activity could not be read from the build machine; check it before adopting anything in that row. No third-party source has been copied so far.

## Input

| Candidate | Licence | Last activity | Verdict |
|---|---|---|---|
| [Chromium gamepad source](https://github.com/chromium/chromium/tree/main/device/gamepad) | BSD | Active | **Studied, not copied.** It settles how a DualShock 4 behaves in Chrome on Linux (below) |
| [gamecontroller.js](https://github.com/alvaromontoro/gamecontroller.js) | MIT | npm, May 2022 | Reject. No sequences, near misses or hold power |
| [gamepad.js](https://www.npmjs.com/package/gamepad.js) | MIT | npm, Mar 2026 | Reject. Thin event wrapper; the hard part is above it |
| [joypad.js](https://github.com/ArunMichaelDsouza/joypad.js) | MIT | npm, Mar 2023 | Reject, same reason |
| [game-input-js](https://github.com/dimensionalpocket/game-input-js) | MIT | Not checked | Reject. Has sequences, but its docs say no gamepad support yet |
| [phaser3-hadoken](https://github.com/jdotrjs/phaser3-hadoken) | CC BY-NC | 2019 | Reject. Non-commercial licence, tied to Phaser |

We wrote our own layer. No candidate explains *why* an input failed ("R1 came 40 ms late"), and that is the coaching.

## Engine and AI (for Phase 2 onward)

| Candidate | Licence | Last activity | Verdict |
|---|---|---|---|
| [football2d](https://github.com/cyntler/football2d) | MIT | Not checked | Read before Phase 2 for ball and player handling |
| [footballsim](https://github.com/eozgit/footballsim) | MIT file, ISC in package.json | Not checked | Read before Phase 8 for match AI |
| [fooball](https://github.com/laher/fooball) | BSD in package.json, no licence file found | Not checked | Ideas only |
| [soccer_physics](https://github.com/K-Mertens/soccer_physics) | MIT | Not checked | Reject. Built on a general physics engine |
| [Yuka](https://github.com/Mugen87/yuka) | MIT | npm, Sep 2022 | Candidate for steering in Phase 6 |
| [matter-js](https://github.com/liabru/matter-js), [planck](https://github.com/piqnt/planck.js) | MIT | 2024, Oct 2026 | Reject. One ball with spin, curve and height is simpler and more tunable by hand |

## Tuning panel and storage (Phases 2 and 3)

| Candidate | Licence | Last activity | Verdict |
|---|---|---|---|
| [lil-gui](https://github.com/georgealways/lil-gui) | MIT | npm, Oct 2025 | Likely, if pad navigation can be added |
| [Tweakpane](https://github.com/cocopon/tweakpane) | MIT | npm, Nov 2024 | Backup |
| [idb](https://github.com/jakearchibald/idb) | ISC | npm 8.0.4 | Use for the attempt log |

## How it went

The tuning panel, match AI and steering were written by hand: each needed pad navigation or football rules the candidates lack. Nothing from those repos was copied.

## In use now

Zod (MIT) for checking saved, imported and AI data. idb (ISC) for storage. Barlow Condensed (SIL OFL 1.1), bundled so it works offline. Vite, Vitest, ESLint, TypeScript for building.

## What Chromium's source says about this pad

- Linux has a dedicated DualShock 4 mapping for product ids 05c4 and 09cc, so `mapping` should be `"standard"`. It adds the PS button at index 16 and the touchpad click at 17.
- Chrome samples pads every 4 ms. Reading once per 60 Hz frame would add up to 16 ms of blur, so DOJO reads every 4 ms.
- Rumble goes through the raw HID device, which can need a permission rule on some Linux setups.
