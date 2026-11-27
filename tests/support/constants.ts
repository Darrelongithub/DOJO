/**
 * Pinned constants. These are not "expected values" — they are promises to the player: if any of these
 * change, the feel test that was already approved becomes invalid, so a change must be deliberate.
 */
export const WALL = {
  runSpeed: 6.4,
  accel: 14,
  sprintSpeed: 8.7,
  gravity: 9.81,
  holdFull: 1,
} as const;
