/**
 * Curriculum contract. FROZEN — manager-owned.
 * Twelve areas from the brief. Skills are the unit of mastery. Drills point at one skill.
 */

export interface CurriculumArea {
  no: number;
  id: string;
  name: string;
  /** One line the Pad Lab / skill map shows. */
  blurb: string;
}

export const AREAS: CurriculumArea[] = [
  { no: 1, id: 'pad', name: 'Pad fluency', blurb: 'Every button, every combo, in the fingers without thinking.' },
  { no: 2, id: 'touch', name: 'First touch & movement', blurb: 'Receiving, turning, sprint control, shielding under pressure.' },
  { no: 3, id: 'passing', name: 'Passing', blurb: 'All eleven pass types, weight, direction, one-twos, switching play.' },
  { no: 4, id: 'dribbling', name: 'Dribbling', blurb: 'Close control first, then skill moves easiest to hardest, and when.' },
  { no: 5, id: 'finishing', name: 'Finishing', blurb: 'Every shot type, weak foot, first time, 1v1 with the keeper, long range.' },
  { no: 6, id: 'crossing', name: 'Crossing & headers', blurb: 'Height, timing, near and far post, attacking the ball.' },
  { no: 7, id: 'defending', name: 'Defending', blurb: 'Jockey, switch, tackle timing, cover lanes, and not diving in.' },
  { no: 8, id: 'keeper', name: 'Goalkeeper & penalties', blurb: 'Both sides of a penalty, keeper positioning, dives.' },
  { no: 9, id: 'setpieces', name: 'Set pieces', blurb: 'Free kicks, corners and throw-ins, attacking and defending.' },
  { no: 10, id: 'decisions', name: 'Decisions', blurb: 'Freeze-frame "what now?" under a clock, then play it out.' },
  { no: 11, id: 'tactics', name: 'Tactics', blurb: 'Formations, pressing, countering, quick tactics, when to change.' },
  { no: 12, id: 'composure', name: 'Game management', blurb: 'Protecting a lead, chasing a goal, last minute, after conceding.' },
];

export const AREA_BY_NO: Record<number, CurriculumArea> = Object.fromEntries(
  AREAS.map((a) => [a.no, a]),
);

/** Mastery thresholds — brief section 8: 90% over the last 20 and a median under target. */
export const MASTERY = {
  window: 20,
  solidAt: 0.75,
  automaticAt: 0.9,
  automaticResponseMs: 520,
  solidResponseMs: 760,
} as const;
