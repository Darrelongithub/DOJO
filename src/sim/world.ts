import { TICK_HZ } from '../contracts/game-state';
import type { BallState, PlayerState } from '../contracts/game-state';
import type { Vec } from '../contracts/input';
import { InputBuffer } from '../input/buffer';
import { crossLine, GOAL, holdInNet, moveBall, PITCH } from './ball';
import { FAKES, KICKS, UPGRADABLE } from './kicks';
import type { Kick } from './kicks';
import type { Tuning } from './tuning';

export const DT = 1 / TICK_HZ;
export const TICK_MS = 1000 / TICK_HZ;

export interface Board { x: number; y: number; angle: number; half: number }
/** Rebound boards face the middle of the attacking half, so a pass into one comes back for a first touch. */
export const BOARDS: readonly Board[] = ([[21, -7], [21, 7], [41, -14], [41, 14]] as const).map(([x, y]) => ({ x, y, half: 1.8, angle: Math.atan2(-y, 30 - x) }));

export type WorldEvent =
  | { type: 'kick'; actionId: string; power: number; speed: number; firstTime: boolean }
  | { type: 'touch'; hard: boolean }
  | { type: 'fake' }
  | { type: 'bounce'; speed: number }
  | { type: 'board'; speed: number }
  | { type: 'post'; speed: number }
  | { type: 'goal'; speed: number; y: number; z: number; actionId: string }
  | { type: 'out' }
  /** The second press came after the ball had already gone. */
  | { type: 'tooLate'; actionId: string }
  | { type: 'newBall' };

/** The slice of input events the simulation needs. */
export type Command =
  | { type: 'start'; seq: number; actionId: string; supersedes?: number }
  | { type: 'end'; seq: number; holdMs: number; cancelled: boolean };

interface Pending { t: number; seq: number; actionId: string; power: number; hadBall: boolean }
interface Charge { seq: number; actionId: string; since: number }

const START: Vec = { x: 28, y: 0 };
/** A dribbled ball is hit with backspin, so it checks up for you instead of running away. m/s² */
const CHECK_UP = 9;
const MAX_CONTROL_HEIGHT = 1.6;

/** One player, one ball, empty pitch. No clock and no randomness: the same inputs always replay the same way. */
export class World {
  tick = 0;
  player: PlayerState = { pos: { ...START }, vel: { x: 0, y: 0 }, facing: 0 };
  ball: BallState = { pos: { x: START.x + 0.6, y: 0 }, z: 0, vel: { x: 0, y: 0 }, vz: 0, spin: { side: 0, top: 0 } };
  hasBall = false;
  dead: 'goal' | 'out' | null = null;
  readonly active = new Set<string>();

  private states = new Map<number, string>();
  private charge: Charge | null = null;
  private pending = new InputBuffer<Pending>();
  private nextTouch = 0;
  private noTouchUntil = 0;
  private deadUntil = 0;
  private burstUntil = 0;
  private lastKick = '';
  private events: WorldEvent[] = [];

  constructor(public tuning: Tuning) {}

  get now(): number { return this.tick * TICK_MS; }
  /** 0..1 while a kick is being charged, else null. */
  get charging(): number | null { return this.charge ? Math.min(1, (this.now - this.charge.since) / this.tuning.fullPowerMs) : null; }

  command(c: Command): void {
    if (c.type === 'end') { this.finish(c.seq, c.holdMs, c.cancelled); return; }
    if (c.supersedes !== undefined) { this.upgrade(c.supersedes, c.actionId); return; }
    if (KICKS[c.actionId]) this.charge = { seq: c.seq, actionId: c.actionId, since: this.now };
    else { this.states.set(c.seq, c.actionId); this.active.add(c.actionId); }
  }

  /** Drops held inputs, for pauses and lost pads. */
  letGo(): void { this.states.clear(); this.active.clear(); this.charge = null; this.pending.clear(); }

  newBall(): void {
    const { pos, facing } = this.player;
    pos.x = clamp(pos.x, PITCH.x - 3); pos.y = clamp(pos.y, PITCH.y - 2);
    this.ball = { pos: { x: pos.x + Math.cos(facing) * 0.6, y: pos.y + Math.sin(facing) * 0.6 }, z: 0, vel: { ...this.player.vel }, vz: 0, spin: { side: 0, top: 0 } };
    this.dead = null; this.noTouchUntil = 0; this.nextTouch = 0;
    this.pending.clear();
    this.events.push({ type: 'newBall' });
  }

  restart(): void {
    this.player = { pos: { ...START }, vel: { x: 0, y: 0 }, facing: 0 };
    this.newBall();
  }

  step(move: Vec): WorldEvent[] {
    this.tick++;
    this.movePlayer(move);
    if (this.dead) { if (this.now >= this.deadUntil) this.newBall(); } else { this.control(move); this.kick(move); }
    this.stepBall();
    const out = this.events;
    this.events = [];
    return out;
  }

  private finish(seq: number, holdMs: number, cancelled: boolean): void {
    const state = this.states.get(seq);
    if (state !== undefined) { this.states.delete(seq); this.active.delete(state); return; }
    const c = this.charge;
    if (c?.seq !== seq) return;
    this.charge = null;
    if (cancelled) return;
    const delay = KICKS[c.actionId]?.delayMs ?? (UPGRADABLE.has(c.actionId) || KICKS[c.actionId]?.kind === 'shot' ? this.tuning.shotDelay : this.tuning.passDelay);
    this.pending.push({ t: this.now + delay, seq, actionId: c.actionId, power: Math.min(1, holdMs / this.tuning.fullPowerMs), hadBall: this.hasBall });
  }

  private upgrade(seq: number, actionId: string): void {
    const waiting = this.pending.find((p) => p.seq === seq);
    const target = this.charge?.seq === seq ? this.charge : waiting;
    if (!target) { this.events.push({ type: 'tooLate', actionId }); return; }
    if (!FAKES.has(actionId)) { target.actionId = actionId; return; }
    if (waiting) this.pending.remove(waiting); else this.charge = null;
    this.burstUntil = this.now + 350;
    this.nextTouch = 0;
    this.events.push({ type: 'fake' });
  }

  private movePlayer(move: Vec): void {
    const k = this.tuning;
    const { player: p, active } = this;
    const want = Math.min(1, Math.hypot(move.x, move.y));
    const sprint = active.has('sprint');
    const slow = active.has('strafe-dribble') || active.has('shield');
    const burst = this.now < this.burstUntil;
    const top = active.has('stop-ball') ? 0 : slow ? k.slowSpeed : burst || sprint ? k.sprintSpeed : active.has('controlled-sprint') ? k.controlledSpeed : k.jogSpeed;
    const was = Math.hypot(p.vel.x, p.vel.y);
    let dx = move.x * top - p.vel.x;
    let dy = move.y * top - p.vel.y;
    const change = Math.hypot(dx, dy);
    // Grip fades from jog to sprint with real speed, so letting go of R2 before a turn is worth it.
    const fast = Math.min(1, Math.max(0, (was - k.jogSpeed) / Math.max(0.1, k.sprintSpeed - k.jogSpeed)));
    const grip = burst ? k.jogTurn * 1.5 : k.jogTurn + (k.sprintTurn - k.jogTurn) * fast;
    if (change > grip * DT) { dx *= (grip * DT) / change; dy *= (grip * DT) / change; }
    p.vel.x += dx; p.vel.y += dy;
    const now = Math.hypot(p.vel.x, p.vel.y);
    const cap = was + (burst ? 2 : 1) * k.acceleration * DT;
    if (now > cap) { p.vel.x *= cap / now; p.vel.y *= cap / now; }
    p.pos.x = clamp(p.pos.x + p.vel.x * DT, PITCH.x + (Math.abs(p.pos.y) < GOAL.half + 0.5 ? -0.3 : 2.5));
    p.pos.y = clamp(p.pos.y + p.vel.y * DT, PITCH.y + 2.5);
    if (want > 0.05 && !active.has('strafe-dribble')) p.facing = turn(p.facing, Math.atan2(move.y, move.x), 14 * DT);
  }

  private inReach(stretch = 1): boolean {
    const { ball: b, player: p } = this;
    return !this.dead && this.now >= this.noTouchUntil && b.z < MAX_CONTROL_HEIGHT && Math.hypot(b.pos.x - p.pos.x, b.pos.y - p.pos.y) <= this.tuning.reach * stretch;
  }

  /** Dribbling is a series of real touches. Between them the ball is loose, which is what makes sprinting risky. */
  private control(move: Vec): void {
    const k = this.tuning;
    const { ball: b, player: p } = this;
    if (!this.inReach()) {
      const gap = Math.hypot(b.pos.x - p.pos.x, b.pos.y - p.pos.y);
      if (gap > k.sprintTouch + k.reach) this.hasBall = false;
      const ahead = { x: b.vel.x - p.vel.x, y: b.vel.y - p.vel.y };
      const pace = Math.hypot(ahead.x, ahead.y);
      if (this.hasBall && b.z < 0.1 && pace > 0 && ahead.x * (b.pos.x - p.pos.x) + ahead.y * (b.pos.y - p.pos.y) > 0) {
        const f = Math.min(1, (CHECK_UP * DT) / pace);
        b.vel.x -= ahead.x * f; b.vel.y -= ahead.y * f;
      }
      return;
    }
    if (this.now < this.nextTouch) return;
    const speed = Math.hypot(p.vel.x, p.vel.y);
    const want = Math.hypot(move.x, move.y);
    const still = this.active.has('stop-ball') || (want < 0.05 && speed < 0.5);
    const first = !this.hasBall;
    const rel = { x: b.vel.x - p.vel.x, y: b.vel.y - p.vel.y };
    const incoming = Math.hypot(rel.x, rel.y);

    // Winding up a kick shortens the touch, so the ball is there when the foot arrives.
    const settingUp = this.charge !== null || this.pending.find(() => true) !== undefined;
    const sprinting = !settingUp && this.active.has('sprint') && speed > k.jogSpeed;
    const fast = !settingUp && this.active.has('controlled-sprint') && speed > k.jogSpeed;
    const lead = sprinting ? k.sprintTouch : fast ? (k.closeTouch + k.sprintTouch) / 2.4 : k.closeTouch;
    const dir = want > 0.05 ? Math.atan2(move.y, move.x) : p.facing;
    const gapTime = sprinting ? 0.42 : fast ? 0.26 : 0.16;
    const tx = p.pos.x + Math.cos(dir) * lead - b.pos.x;
    const ty = p.pos.y + Math.sin(dir) * lead - b.pos.y;
    const carry = still ? 0 : 1;
    // Just hard enough to run out of steam at the lead distance.
    const far = Math.hypot(tx, ty);
    const push = Math.min(1 / gapTime, Math.sqrt(2 * CHECK_UP * far) / (far || 1));
    b.vel.x = p.vel.x * carry + tx * push;
    b.vel.y = p.vel.y * carry + ty * push;
    b.spin = { side: 0, top: 0 };
    if (first && incoming > 6) {
      // A hard ball bounces off you unless you slow down and cushion it.
      const loose = k.firstTouch * (speed > k.jogSpeed + 0.5 ? 2 : 1) * (this.active.has('stop-ball') || this.active.has('shield') ? 0.3 : 1);
      b.vel.x += rel.x * loose; b.vel.y += rel.y * loose;
    }
    if (b.z > 0.2) b.vz = Math.min(b.vz, 0) * 0.2; else { b.z = 0; b.vz = 0; }
    this.nextTouch = this.now + gapTime * 1000;
    this.hasBall = true;
    if (first || !still) this.events.push({ type: 'touch', hard: first && incoming > 6 });
  }

  private kick(move: Vec): void {
    // On the ball you can stretch for it, and a kick you asked for always comes. Off it, the request goes stale.
    const patience = this.hasBall ? Infinity : this.tuning.earlyMs;
    const reachable = this.inReach(this.hasBall ? 1.5 : 1);
    const p = this.pending.consume(this.now, patience, (x) => reachable && this.now >= x.t);
    const kick = p && KICKS[p.actionId];
    if (!p || !kick) return;
    const k = this.tuning;
    const speed = lerp(kick.speed, p.power) * (kick.kind === 'shot' ? k.shotSpeed : k.passSpeed);
    const lift = Math.min(75, lerp(kick.loft, Math.pow(p.power, 1.5)) * (kick.kind === 'shot' ? k.shotLift : 1)) * (Math.PI / 180);
    const aim = Math.hypot(move.x, move.y) > 0.2 ? Math.atan2(move.y, move.x) : this.player.facing;
    const b = this.ball;
    const launch = (angle: number): BallState => ({
      pos: { ...b.pos }, z: b.z, vel: { x: Math.cos(angle) * speed * Math.cos(lift), y: Math.sin(angle) * speed * Math.cos(lift) }, vz: speed * Math.sin(lift),
      spin: { side: kick.curl * k.curve, top: kick.top },
    });
    this.ball = launch(this.assisted(aim, kick, launch));
    this.player.facing = aim;
    this.noTouchUntil = this.now + 350;
    this.lastKick = p.actionId;
    this.hasBall = false;
    this.events.push({ type: 'kick', actionId: p.actionId, power: p.power, speed, firstTime: !p.hadBall });
  }

  /** Blends the stick direction towards a sensible target: inside the posts for shots, the nearest board for passes. */
  private assisted(aim: number, kick: Kick, launch: (a: number) => BallState): number {
    const from = this.ball.pos;
    const share = this.tuning.assist / 100;
    if (kick.kind === 'pass') {
      let best = 0.45;
      let off = 0;
      for (const t of BOARDS) {
        const d = wrap(Math.atan2(t.y - from.y, t.x - from.x) - aim);
        if (Math.abs(d) < best) { best = Math.abs(d); off = d; }
      }
      return aim + off * share;
    }
    const side = Math.cos(aim) >= 0 ? 1 : -1;
    const dx = side * PITCH.x - from.x;
    const inside = GOAL.half - 0.45;
    const y = Math.max(-inside, Math.min(inside, from.y + Math.tan(aim) * dx));
    const ideal = Math.atan2(y - from.y, dx);
    // Someone aiming well away from goal means it.
    if (Math.abs(dx) < 0.5 || Math.abs(wrap(ideal - aim)) > 0.7) return aim;
    const angle = aim + wrap(ideal - aim) * share;
    if (!kick.curl) return angle;
    // Start a curling shot wide by however much it is going to bend.
    const targetY = from.y + Math.tan(angle) * dx;
    let a = angle;
    for (let i = 0; i < 4; i++) {
      const b = launch(a);
      for (let n = 0; n < 360 && Math.abs(b.pos.x) < PITCH.x; n++) moveBall(b, DT, this.tuning);
      if (Math.abs(b.pos.x) < PITCH.x) return angle;
      a += wrap(Math.atan2(targetY - from.y, dx) - Math.atan2(b.pos.y - from.y, b.pos.x - from.x));
    }
    return Math.abs(wrap(a - angle)) < 0.6 ? a : angle;
  }

  private stepBall(): void {
    const b = this.ball;
    const was = { x: b.pos.x, y: b.pos.y, z: b.z };
    const bounce = moveBall(b, DT, this.tuning);
    if (bounce?.type === 'bounce' && bounce.speed > 1.5) this.events.push(bounce);
    if (this.dead === 'goal') { holdInNet(b, DT); return; }
    if (this.dead) return;
    this.hitBoards(was);
    const hit = crossLine(b, was);
    if (!hit) return;
    if (hit.type === 'goal') { this.die('goal', 1500); this.events.push({ ...hit, actionId: this.lastKick }); }
    else if (hit.type === 'out') { this.die('out', 900); this.events.push(hit); } else this.events.push(hit);
  }

  private die(how: 'goal' | 'out', ms: number): void { this.dead = how; this.deadUntil = this.now + ms; this.hasBall = false; this.pending.clear(); }

  private hitBoards(was: Vec & { z: number }): void {
    const b = this.ball;
    if (b.z > 1) return;
    for (const t of BOARDS) {
      const n = { x: Math.cos(t.angle), y: Math.sin(t.angle) };
      const before = (was.x - t.x) * n.x + (was.y - t.y) * n.y;
      const after = (b.pos.x - t.x) * n.x + (b.pos.y - t.y) * n.y;
      if (before === after || before > 0 === after > 0) continue;
      const f = before / (before - after);
      const hx = was.x + (b.pos.x - was.x) * f;
      const hy = was.y + (b.pos.y - was.y) * f;
      if (Math.abs(-(hx - t.x) * n.y + (hy - t.y) * n.x) > t.half) continue;
      const into = b.vel.x * n.x + b.vel.y * n.y;
      b.vel.x -= 1.8 * into * n.x; b.vel.y -= 1.8 * into * n.y;
      const side = before > 0 ? 0.02 : -0.02;
      b.pos = { x: hx + n.x * side, y: hy + n.y * side };
      this.events.push({ type: 'board', speed: Math.abs(into) });
      return;
    }
  }
}

function clamp(v: number, limit: number): number { return Math.max(-limit, Math.min(limit, v)); }
function lerp([a, b]: [number, number], t: number): number { return a + (b - a) * t; }
export function wrap(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }
function turn(from: number, to: number, max: number): number { const d = wrap(to - from); return wrap(from + Math.max(-max, Math.min(max, d))); }
