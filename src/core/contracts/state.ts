/**
 * World contract. FROZEN — manager-owned.
 * Pitch units are metres at real scale (105 x 68). +x down-pitch, +y towards the left touchline
 * in world space; the renderer applies the camera. Y axis for height is `z`.
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface BallState {
  pos: Vec2;
  vel: Vec2;
  /** Height above the turf, metres. 0 = rolling. */
  z: number;
  vz: number;
  /** Spin around the vertical axis, rad/s. Curves a ball in flight (Magnus). */
  spin: number;
  /** Spin around the horizontal axis perpendicular to travel, rad/s. Backspin lifts/slows. */
  topspin: number;
  /** Who last touched it, or null. */
  lastTouch: (0 | 1) | null;
  /** Player id of last touch. */
  lastTouchPlayer: number | null;
}

export type Team = 0 | 1;

export interface PlayerState {
  id: number;
  team: Team;
  pos: Vec2;
  vel: Vec2;
  /** Facing angle, radians. Drives dribble touch offset and turn cost. */
  facing: number;
  /** 0..1 stamina-ish fatigue; drains on sprint, feeds max speed. */
  energy: number;
  /** 0..1 how much the ball is under control this tick. */
  control: number;
  /** True while this player is the human-controlled one. */
  human: boolean;
  /** Current role anchor the AI steers to. */
  anchor: Vec2;
  /** 0..1 urgency from ball distance / possession. */
  urgency: number;
  /** Cooldown in seconds until action can be repeated (tackle recovery, shot recovery). */
  cooldown: number;
  sprinting: boolean;
  shielding: boolean;
  strafing: boolean;
  /**
   * Which job this player has. The AI plans from it, and the renderer and the drills read it to know who
   * is the keeper. Added in phase 3 because a keeper pushed up the pitch with the outfielders made
   * shooting practice meaningless: every shot went in.
   */
  role?: 'keeper' | 'centreBack' | 'fullBack' | 'holdingMid' | 'mid' | 'winger' | 'striker';
  /**
   * Set for a moment when a keeper commits to a shot: 'reach' when the dive was on target, 'wrong' when
   * he guessed. The renderer uses it to draw the dive, so a save is visible rather than mysterious.
   */
  diving?: 'reach' | 'wrong' | null;
}

export interface Goal {
  team: Team;
  /** Goal mouth segment, y range at the x line. */
  x: number;
  yMin: number;
  yMax: number;
}

export interface Pitch {
  length: number;
  width: number;
  goals: [Goal, Goal];
  box: { depth: number; width: number };
}

export interface WorldState {
  /** Simulation tick count at 120 Hz. */
  tick: number;
  /** Match clock, seconds, own clock so pausing is trivial. */
  clock: number;
  pitch: Pitch;
  ball: BallState;
  players: PlayerState[];
  score: [number, number];
  /** Bumped whenever score/pitch state changes discontinuously (reset). */
  epoch: number;
  /**
   * Set the moment a goal is scored, cleared by the drill or match when it restarts. Without this a
   * ball resting over the line would score on every tick; with it, a goal counts exactly once.
   */
  awaitingRestart: boolean;
}

/** What a drill or a match wants the sim to do. */
export interface TickInput {
  dt: number;
  /** Human intent, already resolved from buttons to an action. */
  intent: HumanIntent;
  /** Pressure from AI defenders, 0 = empty pitch. */
  opponents: PlayerState[];
  /** Extra numeric knobs the current drill sets. */
  params: Record<string, number>;
}

export interface HumanIntent {
  move: Vec2;
  moveMag: number;
  sprint: boolean;
  controlledSprint: boolean;
  shield: boolean;
  strafe: boolean;
  /** Requested kick, if any this tick. */
  kick: KickRequest | null;
  tackle: 'none' | 'stand' | 'hard' | 'slide';
}

export type KickKind =
  | 'groundPass'
  | 'drivenPass'
  | 'throughPass'
  | 'lob'
  | 'cross'
  | 'groundCross'
  | 'shot'
  | 'finesse'
  | 'chip'
  | 'power'
  | 'lowDriven';

export interface KickRequest {
  kind: KickKind;
  /** 0..1 from hold duration. */
  power: number;
  /** -1..1 aim offset from facing, driven by left stick. */
  aim: number;
  /** 0..1 shot assist, applied by the sim not the UI. */
  assist: number;
}
