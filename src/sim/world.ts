import type { BallState, PlayerState } from '../contracts/game-state';
import type { Vec } from '../contracts/input';
import { InputBuffer } from '../input/buffer';
import { crossLine, GOAL, holdInNet, moveBall, PITCH } from './ball';
import { aimShot, checkUp, clamp, DT, launch, MAX_CONTROL_HEIGHT, moveBody, strike, TICK_MS, touchBall, wrap } from './body';
import type { Strike } from './body';
import { FAKES, KICKS, UPGRADABLE } from './kicks';
import type { Kick } from './kicks';
import type { Tuning } from './tuning';

export { DT, TICK_MS, wrap };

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
    const slow = active.has('strafe-dribble') || active.has('shield');
    const burst = this.now < this.burstUntil;
    const top = active.has('stop-ball') ? 0 : slow ? k.slowSpeed : burst || active.has('sprint') ? k.sprintSpeed : active.has('controlled-sprint') ? k.controlledSpeed : k.jogSpeed;
    moveBody(p, move, { top, burst, strafe: active.has('strafe-dribble') }, k);
    p.pos.x = clamp(p.pos.x, PITCH.x + (Math.abs(p.pos.y) < GOAL.half + 0.5 ? -0.3 : 2.5));
    p.pos.y = clamp(p.pos.y, PITCH.y + 2.5);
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
      if (this.hasBall) checkUp(p, b);
      return;
    }
    if (this.now < this.nextTouch) return;
    const still = this.active.has('stop-ball') || (Math.hypot(move.x, move.y) < 0.05 && Math.hypot(p.vel.x, p.vel.y) < 0.5);
    const first = !this.hasBall;
    const { gapMs, hard } = touchBall(p, b, move, {
      sprint: this.active.has('sprint'), controlled: this.active.has('controlled-sprint'), settingUp: this.charge !== null || this.pending.find(() => true) !== undefined,
      first, still, cushion: this.active.has('stop-ball') || this.active.has('shield'),
    }, k);
    this.nextTouch = this.now + gapMs;
    this.hasBall = true;
    if (first || !still) this.events.push({ type: 'touch', hard });
  }

  private kick(move: Vec): void {
    // On the ball you can stretch for it, and a kick you asked for always comes. Off it, the request goes stale.
    const patience = this.hasBall ? Infinity : this.tuning.earlyMs;
    const reachable = this.inReach(this.hasBall ? 1.5 : 1);
    const p = this.pending.consume(this.now, patience, (x) => reachable && this.now >= x.t);
    const kick = p && KICKS[p.actionId];
    if (!p || !kick) return;
    const k = this.tuning;
    const s = strike(kick, p.power, k);
    const aim = Math.hypot(move.x, move.y) > 0.2 ? Math.atan2(move.y, move.x) : this.player.facing;
    this.ball = launch(this.ball, kick, s, this.assisted(aim, kick, s), k);
    this.player.facing = aim;
    this.noTouchUntil = this.now + 350;
    this.lastKick = p.actionId;
    this.hasBall = false;
    this.events.push({ type: 'kick', actionId: p.actionId, power: p.power, speed: s.speed, firstTime: !p.hadBall });
  }

  /** Blends the stick direction towards a sensible target: inside the posts for shots, the nearest board for passes. */
  private assisted(aim: number, kick: Kick, s: Strike): number {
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
    return aimShot(this.ball, aim, kick, s, (Math.cos(aim) >= 0 ? 1 : -1) * PITCH.x, share, this.tuning);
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
