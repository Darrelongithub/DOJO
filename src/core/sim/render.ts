/**
 * Canvas renderer. Canvas2D on purpose: ~24 circles, a pitch and a shadow are not a WebGL problem,
 * and a smaller bundle boots faster on the modest laptop the brief targets.
 *
 * Two things this file is not allowed to do:
 *  - smooth or delay input (it only draws),
 *  - invent its own colours. Everything comes from the theme tokens, mirrored in TOKENS here so the
 *    pitch matches the panels beside it exactly.
 *
 * The perspective is the design's side-on broadcast view: the far touchline is narrower than the near
 * one, which is what makes depth readable at a glance and makes ball height legible through shadow.
 */

import type { BallState, PlayerState, Vec2, WorldState } from '../contracts/index.ts';
import { GOAL_HEIGHT, PITCH } from './pitch.ts';

export interface Camera {
  /** World point the camera is centred on. */
  x: number;
  y: number;
  /** Metres of pitch visible left to right. Smaller = closer. */
  span: number;
  /** 0 = perfectly top down, 1 = fully side on. The design uses 0.55. */
  tilt: number;
}

export interface Viewport {
  width: number;
  height: number;
  dpr: number;
}

/** Mirrors src/ui/theme.css. A test asserts these stay in sync with the stylesheet. */
export const TOKENS = {
  ink: '#07131C',
  turf: '#0D2A2E',
  turf2: '#123539',
  chalk: '#EAF2EC',
  flare: '#FF6A1F',
  muted: '#9DB4B5',
  line: '#1B3A41',
  good: '#6FE0A8',
  info: '#7FB2FF',
  bad: '#FF7B7B',
} as const;

/**
 * Project a world point to screen.
 *
 * The view is down the pitch, the way the game's own camera works and the way design/pitch-drill.html
 * draws it: your own end is wide at the bottom, the far goal is small at the top. Attacking means moving
 * up the screen, which is the one orientation a player already has in their hands.
 *
 * Perspective is a scale that grows with depth, integrated for the vertical axis. Integrating is what
 * makes the far half of the pitch look compressed and the near half open; multiplying y by a single
 * scale gives a flat, wrong pitch that reads as a diagram rather than a place.
 *
 * There is no clamping. Clamping is what put the whole pitch in a corner once: a point outside the
 * camera window has to leave the frame, not stick to its edge.
 */
// Near (your own end, bottom of the screen) is larger than far. Getting this the wrong way round makes
// the pitch a funnel the wrong way up, which is exactly how it looked before this was fixed.
const NEAR_SCALE = 1.06;
const FAR_SCALE = 0.8;
const depthScale = (x: number): number => lerp(NEAR_SCALE, FAR_SCALE, clamp01(x / PITCH.length));

/**
 * Pixels per metre.
 *
 * Two things decide it. The requested span sets the zoom: a wide view shows the whole pitch, a drill
 * shows the final third. The frame width is a hard cap, because the pitch is 68 m across and a winger
 * who is drawn off the edge of the canvas cannot be seen or aimed at.
 */
function pixelsPerMetre(cam: Camera, vp: Viewport): number {
  const widthCap = (vp.width * 0.99) / (68 * NEAR_SCALE);
  const zoom = vp.height / cam.span;
  return Math.min(widthCap, zoom);
}

export function project(p: Vec2, z: number, cam: Camera, vp: Viewport): { x: number; y: number; scale: number } {
  const ppm = pixelsPerMetre(cam, vp);
  const scale = depthScale(p.x);
  const x = vp.width / 2 + (p.y - 34) * ppm * scale;

  // Exact integral of the linear scale between the camera's x and this point: trapezoid rule.
  const lo = Math.min(cam.x, p.x);
  const hi = Math.max(cam.x, p.x);
  const sLo = NEAR_SCALE + (FAR_SCALE - NEAR_SCALE) * clamp01(lo / PITCH.length);
  const sHi = NEAR_SCALE + (FAR_SCALE - NEAR_SCALE) * clamp01(hi / PITCH.length);
  const area = ((sLo + sHi) / 2) * (hi - lo);
  const up = p.x >= cam.x ? area : -area;
  const centreY = vp.height * 0.52;
  const yGround = centreY - up * ppm;
  const heightPx = (z / GOAL_HEIGHT) * vp.height * 0.13 * scale;
  return { x, y: yGround - heightPx, scale };
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * The camera every screen should start from: the whole pitch across the width, both goals in view, no
 * pan yet. Panning is a feature to add on purpose, not a default that surprises the player.
 */
export function homeCamera(): Camera {
  // No zoom: the whole length of the pitch is visible, which is the honest "show me everything" view.
  // It letterboxes on a 16:9 canvas because the pitch is 105 by 68 and the screen is 1.55:1, and faking
  // that away would mean distorting the pitch. Drills zoom in instead; see followCamera.
  return { x: 52.5, y: 34, span: 113, tilt: 0.55 };
}

/** The camera a drill uses: about 60 m of pitch, following a point, never off the edge. */
export function drillCamera(focusX: number): Camera {
  return followCamera({ x: focusX, y: 34 }, 62);
}

/**
 * A camera that follows a point without ever looking off the edge of the pitch. Drills use this: the
 * action is close enough to read, and the goals stay in frame when they matter.
 */
export function followCamera(focus: Vec2, span: number, tilt = 0.55): Camera {
  const half = span / 2;
  const minX = half - 4;
  const maxX = 105 - half + 4;
  const x = maxX < minX ? 52.5 : Math.min(maxX, Math.max(minX, focus.x));
  return { x, y: 34, span, tilt };
}

export interface RenderOptions {
  cam: Camera;
  /** Blend between previous and current simulation state; drawing only. */
  alpha: number;
  /** Draw the ideal path as a dashed chalk line. */
  ghost?: { from: Vec2; path: Vec2[]; colour: string } | null;
  /** Draw the attempt's actual path. */
  trail?: Vec2[];
  showLabels?: boolean;
  /** Highlight a player id as "you". */
  humanId?: number;
  /** Aim guide from the human player, in radians. */
  aim?: { angle: number; power: number; assist: boolean } | null;
  /** mowing stripe stripe direction marker for a slow pan. */
  timeSec?: number;
}

/**
 * Interesting detail: the grass is not a flat fill. Alternating stripes are what makes motion
 * legible — without them a rolling ball looks static on a dark background.
 */
function drawPitch(ctx: CanvasRenderingContext2D, vp: Viewport, cam: Camera): void {
  const corners = {
    farLeft: project({ x: 0, y: 0 }, 0, cam, vp),
    farRight: project({ x: 105, y: 0 }, 0, cam, vp),
    nearRight: project({ x: 105, y: 68 }, 0, cam, vp),
    nearLeft: project({ x: 0, y: 68 }, 0, cam, vp),
  };
  ctx.fillStyle = TOKENS.turf;
  ctx.beginPath();
  ctx.moveTo(corners.farLeft.x, corners.farLeft.y);
  ctx.lineTo(corners.farRight.x, corners.farRight.y);
  ctx.lineTo(corners.nearRight.x, corners.nearRight.y);
  ctx.lineTo(corners.nearLeft.x, corners.nearLeft.y);
  ctx.closePath();
  ctx.fill();

  // Mowing stripes run the length of the pitch, so on screen they are vertical bands. Without them a
  // rolling ball on a dark pitch looks static.
  const stripes = 10;
  for (let i = 0; i < stripes; i++) {
    if (i % 2 === 0) continue;
    const y0 = (68 / stripes) * i;
    const y1 = (68 / stripes) * (i + 1);
    const a = project({ x: 0, y: y0 }, 0, cam, vp);
    const b = project({ x: 0, y: y1 }, 0, cam, vp);
    const c = project({ x: 105, y: y1 }, 0, cam, vp);
    const d = project({ x: 105, y: y0 }, 0, cam, vp);
    ctx.fillStyle = TOKENS.turf2;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // markings
  ctx.strokeStyle = TOKENS.chalk;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 3;
  const line = (pts: Vec2[], close = false): void => {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const s = project(p, 0, cam, vp);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    if (close) ctx.closePath();
    ctx.stroke();
  };
  const rect = (x0: number, y0: number, x1: number, y1: number): void =>
    line([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], true);

  rect(0, 0, 105, 68);
  line([{ x: 52.5, y: 0 }, { x: 52.5, y: 68 }]);
  // centre circle, sampled
  const circle = (cx: number, cy: number, r: number): void => {
    const pts: Vec2[] = [];
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 24) pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    line([...pts, pts[0]!]);
  };
  circle(52.5, 34, 9.15);
  // boxes and six-yard boxes at both ends
  rect(0, 34 - 20.16, 16.5, 34 + 20.16);
  rect(105 - 16.5, 34 - 20.16, 105, 34 + 20.16);
  rect(0, 34 - 9.16, 5.5, 34 + 9.16);
  rect(105 - 5.5, 34 - 9.16, 105, 34 + 9.16);
  // penalty spots
  for (const x of [11, 94]) {
    const s = project({ x, y: 34 }, 0, cam, vp);
    ctx.beginPath();
    ctx.arc(s.x, s.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = TOKENS.chalk;
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Goals: a shade behind the line, a back edge, and two posts. A mesh at 8 px per metre turns into a
  // grey smear, so the shape carries the goal and the line itself stays the heaviest thing there.
  for (const g of [0, 105]) {
    const yMin = 34 - 3.66;
    const yMax = 34 + 3.66;
    const dir = g === 0 ? -1 : 1;
    const depth = 2.4 * dir;
    // In this view a goal is a mouth you look into: the net sits behind the line, further from you.
    const back = project({ x: g + depth, y: yMin }, 0, cam, vp);
    const back2 = project({ x: g + depth, y: yMax }, 0, cam, vp);
    const a = project({ x: g, y: yMin }, 0, cam, vp);
    const b = project({ x: g, y: yMax }, 0, cam, vp);
    const c = back2;
    const d = back;

    ctx.fillStyle = 'rgba(234,242,236,0.13)';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = TOKENS.chalk;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(c.x, c.y);
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(d.x, d.y);
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();

    // The goal line: heavier than every other marking, because this is the line the ball must fully cross.
    ctx.globalAlpha = 1;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  p: PlayerState,
  cam: Camera,
  vp: Viewport,
  isHuman: boolean,
  showLabel: boolean,
): void {
  const s = project(p.pos, 0, cam, vp);
  const r = 13 * s.scale;

  // Shadow: the only cue that the mark stands on the grass rather than floating on it.
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath();
  ctx.ellipse(s.x, s.y + r * 0.62, r * 1.05, r * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();

  // Opponents are muted so your team reads at a glance; you are the only flare mark on the pitch.
  // Your team is chalk, opponents are dark shirts with a light rim, you are the only flare mark. Three
  // teams have to be distinguishable at two metres without reading a label.
  const fill = isHuman ? TOKENS.flare : p.team === 0 ? TOKENS.chalk : TOKENS.ink;
  const ring = isHuman ? TOKENS.flare : p.team === 0 ? TOKENS.ink : TOKENS.muted;

  ctx.fillStyle = fill;
  ctx.strokeStyle = ring;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(s.x, s.y, r * 0.72, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Facing: a short tick from the rim outward. A tick outside the body keeps the mark a circle (which
  // reads as a player) while making a half-turn visible.
  ctx.strokeStyle = fill;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(s.x + Math.cos(p.facing) * r * 0.78, s.y + Math.sin(p.facing) * r * 0.78);
  ctx.lineTo(s.x + Math.cos(p.facing) * r * 1.42, s.y + Math.sin(p.facing) * r * 1.42);
  ctx.stroke();
  ctx.lineCap = 'butt';

  if (isHuman) {
    ctx.strokeStyle = TOKENS.flare;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r * 1.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // A dive: the keeper's mark stretches toward the ball's side, so a save is something you saw happen.
  if (p.diving) {
    const dir = p.diving === 'reach' ? 1 : -1;
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = TOKENS.good;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(s.x + dir * r * 0.9, s.y, r * 1.5, r * 0.55, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (p.shielding) {
    ctx.strokeStyle = TOKENS.info;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r * 1.75, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (showLabel) {
    ctx.font = `600 ${Math.round(12 * s.scale)}px Barlow, sans-serif`;
    ctx.fillStyle = isHuman ? TOKENS.flare : TOKENS.muted;
    ctx.textAlign = 'center';
    ctx.fillText(isHuman ? 'YOU' : `#${p.id}`, s.x, s.y - r * 1.7);
    ctx.textAlign = 'left';
  }
}

function drawBall(ctx: CanvasRenderingContext2D, b: BallState, cam: Camera, vp: Viewport): void {
  const ground = project(b.pos, 0, cam, vp);
  const air = project(b.pos, b.z, cam, vp);
  // The shadow is the height read. Shrink and fade with altitude, offset by the lamp direction.
  const k = 1 / (1 + b.z * 0.5);
  ctx.fillStyle = `rgba(0,0,0,${0.45 * k})`;
  ctx.beginPath();
  ctx.ellipse(ground.x + b.z * 2.2, ground.y + 2, 9 * k * ground.scale, 4 * k * ground.scale, 0, 0, Math.PI * 2);
  ctx.fill();

  const r = 8.5 * air.scale;
  ctx.fillStyle = TOKENS.chalk;
  ctx.strokeStyle = TOKENS.ink;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(air.x, air.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // A faint spin indicator so curve is visible even to a player who cannot see the ball bend yet.
  if (Math.abs(b.spin) > 6 && b.z > 0.15) {
    ctx.strokeStyle = TOKENS.info;
    ctx.globalAlpha = Math.min(0.5, Math.abs(b.spin) / 60);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(air.x, air.y, r + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  w: WorldState,
  vp: Viewport,
  opts: RenderOptions,
): void {
  ctx.save();
  ctx.clearRect(0, 0, vp.width, vp.height);
  drawPitch(ctx, vp, opts.cam);

  // floodlight lamps, exactly as in the design: two soft circles top left and right
  const grad1 = ctx.createRadialGradient(vp.width * 0.06, 0, 0, vp.width * 0.06, 0, vp.width * 0.36);
  grad1.addColorStop(0, 'rgba(191,232,224,0.14)');
  grad1.addColorStop(1, 'rgba(191,232,224,0)');
  ctx.fillStyle = grad1;
  ctx.fillRect(0, 0, vp.width, vp.height);
  const grad2 = ctx.createRadialGradient(vp.width * 0.94, 0, 0, vp.width * 0.94, 0, vp.width * 0.36);
  grad2.addColorStop(0, 'rgba(191,232,224,0.14)');
  grad2.addColorStop(1, 'rgba(191,232,224,0)');
  ctx.fillStyle = grad2;
  ctx.fillRect(0, 0, vp.width, vp.height);

  // ghost path (ideal) behind everything else
  if (opts.ghost) {
    ctx.strokeStyle = opts.ghost.colour;
    ctx.lineWidth = 5;
    ctx.setLineDash([4, 14]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    opts.ghost.path.forEach((p, i) => {
      const s = project(p, 0, opts.cam, vp);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // attempt trail
  if (opts.trail && opts.trail.length > 1) {
    ctx.strokeStyle = TOKENS.info;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 3;
    ctx.beginPath();
    opts.trail.forEach((p, i) => {
      const s = project(p, 0, opts.cam, vp);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // aim guide: a short fan at the current power, in flare so it reads as "this is what will happen"
  if (opts.aim) {
    const human = w.players.find((p) => p.human);
    if (human) {
      const len = 6 + opts.aim.power * 14;
      const tip = {
        x: human.pos.x + Math.cos(opts.aim.angle) * len,
        y: human.pos.y + Math.sin(opts.aim.angle) * len,
      };
      const a = project(human.pos, 0, opts.cam, vp);
      const b = project(tip, 0, opts.cam, vp);
      ctx.strokeStyle = opts.aim.assist ? TOKENS.info : TOKENS.flare;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // players: far to near, so depth sorting is honest
  const sorted = [...w.players].sort((p, q) => p.pos.y - q.pos.y);
  for (const p of sorted) drawPlayer(ctx, p, opts.cam, vp, p.id === opts.humanId || p.human, opts.showLabels ?? false);

  drawBall(ctx, w.ball, opts.cam, vp);
  ctx.restore();
}
