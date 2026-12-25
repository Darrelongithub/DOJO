import type { Vec } from '../contracts/input';
import { GOAL, PITCH } from '../sim/ball';
import { BOARDS, wrap } from '../sim/world';
import type { World } from '../sim/world';

interface Pose { ball: Vec; z: number; player: Vec; facing: number }
const VOLT = '#d8ff3e';
const CHALK = '#eef5ef';

export function poseOf(w: World): Pose { return { ball: { ...w.ball.pos }, z: w.ball.z, player: { ...w.player.pos }, facing: w.player.facing }; }

/** Top-down pitch on a canvas. Reads the simulation, never changes it. */
export class PitchView {
  readonly el = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private cam: Vec | null = null;
  private trail: { x: number; y: number; z: number }[] = [];
  private stride = 0;
  private roll = 0;
  private lastBall: Vec = { x: 0, y: 0 };
  private lastPlayer: Vec = { x: 0, y: 0 };
  private shakeAmt = 0;
  private net = { amt: 0, y: 0, side: 1, age: 0 };

  constructor() {
    const g = this.el.getContext('2d', { alpha: false });
    if (!g) throw new Error('Canvas is not available');
    this.g = g;
    this.el.className = 'pitch';
    this.el.setAttribute('role', 'img');
    this.el.setAttribute('aria-label', 'Football pitch');
  }

  shake(amount: number): void { this.shakeAmt = Math.max(this.shakeAmt, amount); }
  ripple(speed: number, y: number, side: number): void { this.net = { amt: Math.min(1.4, speed / 18), y, side, age: 0 }; }

  /** `alpha` is how far we are between the last two simulation ticks, `dt` the real seconds since the last draw. */
  draw(w: World, was: Pose, alpha: number, dt: number): void {
    const { el, g } = this;
    // Capped: a 4K panel gains nothing here and integrated graphics would feel it.
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const cw = Math.round(el.clientWidth * dpr); const ch = Math.round(el.clientHeight * dpr);
    if (!cw || !ch) return;
    if (el.width !== cw || el.height !== ch) { el.width = cw; el.height = ch; }

    const mix = (a: number, b: number): number => a + (b - a) * alpha;
    const far = Math.hypot(w.ball.pos.x - was.ball.x, w.ball.pos.y - was.ball.y) > 1.5;
    const ball = far ? w.ball.pos : { x: mix(was.ball.x, w.ball.pos.x), y: mix(was.ball.y, w.ball.pos.y) };
    const z = far ? w.ball.z : mix(was.z, w.ball.z);
    const me = { x: mix(was.player.x, w.player.pos.x), y: mix(was.player.y, w.player.pos.y) };
    const facing = was.facing + wrap(w.player.facing - was.facing) * alpha;

    const s = cw / w.tuning.zoom;
    const view = { x: cw / s / 2, y: ch / s / 2 };
    const goalPull = me.x > 15 ? 4 : me.x < -15 ? -4 : 0;
    const limit = (v: number, half: number, edge: number): number => (edge <= half ? 0 : Math.max(half - edge, Math.min(edge - half, v)));
    const aim = {
      x: limit(me.x * 0.6 + ball.x * 0.4 + goalPull, view.x, PITCH.x + 5),
      y: limit(me.y * 0.6 + ball.y * 0.4, view.y, PITCH.y + 3),
    };
    if (!this.cam || Math.hypot(aim.x - this.cam.x, aim.y - this.cam.y) > 40) this.cam = aim;
    const ease = 1 - Math.exp(-5 * dt);
    this.cam = { x: this.cam.x + (aim.x - this.cam.x) * ease, y: this.cam.y + (aim.y - this.cam.y) * ease };
    this.shakeAmt *= Math.exp(-9 * dt);
    const jolt = this.shakeAmt * w.tuning.shake * 0.35;
    const t = performance.now() / 1000;
    const cx = this.cam.x + Math.sin(t * 71) * jolt; const cy = this.cam.y + Math.sin(t * 93) * jolt;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#0c1711'; g.fillRect(0, 0, cw, ch);
    g.setTransform(s, 0, 0, s, cw / 2 - cx * s, ch / 2 - cy * s);
    this.ground();
    this.goals(dt);
    this.boards();
    this.shadows(me, ball, z);
    this.body(me, facing, dt);
    this.ballAt(w, ball, z, dt);
    this.meter(w, me);
    this.lastBall = { ...ball }; this.lastPlayer = me;
  }

  private ground(): void {
    const { g } = this;
    const X = PITCH.x; const Y = PITCH.y;
    for (let i = 0; i < 20; i++) { g.fillStyle = i % 2 ? '#1a3a27' : '#1e422d'; g.fillRect(-X + i * 5.25, -Y, 5.3, Y * 2); }
    g.strokeStyle = 'rgba(238,245,239,.75)'; g.fillStyle = 'rgba(238,245,239,.75)'; g.lineWidth = 0.13;
    g.strokeRect(-X, -Y, X * 2, Y * 2);
    g.beginPath(); g.moveTo(0, -Y); g.lineTo(0, Y); g.moveTo(9.15, 0); g.arc(0, 0, 9.15, 0, Math.PI * 2); g.stroke();
    for (const d of [-1, 1]) {
      g.strokeRect(d * X, -20.16, -d * 16.5, 40.32);
      g.strokeRect(d * X, -9.16, -d * 5.5, 18.32);
      const spot = d * (X - 11);
      const a = Math.acos(5.5 / 9.15);
      g.beginPath(); g.arc(spot, 0, 9.15, (d > 0 ? Math.PI : 0) - a, (d > 0 ? Math.PI : 0) + a); g.stroke();
      g.beginPath(); g.arc(spot, 0, 0.2, 0, Math.PI * 2); g.fill();
    }
    g.beginPath(); g.arc(0, 0, 0.2, 0, Math.PI * 2); g.fill();
  }

  private goals(dt: number): void {
    const { g, net } = this;
    net.age += dt;
    const wave = net.amt * Math.exp(-3.5 * net.age) * Math.cos(net.age * 16);
    for (const d of [-1, 1]) {
      const x = d * PITCH.x;
      const push = (y: number): number => (d === net.side ? wave * Math.exp(-((y - net.y) ** 2) / 2.5) : 0);
      g.fillStyle = 'rgba(6,11,8,.5)'; g.fillRect(x, -GOAL.half, d * GOAL.depth, GOAL.half * 2);
      g.strokeStyle = 'rgba(238,245,239,.35)'; g.lineWidth = 0.04;
      g.beginPath();
      for (let i = 0; i <= 5; i++) {
        const depth = (GOAL.depth * i) / 5;
        for (let j = 0; j <= 18; j++) {
          const y = -GOAL.half + (GOAL.half * 2 * j) / 18;
          const px = x + d * (depth + push(y) * (i / 5));
          if (j) g.lineTo(px, y); else g.moveTo(px, y);
        }
      }
      for (let j = 0; j <= 18; j++) {
        const y = -GOAL.half + (GOAL.half * 2 * j) / 18;
        g.moveTo(x, y); g.lineTo(x + d * (GOAL.depth + push(y)), y);
      }
      g.stroke();
      g.strokeStyle = CHALK; g.lineWidth = 0.16; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, -GOAL.half); g.lineTo(x, GOAL.half); g.stroke();
      g.fillStyle = CHALK;
      for (const y of [-GOAL.half, GOAL.half]) { g.beginPath(); g.arc(x, y, 0.16, 0, Math.PI * 2); g.fill(); }
    }
  }

  private boards(): void {
    const { g } = this;
    for (const b of BOARDS) {
      g.save(); g.translate(b.x, b.y); g.rotate(b.angle);
      g.fillStyle = 'rgba(6,11,8,.35)'; g.fillRect(-0.1, -b.half + 0.25, 0.5, b.half * 2);
      g.fillStyle = '#0a120e'; g.fillRect(-0.2, -b.half, 0.4, b.half * 2);
      g.fillStyle = CHALK;
      for (let y = -b.half; y < b.half - 0.01; y += 0.9) g.fillRect(-0.2, y, 0.4, 0.45);
      g.restore();
    }
  }

  private shadows(me: Vec, ball: Vec, z: number): void {
    const { g } = this;
    g.fillStyle = 'rgba(4,9,6,.45)';
    g.beginPath(); g.ellipse(me.x + 0.25, me.y + 0.3, 0.8, 0.6, 0.6, 0, Math.PI * 2); g.fill();
    // Height reads from how far the shadow slides away and softens.
    g.fillStyle = `rgba(4,9,6,${Math.max(0.15, 0.55 - z * 0.04).toFixed(2)})`;
    g.beginPath(); g.ellipse(ball.x + 0.08 + z * 0.45, ball.y + 0.1 + z * 0.55, 0.24 + z * 0.02, 0.2 + z * 0.02, 0, 0, Math.PI * 2); g.fill();
  }

  private body(me: Vec, facing: number, dt: number): void {
    const { g } = this;
    const moved = Math.hypot(me.x - this.lastPlayer.x, me.y - this.lastPlayer.y);
    if (moved < 3) this.stride += moved * 2.4;
    const swing = dt > 0 ? Math.min(1, moved / dt / 5) : 0;
    const step = Math.sin(this.stride) * 0.45 * swing;
    g.save(); g.translate(me.x, me.y); g.rotate(facing); g.scale(1.35, 1.35);
    g.fillStyle = '#0a120e';
    for (const d of [-1, 1]) { g.beginPath(); g.ellipse(0.12 + d * step, d * 0.2, 0.26, 0.12, 0, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#c98f66'; g.lineWidth = 0.17; g.lineCap = 'round';
    for (const d of [-1, 1]) { g.beginPath(); g.moveTo(0, d * 0.45); g.lineTo(0.05 - d * step * 0.8, d * 0.62); g.stroke(); }
    g.fillStyle = CHALK; g.beginPath(); g.ellipse(0, 0, 0.3, 0.54, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c98f66'; g.beginPath(); g.arc(0.06, 0, 0.23, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#20150f'; g.beginPath(); g.arc(0.01, 0, 0.23, 0.9, Math.PI * 2 - 0.9); g.fill();
    g.restore();
  }

  private ballAt(w: World, ball: Vec, z: number, dt: number): void {
    const { g } = this;
    const at = { x: ball.x, y: ball.y - z * 0.35 };
    const speed = Math.hypot(w.ball.vel.x, w.ball.vel.y);
    this.trail.push({ ...at, z });
    const jumped = Math.hypot(ball.x - this.lastBall.x, ball.y - this.lastBall.y) > 6;
    if (jumped) this.trail = [];
    while (this.trail.length > Math.max(2, Math.round(0.16 / Math.max(dt, 0.004)))) this.trail.shift();
    const first = this.trail[0];
    if (first && speed > 14) {
      const fade = g.createLinearGradient(first.x, first.y, at.x, at.y);
      fade.addColorStop(0, 'rgba(216,255,62,0)'); fade.addColorStop(1, `rgba(216,255,62,${Math.min(0.75, (speed - 12) / 18).toFixed(2)})`);
      g.strokeStyle = fade; g.lineWidth = 0.3; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); for (const [i, p] of this.trail.entries()) if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y);
      g.stroke();
    }
    // Drawn larger than life so it can be read from two metres.
    const r = 0.28 * (1 + z * 0.09);
    if (!jumped) this.roll += Math.hypot(ball.x - this.lastBall.x, ball.y - this.lastBall.y) / 0.25;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(at.x, at.y, r, 0, Math.PI * 2); g.fill();
    g.save(); g.clip(); g.translate(at.x, at.y); g.rotate(Math.atan2(w.ball.vel.y, w.ball.vel.x || 0.001));
    g.fillStyle = '#18241d';
    for (let i = 0; i < 3; i++) {
      const a = this.roll + (i * Math.PI * 2) / 3;
      if (Math.cos(a) > 0) { g.beginPath(); g.ellipse(Math.sin(a) * r, (i - 1) * r * 0.45, r * 0.3 * Math.cos(a), r * 0.3, 0, 0, Math.PI * 2); g.fill(); }
    }
    g.restore();
  }

  private meter(w: World, me: Vec): void {
    const { g } = this;
    if (w.charging === null) return;
    const y = me.y + 1.1;
    g.fillStyle = 'rgba(6,11,8,.8)'; g.fillRect(me.x - 1.3, y, 2.6, 0.34);
    g.fillStyle = VOLT; g.fillRect(me.x - 1.23, y + 0.07, 2.46 * w.charging, 0.2);
  }
}
