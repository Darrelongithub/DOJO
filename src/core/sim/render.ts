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
 * Project a world point to screen. The pitch is drawn as a quadrilateral: the far edge is inset and
 * higher, the near edge is full width and low. Linear interpolation in both axes keeps it cheap and
 * keeps ball height a simple vertical offset.
 */
export function project(p: Vec2, z: number, cam: Camera, vp: Viewport): { x: number; y: number; scale: number } {
  const inset = 0.16 * cam.tilt;
  // u across the pitch (y axis), v down the pitch (x axis)
  const u = p.y / 68;
  const v = p.x / 105;

  const leftTop = vp.width * inset;
  const rightTop = vp.width * (1 - inset);
  const topY = vp.height * (0.1 + 0.12 * cam.tilt);
  const bottomY = vp.height * 0.94;

  // Camera centring: shift so cam.x/cam.y is at the middle of the screen, using the same span both ways.
  const spanX = cam.span;
  const spanY = (spanX * vp.height) / vp.width;
  const ox = (cam.x - 52.5) / spanX;
  const oy = (cam.y - 34) / spanY;

  const uu = clamp01(u - oy + 0.5);
  const vv = clamp01(v - ox + 0.5);

  const x = lerp(lerp(leftTop, rightTop, uu), lerp(vp.width - leftTop, rightTop, uu), vv);
  // Vertical position: the v axis spans top..bottom, but the near edge is lower than the far edge.
  const edgeTop = lerp(topY, topY + vp.height * 0.0, uu);
  const edgeBottom = lerp(bottomY - vp.height * 0.08, bottomY, uu);
  const yGround = lerp(edgeTop, edgeBottom, vv);

  const scale = lerp(0.82, 1.25, vv);
  const heightPx = (z / 2.44) * vp.height * 0.16 * scale;
  return { x, y: yGround - heightPx, scale };
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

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

  // stripes down the length of the pitch
  const stripes = 10;
  for (let i = 0; i < stripes; i++) {
    if (i % 2 === 0) continue;
    const x0 = (105 / stripes) * i;
    const x1 = (105 / stripes) * (i + 1);
    const a = project({ x: x0, y: 0 }, 0, cam, vp);
    const b = project({ x: x1, y: 0 }, 0, cam, vp);
    const c = project({ x: x1, y: 68 }, 0, cam, vp);
    const d = project({ x: x0, y: 68 }, 0, cam, vp);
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

  // goals: a shallow net drawn as short perpendicular ticks, which reads as a net at this scale
  for (const g of [0, 105]) {
    const yMin = 34 - 3.66;
    const yMax = 34 + 3.66;
    const depth = g === 0 ? -1.9 : 1.9;
    const a = project({ x: g, y: yMin }, 0, cam, vp);
    const b = project({ x: g, y: yMax }, 0, cam, vp);
    const c = project({ x: g + depth, y: yMax }, 0, cam, vp);
    const d = project({ x: g + depth, y: yMin }, 0, cam, vp);
    ctx.fillStyle = 'rgba(234,242,236,0.10)';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = TOKENS.chalk;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function drawPlayer(ctx: CanvasRenderingContext2D, p: PlayerState, cam: Camera, vp: Viewport, isHuman: boolean, showLabel: boolean): void {
  const s = project(p.pos, 0, cam, vp);
  const r = 15 * s.scale;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath();
  ctx.ellipse(s.x, s.y + r * 0.55, r * 1.05, r * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();

  const colour = isHuman ? TOKENS.flare : TOKENS.chalk;
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(s.x, s.y, r * 0.62, 0, Math.PI * 2);
  ctx.fill();

  // body: a rounded rectangle leaning in the facing direction, cheap but readable
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(Math.cos(p.facing) < 0 ? Math.PI : 0);
  ctx.fillStyle = colour;
  ctx.strokeStyle = TOKENS.ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-r * 0.34, -r * 0.1, r * 0.68, r * 1.25, r * 0.3);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // facing tick
  ctx.strokeStyle = colour;
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(s.x, s.y);
  ctx.lineTo(s.x + Math.cos(p.facing) * r * 1.55, s.y + Math.sin(p.facing) * r * 1.55);
  ctx.stroke();
  ctx.globalAlpha = 1;

  if (isHuman) {
    ctx.strokeStyle = TOKENS.flare;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r * 1.7, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (p.shielding) {
    ctx.strokeStyle = TOKENS.info;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r * 1.95, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (showLabel) {
    ctx.font = `600 ${Math.round(13 * s.scale)}px Barlow, sans-serif`;
    ctx.fillStyle = isHuman ? TOKENS.flare : TOKENS.muted;
    ctx.textAlign = 'center';
    ctx.fillText(isHuman ? 'You' : `#${p.id}`, s.x, s.y - r * 1.9);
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
