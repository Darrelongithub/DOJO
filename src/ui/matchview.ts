import type { Vec } from '../contracts/input';
import { wrap } from '../sim/body';
import { GOAL } from '../sim/ball';
import type { Man, Match } from '../sim/match';
import { CHALK, PitchView, VOLT } from './pitchview';

export const AWAY = '#f0704a';
const KEEPERS = ['#5fc9c1', '#e3b341'];
const TILT = 0.62;

export interface Pose { ball: Vec; z: number; men: { x: number; y: number; facing: number }[] }
export const posesOf = (m: Match): Pose => ({ ball: { ...m.ball.pos }, z: m.ball.z, men: m.men.map((x) => ({ x: x.pos.x, y: x.pos.y, facing: x.facing })) });
export interface Extras { gates?: readonly Vec[]; gate?: number; line?: number | null; ghost?: { me: Vec; ball: Vec } | null; frozen?: boolean; marks?: readonly { at: Vec; label: string }[] }

/** Any match or drill, from above or from the main stand. */
export class MatchView extends PitchView {
  side = false;
  private onScreen = new WeakSet<Match>();

  show(m: Match, was: Pose, alpha: number, dt: number, extra: Extras = {}): void {
    const { el, g } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const cw = Math.round(el.clientWidth * dpr); const ch = Math.round(el.clientHeight * dpr);
    if (!cw || !ch) return;
    if (el.width !== cw || el.height !== ch) { el.width = cw; el.height = ch; }
    const mix = (a: number, b: number): number => a + (b - a) * alpha;
    const pos = (x: Man): Vec => { const p = was.men[x.id]; return p && Math.hypot(p.x - x.pos.x, p.y - x.pos.y) < 1.5 ? { x: mix(p.x, x.pos.x), y: mix(p.y, x.pos.y) } : x.pos; };
    const jumped = Math.hypot(m.ball.pos.x - was.ball.x, m.ball.pos.y - was.ball.y) > 1.5;
    const ball = jumped ? m.ball.pos : { x: mix(was.ball.x, m.ball.pos.x), y: mix(was.ball.y, m.ball.pos.y) };
    const z = jumped ? m.ball.z : mix(was.z, m.ball.z);

    const tilt = this.side ? TILT : 1;
    const zoom = this.side ? 58 : m.size.x > 50 ? 56 : Math.min(56, m.size.x * 1.7);
    const s = cw / zoom;
    const view = { x: zoom / 2, y: ch / s / tilt / 2 };
    const limit = (v: number, half: number, edge: number): number => (edge <= half ? 0 : Math.max(half - edge, Math.min(edge - half, v)));
    const me = pos(m.me);
    const near = Math.hypot(me.x - ball.x, me.y - ball.y) < view.x;
    const w = near ? 0.3 : 0.15;
    const aim = { x: limit(me.x * w + ball.x * (1 - w), view.x, m.size.x + 4), y: limit(me.y * w + ball.y * (1 - w), view.y, m.size.y + 3) };
    if (!this.cam || !this.onScreen.has(m)) { this.cam = aim; this.onScreen.add(m); }
    const ease = 1 - Math.exp(-4.5 * dt);
    this.cam = { x: this.cam.x + (aim.x - this.cam.x) * ease, y: this.cam.y + (aim.y - this.cam.y) * ease };
    this.shakeAmt *= Math.exp(-9 * dt);
    const jolt = this.shakeAmt * m.tuning.shake * 0.35;
    const t = performance.now() / 1000;
    const cx = this.cam.x + Math.sin(t * 71) * jolt; const cy = this.cam.y + Math.sin(t * 93) * jolt;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#0c1711'; g.fillRect(0, 0, cw, ch);
    g.setTransform(s, 0, 0, s * tilt, cw / 2 - cx * s, ch / 2 - cy * s * tilt);
    this.ground(m.size);
    this.goals(dt, m.size.x);
    this.guides(m, extra);

    const men = m.men.map((x) => ({ x, at: pos(x) })).sort((a, b) => a.at.y - b.at.y);
    g.fillStyle = 'rgba(4,9,6,.45)';
    for (const { at } of men) { g.beginPath(); g.ellipse(at.x + 0.25, at.y + 0.3, 0.8, 0.6, 0.6, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = `rgba(4,9,6,${Math.max(0.15, 0.55 - z * 0.04).toFixed(2)})`;
    g.beginPath(); g.ellipse(ball.x + 0.08 + (this.side ? 0 : z * 0.45), ball.y + 0.1 + (this.side ? 0 : z * 0.55), 0.24 + z * 0.02, 0.2 + z * 0.02, 0, 0, Math.PI * 2); g.fill();
    if (extra.ghost) this.ghost(extra.ghost);
    const lift = this.side ? 0.85 / TILT : 0.35;
    let drawn = false;
    for (const { x, at } of men) {
      if (this.side && !drawn && ball.y < at.y) { this.ballAt(m.ball.vel, ball, z, dt, lift); drawn = true; }
      this.man(m, x, at, was, alpha, dt);
    }
    if (!drawn) this.ballAt(m.ball.vel, ball, z, dt, lift);
    if (this.side) this.frames(m.size.x);
    for (const k of extra.marks ?? []) this.label(k.at, k.label);
    this.meter(m.charging, me);
  }

  private man(m: Match, x: Man, at: Vec, was: Pose, alpha: number, dt: number): void {
    const { g } = this;
    const from = was.men[x.id]?.facing ?? x.facing;
    const facing = from + wrap(x.facing - from) * alpha;
    const shirt = x.keeper ? KEEPERS[x.team] ?? CHALK : x.team === 0 ? CHALK : AWAY;
    const ring = (colour: string, r: number, width: number): void => { g.strokeStyle = colour; g.lineWidth = width; g.beginPath(); g.arc(at.x, at.y, r, 0, Math.PI * 2); g.stroke(); };
    if (x === m.me) ring(VOLT, 1.05, 0.16);
    else if (x === m.passTo && x.team === 0) ring('rgba(216,255,62,.5)', 1.05, 0.1);
    // He is about to go in. That is the moment to move the ball.
    if (x.lungeAt !== null && x.team === 1) ring('#ffd23e', 1.15 + Math.max(0, x.lungeAt - m.now) / 500, 0.18);
    if (x.run) { g.fillStyle = 'rgba(238,245,239,.55)'; const a = Math.atan2(x.vel.y, x.vel.x); for (let i = 1; i < 4; i++) { g.beginPath(); g.arc(at.x + Math.cos(a) * (1 + i * 0.8), at.y + Math.sin(a) * (1 + i * 0.8), 0.13, 0, Math.PI * 2); g.fill(); } }
    const step = this.stepOf(x.id, at, dt);
    const down = x.busy === 'slide' || x.busy === 'dive';
    g.globalAlpha = x.busy === 'beaten' ? 0.6 : 1;
    if (this.side) this.upright(at, facing, step, shirt, down ? Math.sign(x.vel.x || x.vel.y || 1) : 0);
    else {
      if (down) { g.save(); g.translate(at.x, at.y); g.rotate(Math.atan2(x.vel.y, x.vel.x)); g.scale(1.5, 0.8); g.translate(-at.x, -at.y); }
      this.body(at, facing, step, shirt);
      if (down) g.restore();
    }
    g.globalAlpha = 1;
  }

  /** Seen from the stand: a standing figure, squash undone. */
  private upright(at: Vec, facing: number, step: number, shirt: string, down: number): void {
    const { g } = this;
    const look = Math.cos(facing);
    g.save(); g.translate(at.x, at.y); g.scale(1.12, 1.12 / TILT);
    if (down) g.rotate((down * Math.PI) / 2.6);
    g.lineCap = 'round';
    g.strokeStyle = '#0a120e'; g.lineWidth = 0.2;
    for (const d of [-1, 1]) { g.beginPath(); g.moveTo(d * 0.1, -0.62); g.lineTo(d * 0.1 + d * step * 0.9, -0.02); g.stroke(); }
    g.strokeStyle = '#c98f66'; g.lineWidth = 0.13;
    for (const d of [-1, 1]) { g.beginPath(); g.moveTo(d * 0.24, -1.2); g.lineTo(d * 0.34 - d * step * 0.6, -0.78); g.stroke(); }
    g.fillStyle = shirt; g.beginPath(); g.roundRect(-0.27, -1.32, 0.54, 0.74, 0.14); g.fill();
    g.fillStyle = '#c98f66'; g.beginPath(); g.arc(look * 0.05, -1.53, 0.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#20150f'; g.beginPath(); g.arc(look * -0.02, -1.58, 0.2, Math.PI * 0.95, Math.PI * 2.05); g.fill();
    g.restore();
  }

  private frames(x: number): void {
    const { g } = this;
    const up = (GOAL.height * 0.85) / TILT;
    g.strokeStyle = CHALK; g.lineWidth = 0.16; g.lineCap = 'round';
    for (const d of [-1, 1]) {
      g.beginPath(); g.moveTo(d * x, -GOAL.half); g.lineTo(d * x, -GOAL.half - up); g.lineTo(d * x, GOAL.half - up); g.lineTo(d * x, GOAL.half); g.stroke();
    }
  }

  private guides(m: Match, e: Extras): void {
    const { g } = this;
    if (e.line !== undefined && e.line !== null) {
      g.strokeStyle = VOLT; g.lineWidth = 0.18; g.setLineDash([1, 0.8]);
      g.beginPath(); g.moveTo(e.line, -m.size.y); g.lineTo(e.line, m.size.y); g.stroke(); g.setLineDash([]);
    }
    for (const [i, p] of (e.gates ?? []).entries()) {
      if (i < (e.gate ?? 0)) continue;
      const next = i === (e.gate ?? 0);
      g.strokeStyle = next ? VOLT : 'rgba(238,245,239,.4)'; g.lineWidth = next ? 0.25 : 0.12;
      g.beginPath(); g.arc(p.x, p.y, 1.8, 0, Math.PI * 2); g.stroke();
    }
  }
  private ghost(p: { me: Vec; ball: Vec }): void {
    const { g } = this;
    g.strokeStyle = 'rgba(238,245,239,.6)'; g.lineWidth = 0.12;
    g.beginPath(); g.arc(p.me.x, p.me.y, 0.7, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(238,245,239,.5)'; g.beginPath(); g.arc(p.ball.x, p.ball.y, 0.22, 0, Math.PI * 2); g.fill();
  }
  private label(at: Vec, text: string): void {
    const { g } = this;
    g.save(); g.translate(at.x, at.y); g.scale(1, this.side ? 1 / TILT : 1);
    g.font = "700 1.3px 'Barlow Condensed'"; g.textAlign = 'center';
    g.lineWidth = 0.35; g.strokeStyle = '#0a120e'; g.lineJoin = 'round'; const y = this.side ? -2.1 : -1.4;
    g.strokeText(text, 0, y); g.fillStyle = VOLT; g.fillText(text, 0, y);
    g.restore();
  }
}
