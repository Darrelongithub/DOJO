/**
 * The gap ledger. The first five are the brief's own table; the rest are gaps found while building,
 * added honestly as the brief requires. `status` is not optimism: 'open' means we cannot close it.
 */

export interface Gap {
  gap: string;
  response: string;
  status: 'closed' | 'partial' | 'open';
  note: string;
}

export const GAPS: Gap[] = [
  {
    gap: "EA's physics and animation timing",
    response: 'Tune from your clips; do key timing practice in the real game itself.',
    status: 'open',
    note: 'Our ball is physical but EA’s contact timing and animation windows are not ours to copy. Timing drills in FC stay in the plan for that reason.',
  },
  {
    gap: 'Player attributes and PlayStyles',
    response: 'Teach the concepts; practise with your real team.',
    status: 'partial',
    note: 'DOJO has no player card data. Attribute effects are taught as concepts, not simulated.',
  },
  {
    gap: 'Human opponents',
    response: 'Varied AI styles here (high press, low block, counter); real matches reviewed in Film Room.',
    status: 'partial',
    note: 'AI opponents are in the sim (styles and shape). A human’s unpredictability cannot be reproduced by code, and the brief does not pretend otherwise.',
  },
  {
    gap: 'Camera and visuals',
    response: 'Broadcast-style side view, off by default at a width you can read.',
    status: 'closed',
    note: 'Implemented as the live renderer’s camera, matching the design screens.',
  },
  {
    gap: 'Game updates and new versions',
    response: 'Controls live in config data, checked against a dated source; re-check after each update.',
    status: 'partial',
    note: 'Controls were verified 2026-11-27 against fifplay. If your game changes, edit the preset; nothing is hard-coded.',
  },
  {
    gap: 'The pad in my hand',
    response: 'Pad Lab proves each button, trigger and gesture live. The remap wizard is not built yet.',
    status: 'partial',
    note: 'No DualShock was available to the builder. Standard mapping indices follow the W3C spec, but confirmation is yours.',
  },
  {
    gap: 'Vibration',
    response: 'Rumble through vibrationActuator where the browser exposes it.',
    status: 'partial',
    note: 'Chrome exposes it for DualShock on some platforms only. The code degrades silently; unverified here.',
  },
  {
    gap: 'Real-match evidence',
    response: 'The real-game stage is self-reported until the match journal and Film Room exist.',
    status: 'open',
    note: 'Labelled as self-reported on screen rather than counted as verified. This is the largest remaining gap in the loop.',
  },
  {
    gap: 'What fun feels like',
    response: 'Phase feel tests: the empty pitch has to hold you for five minutes before drills ship.',
    status: 'open',
    note: 'The builder cannot feel a pad. Keep-before-features is a rule I can only partly enforce from here.',
  },
];
