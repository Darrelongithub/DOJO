import type { BallState, PlayerState } from '../contracts/game-state';
import type { Vec } from '../contracts/input';
import { moveById } from '../config/moves';
import { crossLine, GOAL, holdInNet, moveBall } from './ball';
import type { BallHit } from './ball';
import { aimShot, checkUp, clamp, dist, DT, launch, MAX_CONTROL_HEIGHT, moveBody, strike, TICK_MS, touchBall, wrap } from './body';
import { FAKES, KICKS, UPGRADABLE } from './kicks';
import { think } from './brain';
import type { Style } from './styles';
import type { Tuning } from './tuning';
import type { Command } from './world';

export type Team = 0 | 1;
export type Role = 'static' | 'run' | 'press' | 'mark' | 'keeper' | 'attack' | 'team';
export type RestartKind = 'kick-off' | 'throw-in' | 'corner' | 'goal-kick' | 'free-kick' | 'penalty';

export interface Run { until: number; from: Vec; aim: Vec; curve: number }
export interface Man extends PlayerState {
  id: number; team: Team; role: Role; keeper: boolean;
  /** Formation spot in metres, as if attacking to the right. */
  home: Vec;
  /** What the AI wants this tick. */
  move: Vec; sprint: boolean; jockey: boolean;
  /** Beaten, sliding or diving until then. */
  busyUntil: number; busy: 'beaten' | 'slide' | 'dive' | null;
  /** An AI tackle lands at this time. You can see it coming. */
  lungeAt: number | null; lungeAgain: number;
  run: Run | null;
  thinkAt: number;
}
export interface ManSetup { team: Team; pos: Vec; role: Role | 'user'; home?: Vec; facing?: number }
/** What the opposition already knows about you. */
export interface Habits { skills: Record<string, number>; shots: { left: number; right: number }; turns: { left: number; right: number }; tackles: { won: number; lost: number } }
export const noHabits = (): Habits => ({ skills: {}, shots: { left: 0, right: 0 }, turns: { left: 0, right: 0 }, tackles: { won: 0, lost: 0 } });

export interface MatchSetup {
  size: Vec; men: ManSetup[]; ball: Vec; tuning: Tuning; styles: [Style, Style];
  /** 0 easy to 1 very hard: reactions, tackle speed, passing, keeper. */
  level: number;
  seed: number;
  /** Full laws of the game. Off for drills, where the referee is the drill. */
  rules: boolean;
  /** Seconds of play, or null for no clock. */
  clockS: number | null;
  score?: [number, number];
  start?: { kind: RestartKind; team: Team };
  known?: Habits | null;
}

export type MatchEvent =
  | { type: 'kick'; by: number; team: Team; user: boolean; actionId: string; power: number; speed: number; firstTime: boolean; header: boolean; to: number | null }
  | { type: 'touch'; hard: boolean; user: boolean }
  | { type: 'gain'; by: number; team: Team; user: boolean; from: Team | null; how: 'pass' | 'loose' | 'intercept' | 'tackle' | 'save' }
  | { type: 'tackle'; by: number; user: boolean; won: boolean; actionId: string; why: string }
  | { type: 'foul'; by: number; team: Team; penalty: boolean }
  | { type: 'skill'; id: string; worked: boolean; why: string }
  | { type: 'fake'; worked: boolean }
  | { type: 'save'; by: number; team: Team; user: boolean; caught: boolean }
  | { type: 'goal'; team: Team; by: number; user: boolean; actionId: string; header: boolean; speed: number; y: number; z: number }
  | { type: 'post'; speed: number }
  | { type: 'bounce'; speed: number }
  | { type: 'out' }
  | { type: 'offside'; team: Team }
  | { type: 'restart'; kind: RestartKind; team: Team }
  | { type: 'switch' }
  | { type: 'tooLate'; actionId: string }
  | { type: 'whistle' };

interface Pending { t: number; seq: number; actionId: string; power: number; hadBall: boolean }
export interface Restart { kind: RestartKind; team: Team; spot: Vec; taker: number; at: number }

const PASS_REACH = 0.62;
const TACKLES: Record<string, { reach: number; missMs: number; slide: boolean; hard: boolean }> = {
  'standing-tackle': { reach: 1.45, missMs: 520, slide: false, hard: false },
  'hard-tackle': { reach: 1.85, missMs: 850, slide: false, hard: true },
  'slide-tackle': { reach: 1.2, missMs: 1050, slide: true, hard: false },
  'hard-slide': { reach: 1.4, missMs: 1300, slide: true, hard: true },
};
export const OTHER: Record<Team, Team> = { 0: 1, 1: 0 };
export const dirOf = (t: Team): 1 | -1 => (t === 0 ? 1 : -1);

/**
 * Up to 11 v 11 with real rules. You are team 0 and attack to the right.
 * Fixed tick and seeded randomness: the same inputs always replay the same way.
 */
export class Match {
  tick = 0;
  readonly men: Man[];
  me: Man;
  ball: BallState;
  owner: Man | null = null;
  /** Who had it last. */
  side: Team = 0;
  score: [number, number];
  playedS = 0;
  over = false;
  restart: Restart | null = null;
  readonly active = new Set<string>();
  readonly habits = noHabits();
  /** What you have told your team with the D-pad. */
  plan = { mentality: 0, pressUntil: 0, trap: false, extra: false, box: false };
  passTo: Man | null = null;
  lastKick: { by: Man; actionId: string; header: boolean; at: number } | null = null;
  readonly size: Vec;
  readonly level: number;

  tuning: Tuning;
  private states = new Map<number, string>();
  private charge: { seq: number; actionId: string; since: number } | null = null;
  private pending: Pending | null = null;
  private nextTouch = 0;
  private lockedOut: { man: Man; until: number } | null = null;
  private skillUntil = 0;
  private burst: { man: Man; until: number } | null = null;
  private flagged = new Set<number>();
  private dead: { how: 'goal' | 'out'; until: number; then: (() => void) | null } | null = null;
  private keeperRead: { keeper: Man; at: number; y: number } | null = null;
  private seed: number;
  private events: MatchEvent[] = [];
  private lastFacing = 0;
  private holdUntil = 0;

  constructor(readonly setup: MatchSetup) {
    this.size = setup.size; this.level = Math.max(0, Math.min(1, setup.level)); this.tuning = setup.tuning; this.seed = setup.seed >>> 0 || 1;
    this.score = setup.score ? [...setup.score] : [0, 0];
    this.men = setup.men.map((m, id) => ({
      id, team: m.team, role: m.role === 'user' ? 'team' : m.role, keeper: m.role === 'keeper', home: m.home ?? { x: m.pos.x * dirOf(m.team), y: m.pos.y * dirOf(m.team) },
      pos: { ...m.pos }, vel: { x: 0, y: 0 }, facing: m.facing ?? (m.team === 0 ? 0 : Math.PI),
      move: { x: 0, y: 0 }, sprint: false, jockey: false, busyUntil: 0, busy: null, lungeAt: null, lungeAgain: 0, run: null, thinkAt: id * 2,
    }));
    const user = this.men[setup.men.findIndex((m) => m.role === 'user')] ?? this.men.find((m) => m.team === 0);
    if (!user) throw new Error('A match needs someone on your side');
    this.me = user;
    this.ball = still(setup.ball);
    if (setup.start) this.setRestart(setup.start.kind, setup.start.team, setup.ball);
    else {
      const near = this.nearest(this.ball.pos, () => true);
      if (near && dist(near.pos, this.ball.pos) < 1.5) { this.owner = near; this.side = near.team; if (near.team === 0) this.me = near; }
    }
    this.lastFacing = this.me.facing;
  }

  get now(): number { return this.tick * TICK_MS; }
  get charging(): number | null { return this.charge ? Math.min(1, (this.now - this.charge.since) / this.tuning.fullPowerMs) : null; }
  /** Attack buttons while your side has it, is about to receive it, or is taking a restart. */
  get attacking(): boolean { return this.restart ? this.restart.team === 0 : this.side === 0; }
  get mySide(): Man[] { return this.men.filter((m) => m.team === 0); }
  random(): number {
    this.seed = (this.seed + 0x6d2b79f5) >>> 0;
    let t = this.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  goalX(attackers: Team): number { return dirOf(attackers) * this.size.x; }
  nearest(p: Vec, ok: (m: Man) => boolean): Man | undefined {
    let best: Man | undefined; let d = Infinity;
    for (const m of this.men) if (ok(m)) { const g = dist(m.pos, p); if (g < d) { d = g; best = m; } }
    return best;
  }
  free(m: Man): boolean { return this.now >= m.busyUntil; }

  // ---------- your inputs ----------
  command(c: Command): void {
    if (c.type === 'end') { this.finish(c.seq, c.holdMs, c.cancelled); return; }
    if (c.supersedes !== undefined) { this.upgrade(c.supersedes, c.actionId); return; }
    const id = c.actionId;
    if (KICKS[id]) { this.charge = { seq: c.seq, actionId: id, since: this.now }; return; }
    if (TACKLES[id]) { this.tackle(this.me, id); return; }
    if (id === 'switch-player' || id === 'icon-switch') { this.switchTo(this.bestDefender(id === 'icon-switch')); return; }
    if (id === 'trigger-run' || id === 'curved-run') { this.sendRunner(id === 'curved-run' ? 1 : 0); return; }
    if (id === 'call-support') { this.callSupport(); return; }
    this.states.set(c.seq, id); this.active.add(id);
  }
  letGo(): void { this.states.clear(); this.active.clear(); this.charge = null; this.pending = null; }

  /** Right stick while defending: the man in that direction. */
  switchDirection(dir: Vec): void {
    let best: Man | undefined; let score = Infinity;
    for (const m of this.men) {
      if (m.team !== 0 || m === this.me || m.keeper) continue;
      const d = dist(m.pos, this.me.pos);
      const off = Math.abs(wrap(Math.atan2(m.pos.y - this.me.pos.y, m.pos.x - this.me.pos.x) - Math.atan2(dir.y, dir.x)));
      if (off < 1 && d + off * 14 < score) { score = d + off * 14; best = m; }
    }
    this.switchTo(best);
  }

  /** You are the keeper: throw yourself. */
  dive(m: Man, dir: Vec): void {
    if (!this.free(m)) return;
    const mag = Math.hypot(dir.x, dir.y) || 1;
    const v = m === this.me ? 6 : 3.6 + this.level * 1.5;
    m.vel = { x: (dir.x / mag) * v, y: (dir.y / mag) * v };
    m.busy = 'dive'; m.busyUntil = this.now + 620;
  }

  /** A skill move you have just finished. `exit` is where the ball goes, in pitch directions. */
  skill(id: string): void {
    const m = this.me;
    if (this.owner !== m || this.restart) return;
    const move = moveById.get(id);
    if (!move) return;
    const used = (this.habits.skills[id] ?? 0) + 1;
    this.habits.skills[id] = used;
    const known = this.setup.known?.skills[id] ?? 0;
    const total = Object.values(this.setup.known?.skills ?? {}).reduce((a, b) => a + b, 0);
    const read = used > 3 || (total >= 10 && known / total > 0.4);
    const exit = m.facing + ({ left: -1, right: 1, back: Math.PI, on: 0 })[exitOf(id)];
    const foe = this.nearest(m.pos, (x) => x.team !== m.team && !x.keeper && this.free(x));
    const gap = foe ? dist(foe.pos, m.pos) : Infinity;
    if (foe && gap < 1) { this.loose(foe, 5); this.events.push({ type: 'skill', id, worked: false, why: 'Too close. Start it a step earlier.' }); return; }
    const speed = Math.max(4.5, Math.hypot(m.vel.x, m.vel.y));
    m.vel = { x: Math.cos(exit) * speed, y: Math.sin(exit) * speed }; m.facing = wrap(exit);
    this.ball.pos = { x: m.pos.x + Math.cos(exit) * 0.7, y: m.pos.y + Math.sin(exit) * 0.7 };
    this.ball.vel = { ...m.vel }; this.nextTouch = this.now + 120;
    this.skillUntil = this.now + 420; this.burst = { man: m, until: this.now + 500 };
    const inRange = foe !== undefined && gap < 3.4;
    if (inRange && !read) { foe.busyUntil = this.now + 700; foe.busy = 'beaten'; foe.lungeAt = null; }
    this.events.push({ type: 'skill', id, worked: inRange && !read, why: read ? 'They have seen that one before. Change it.' : inRange ? '' : 'Nobody near enough to fool.' });
  }

  // ---------- one tick ----------
  step(stick: Vec, sprint = false): MatchEvent[] {
    this.tick++;
    if (this.over) return [];
    for (const m of this.men) if (m !== this.me || this.steersItself(stick)) think(this, m);
    this.moveAll(stick, sprint);
    if (this.dead) this.wait();
    else if (this.restart) this.takeRestart(stick);
    else {
      this.clock();
      this.control(stick, sprint);
      this.lunges();
      this.keepers();
      this.userKick(stick);
    }
    this.stepBall();
    const out = this.events; this.events = [];
    return out;
  }

  /** Off the ball with the stick let go, your man meets a pass by himself, as in the real game. */
  private steersItself(stick: Vec): boolean {
    if (this.owner === this.me) return false;
    // Winding up a first-time shot or a header: the stick aims, your man finds the ball.
    if (this.passTo === this.me && (this.charge || this.pending)) return true;
    return Math.hypot(stick.x, stick.y) < 0.15 && (this.passTo === this.me || this.active.has('contain'));
  }

  private clock(): void {
    if (this.setup.clockS === null) return;
    this.playedS += DT;
    // The whistle waits for an attack to finish, but not for long.
    if (this.playedS >= this.setup.clockS && (Math.abs(this.ball.pos.x) < this.size.x * 0.55 || this.playedS > this.setup.clockS + 8)) { this.over = true; this.events.push({ type: 'whistle' }); }
  }

  private moveAll(stick: Vec, sprint: boolean): void {
    const k = this.tuning;
    const { active } = this;
    for (const m of this.men) {
      const taking = this.restart?.taker === m.id;
      if (m.busy && this.free(m)) m.busy = null;
      if (m.busy === 'slide' || m.busy === 'dive') {
        const f = Math.exp(-(m.busy === 'slide' ? 2.6 : 1.6) * DT);
        m.vel.x *= f; m.vel.y *= f; m.pos.x += m.vel.x * DT; m.pos.y += m.vel.y * DT;
      } else if (taking) { m.vel = { x: 0, y: 0 }; if (m === this.me && Math.hypot(stick.x, stick.y) > 0.2) m.facing = Math.atan2(stick.y, stick.x); }
      else if (m === this.me && !this.steersItself(stick)) {
        const has = this.owner === m;
        const jockey = !has && active.has('jockey');
        const slow = has && (active.has('strafe-dribble') || active.has('shield'));
        const burst = this.burst?.man === m && this.now < this.burst.until;
        const top = m.busy ? 1.4 : has && active.has('stop-ball') ? 0 : slow ? k.slowSpeed : jockey ? (active.has('sprint-jockey') ? k.jogSpeed * 1.1 : k.jogSpeed * 0.82)
          : burst || sprint ? k.sprintSpeed : has && active.has('controlled-sprint') ? k.controlledSpeed : k.jogSpeed;
        moveBody(m, stick, { top, burst: burst && !m.busy, strafe: jockey || active.has('strafe-dribble') }, k);
        if (jockey) m.facing = Math.atan2(this.ball.pos.y - m.pos.y, this.ball.pos.x - m.pos.x);
      } else {
        const pace = m.team === 1 ? 0.88 + this.level * 0.14 : 0.97;
        moveBody(m, m.move, { top: (m.busy ? 1.4 : m.jockey ? k.jogSpeed * 0.85 : m.sprint ? k.sprintSpeed : k.jogSpeed) * pace, burst: false, strafe: m.jockey }, k);
        if (m.jockey) m.facing = Math.atan2(this.ball.pos.y - m.pos.y, this.ball.pos.x - m.pos.x);
      }
      m.pos.x = clamp(m.pos.x, this.size.x + 1.5); m.pos.y = clamp(m.pos.y, this.size.y + 1.5);
    }
    const avoiding = this.lastKick !== null && this.active.has('controlled-sprint') && this.owner !== this.me;
    for (let i = 0; i < this.men.length; i++) for (let j = i + 1; j < this.men.length; j++) {
      const a = this.men[i]; const b = this.men[j];
      // Avoidance: hold R1 as a cross comes in and you slip through the crowd.
      if (!a || !b || (avoiding && (a === this.me || b === this.me))) continue;
      const dx = b.pos.x - a.pos.x; const dy = b.pos.y - a.pos.y; const d = Math.hypot(dx, dy);
      if (d >= 0.75 || d < 1e-6) continue;
      const push = (0.75 - d) / d / 2;
      const strong = (m: Man): number => (m === this.owner && m === this.me && active.has('shield') ? 0.15 : 1);
      a.pos.x -= dx * push * strong(a); a.pos.y -= dy * push * strong(a); b.pos.x += dx * push * strong(b); b.pos.y += dy * push * strong(b);
    }
    this.watchTurns(stick);
  }

  /** Which way do you turn when someone is on you? */
  private watchTurns(stick: Vec): void {
    if (this.tick % 30) return;
    const m = this.me;
    const d = wrap(m.facing - this.lastFacing);
    this.lastFacing = m.facing;
    if (this.owner !== m || Math.abs(d) < 0.6 || Math.hypot(stick.x, stick.y) < 0.3) return;
    const foe = this.nearest(m.pos, (x) => x.team === 1);
    if (foe && dist(foe.pos, m.pos) < 3.5) this.habits.turns[d < 0 ? 'left' : 'right']++;
  }

  // ---------- the ball at your feet ----------
  private reach(m: Man, stretch = 1, height = MAX_CONTROL_HEIGHT): boolean {
    if (this.lockedOut?.man === m && this.now < this.lockedOut.until) return false;
    return this.ball.z < height && dist(m.pos, this.ball.pos) <= this.tuning.reach * stretch;
  }

  private control(stick: Vec, sprint: boolean): void {
    const o = this.owner;
    if (o) {
      const thief = this.nearest(this.ball.pos, (m) => m.team !== o.team && !m.busy && !(this.lockedOut?.man === m && this.now < this.lockedOut.until));
      const shielded = o === this.me && this.active.has('shield');
      // Dribble straight into someone and he simply has it.
      if (thief && !shielded && this.now > this.skillUntil && dist(thief.pos, this.ball.pos) < 0.5 && dist(o.pos, this.ball.pos) > 0.45) { this.gain(thief, 'loose'); return; }
      if (!this.reach(o)) {
        if (dist(o.pos, this.ball.pos) > this.tuning.sprintTouch + this.tuning.reach) this.owner = null; else checkUp(o, this.ball);
        return;
      }
      if (this.now < this.nextTouch) return;
      const mine = o === this.me;
      const move = mine ? stick : o.move;
      const stop = mine && this.active.has('stop-ball');
      const { gapMs } = touchBall(o, this.ball, move, {
        sprint: mine ? sprint : o.sprint, controlled: mine && this.active.has('controlled-sprint'), settingUp: mine && (this.charge !== null || this.pending !== null), first: false,
        still: stop || (Math.hypot(move.x, move.y) < 0.05 && Math.hypot(o.vel.x, o.vel.y) < 0.5), cushion: false,
      }, this.tuning);
      this.nextTouch = this.now + gapMs;
      if (mine) this.events.push({ type: 'touch', hard: false, user: true });
      return;
    }
    if (this.ball.z > 1.15 && this.headers()) return;
    // Loose: whoever gets there. You reach further than the AI, as FC 27 has it.
    let best: Man | null = null; let bestD = Infinity;
    for (const m of this.men) {
      if (m.busy || !this.reach(m, m === this.me || m === this.passTo ? 1 : m.team === this.side ? 0.9 : m.team === 0 ? 0.4 : PASS_REACH + this.level * 0.2)) continue;
      if (m.keeper && this.keeperRead && m.team !== this.lastKick?.by.team) continue;
      const d = dist(m.pos, this.ball.pos);
      if (d < bestD) { best = m; bestD = d; }
    }
    if (!best) return;
    const fast = Math.hypot(this.ball.vel.x - best.vel.x, this.ball.vel.y - best.vel.y);
    if (best.team !== this.side && fast > 17 && best !== this.me) {
      // Hit at him from close range: it cannons off somewhere.
      const a = Math.atan2(this.ball.vel.y, this.ball.vel.x) + Math.PI + (this.random() - 0.5) * 2.4;
      this.ball.vel = { x: Math.cos(a) * fast * 0.3, y: Math.sin(a) * fast * 0.3 }; this.ball.vz = 1 + this.random() * 2;
      this.lockedOut = { man: best, until: this.now + 250 };
      return;
    }
    this.gain(best, best.team !== this.side ? 'intercept' : best === this.passTo || (this.lastKick?.by.team === best.team && this.lastKick.by !== best && this.lockedOut?.man === this.lastKick.by) ? 'pass' : 'loose', fast > 6);
  }

  /** AI players attack crosses: at goal if it is theirs, anywhere safe if it is not. */
  private headers(): boolean {
    if (this.ball.z > 2.5 || this.ball.vz > 2) return false;
    const m = this.nearest(this.ball.pos, (x) => x !== this.me && !x.keeper && !x.busy && this.reach(x, 0.85, 2.5));
    // Yours is only a clearance if you are not there yourself.
    if (!m || (this.pending && this.reach(this.me, 1.15, 2.5))) return false;
    const goal = this.goalX(m.team); const own = this.goalX(OTHER[m.team]);
    const skill = m.team === 1 ? 0.4 + this.level * 0.5 : 0.35;
    if (this.random() > skill) { this.lockedOut = { man: m, until: this.now + 300 }; return false; }
    if (m.team === 1 && Math.abs(goal - m.pos.x) < this.boxDepth) {
      this.kick(m, 'shot', 0.5, Math.atan2((this.random() - 0.5) * (7 - this.level * 1.5) - m.pos.y, goal - m.pos.x), true, true); return true;
    }
    if (Math.abs(own - m.pos.x) < this.boxDepth * 1.4) { this.kick(m, 'lob-pass', 0.7, Math.atan2(m.pos.y > 0 ? 0.7 : -0.7, dirOf(m.team)), true, true); return true; }
    return false;
  }

  private gain(m: Man, how: 'pass' | 'loose' | 'intercept' | 'tackle' | 'save', hard = false): void {
    if (this.flagged.has(m.id) && m.team === this.lastKick?.by.team && this.setup.rules) {
      this.flagged.clear(); this.events.push({ type: 'offside', team: m.team }); this.setRestart('free-kick', OTHER[m.team], m.pos); return;
    }
    this.flagged.clear();
    const from = this.owner?.team ?? this.side;
    this.owner = m; this.side = m.team; this.passTo = null; this.keeperRead = null; m.run = null; m.lungeAt = null;
    const user = m === this.me;
    const mine = m.team === 0;
    if (mine) { if (this.me !== m && !m.keeper) this.me = m; } else if (from === 0 || this.me.keeper) this.me = this.bestDefender(false) ?? this.me;
    const { gapMs } = touchBall(m, this.ball, m === this.me ? { x: Math.cos(m.facing) * 0.2, y: Math.sin(m.facing) * 0.2 } : m.move, {
      sprint: false, controlled: false, settingUp: false, first: hard, still: false, cushion: m !== this.me || this.active.has('stop-ball') || this.active.has('shield'),
    }, this.tuning);
    this.nextTouch = this.now + gapMs;
    m.thinkAt = this.tick + (m.team === 1 ? Math.round(46 - this.level * 34) : 12);
    if (m.keeper) this.holdUntil = this.now + 700;
    if (m === this.me) this.events.push({ type: 'touch', hard, user: true });
    this.events.push({ type: 'gain', by: m.id, team: m.team, user, from: from === m.team ? null : from, how });
  }
  /** Knocks the ball loose towards someone. */
  private loose(to: Man, speed: number): void {
    const a = Math.atan2(to.pos.y - this.ball.pos.y, to.pos.x - this.ball.pos.x);
    this.owner = null; this.ball.vel = { x: Math.cos(a) * speed, y: Math.sin(a) * speed }; this.ball.vz = 0;
    this.lockedOut = { man: this.me, until: this.now + 400 };
  }

  // ---------- kicking ----------
  private finish(seq: number, holdMs: number, cancelled: boolean): void {
    const state = this.states.get(seq);
    if (state !== undefined) { this.states.delete(seq); if (![...this.states.values()].includes(state)) this.active.delete(state); return; }
    const c = this.charge;
    if (c?.seq !== seq) return;
    this.charge = null;
    if (cancelled) return;
    const kick = KICKS[c.actionId];
    const delay = kick?.delayMs ?? (UPGRADABLE.has(c.actionId) || kick?.kind === 'shot' ? this.tuning.shotDelay : this.tuning.passDelay);
    this.pending = { t: this.now + delay, seq, actionId: c.actionId, power: Math.min(1, holdMs / this.tuning.fullPowerMs), hadBall: this.owner === this.me || this.restart?.taker === this.me.id };
  }
  private upgrade(seq: number, actionId: string): void {
    const target = this.charge?.seq === seq ? this.charge : this.pending?.seq === seq ? this.pending : null;
    if (!target) { this.events.push({ type: 'tooLate', actionId }); return; }
    if (!FAKES.has(actionId)) { target.actionId = actionId; return; }
    this.charge = null; this.pending = null;
    if (this.owner !== this.me) return;
    this.burst = { man: this.me, until: this.now + 400 }; this.nextTouch = 0; this.skillUntil = this.now + 350;
    // A fake shot sends the nearest man, and the keeper, the wrong way.
    const foe = this.nearest(this.me.pos, (m) => m.team === 1 && !m.busy);
    const close = foe !== undefined && dist(foe.pos, this.me.pos) < 4.5;
    if (close) { foe.busy = 'beaten'; foe.busyUntil = this.now + 600; foe.lungeAt = null; }
    this.events.push({ type: 'fake', worked: close });
  }

  private userKick(stick: Vec): void {
    const p = this.pending;
    if (!p || this.now < p.t) return;
    const has = this.owner === this.me;
    if (this.reach(this.me, has ? 1.5 : 1.15, has ? MAX_CONTROL_HEIGHT : 2.5)) {
      this.pending = null;
      // No direction on a shot means at goal, whichever way he happens to face.
      const calm = KICKS[p.actionId]?.kind === 'shot' ? Math.atan2(-this.ball.pos.y, this.goalX(0) - this.ball.pos.x) : this.me.facing;
      this.kick(this.me, p.actionId, p.power, Math.hypot(stick.x, stick.y) > 0.2 ? Math.atan2(stick.y, stick.x) : calm, !p.hadBall);
    } else if (!has && this.now - p.t > this.tuning.earlyMs * (this.ball.z > 1 || this.passTo === this.me ? 2.5 : 1)) this.pending = null;
  }

  /** Everyone kicks through here, so your team-mates and opponents obey the same physics. */
  kick(m: Man, actionId: string, power: number, aim: number, firstTime = false, exact = false): void {
    const kick = KICKS[actionId];
    if (!kick) return;
    const k = this.tuning;
    const mine = m === this.me;
    const header = this.ball.z > 1.15;
    const share = exact ? 0 : mine ? k.assist / 100 : 0.9;
    let s = strike(kick, power, k);
    let to: Man | null = null;
    if (header) s = { speed: 9 + power * 9, lift: kick.kind === 'shot' ? -0.12 : 0.15 };
    if (this.restart?.kind === 'throw-in') s = { speed: 8 + power * 10, lift: kick.loft[0] > 10 ? 0.5 : 0.12 };
    if (kick.kind === 'shot') {
      aim = aimShot(this.ball, aim, header ? { ...kick, curl: 0 } : kick, s, this.goalX(Math.cos(aim) >= 0 ? 0 : 1), share, k);
      if (header) s.lift = Math.min(0.1, Math.atan2(0.9 - this.ball.z, Math.max(3, Math.abs(this.goalX(m.team) - this.ball.pos.x))));
    } else {
      const t = this.passTarget(m, aim, actionId, kick.loft[0]);
      if (t) {
        to = t.man; aim += wrap(Math.atan2(t.at.y - this.ball.pos.y, t.at.x - this.ball.pos.x) - aim) * share;
        const d = dist(t.at, this.ball.pos);
        const lift = s.lift;
        const ideal = lift > 0.2 ? Math.sqrt((d * k.gravity) / Math.max(0.3, Math.sin(2 * lift))) * 1.1 : Math.min(26, Math.sqrt(64 + 2 * k.grass * d + 0.35 * d * d * k.airDrag * 40));
        s = { lift, speed: s.speed + (ideal - s.speed) * share * 0.75 };
      }
    }
    this.markOffside(m);
    this.ball = launch(this.ball, header ? { ...kick, curl: 0 } : kick, s, aim, k);
    m.facing = aim;
    this.owner = null; this.lockedOut = { man: m, until: this.now + 380 }; this.side = m.team; this.passTo = to;
    this.lastKick = { by: m, actionId, header, at: this.now };

    const pen = this.restart?.kind === 'penalty';
    this.restart = null;
    this.events.push({ type: 'kick', by: m.id, team: m.team, user: mine, actionId, power, speed: s.speed, firstTime, header, to: to?.id ?? null });
    if (kick.kind === 'shot' && !header && mine) this.habits.shots[Math.sin(aim) * dirOf(m.team) < 0 ? 'left' : 'right']++;
    if (kick.kind === 'shot' || (header && Math.abs(this.ball.vel.x) > 5)) this.readShot(OTHER[m.team], pen);
    if (mine) {
      const lands = { x: this.ball.pos.x + this.ball.vel.x, y: this.ball.pos.y + this.ball.vel.y };
      const next = to ?? (kick.kind === 'pass' ? this.nearest(lands, (x) => x.team === 0 && x !== m && !x.keeper) : undefined);
      if (next) this.me = next;
    }
    if (actionId === 'pass-and-go' || actionId === 'pass-and-follow') this.startRun(m, actionId === 'pass-and-follow' ? 1 : 0);

  }

  private passTarget(from: Man, aim: number, actionId: string, loft: number): { man: Man; at: Vec } | null {
    const through = actionId.includes('through') || actionId.includes('cross') || actionId === 'precision-pass';
    let best: { man: Man; at: Vec } | null = null; let score = 0.75;
    for (const m of this.men) {
      if (m.team !== from.team || m === from) continue;
      const d = dist(m.pos, from.pos);
      if (d < 2) continue;
      const time = d / (loft > 20 ? 13 : 15);
      const lead = through ? 5 : 0;
      const at = { x: m.pos.x + m.vel.x * time + (through ? dirOf(m.team) * lead : 0), y: m.pos.y + m.vel.y * time };
      const off = Math.abs(wrap(Math.atan2(at.y - from.pos.y, at.x - from.pos.x) - aim));
      const v = off + d * 0.006 + (m.keeper ? 0.3 : 0);
      if (off < 0.6 && v < score) { score = v; best = { man: m, at }; }
    }
    return best;
  }

  private markOffside(m: Man): void {
    this.flagged.clear();
    if (!this.setup.rules || (this.restart && this.restart.kind !== 'free-kick')) return;
    const d = dirOf(m.team);
    const line = this.offsideLine(m.team);
    for (const x of this.men) if (x.team === m.team && x !== m && x.pos.x * d > Math.max(line, this.ball.pos.x * d, 0) + 0.3) this.flagged.add(x.id);
  }
  /** How far up the pitch the second last opponent is, in this team's direction of attack. */
  offsideLine(team: Team): number {
    const d = dirOf(team);
    const xs = this.men.filter((x) => x.team !== team).map((x) => x.pos.x * d).sort((a, b) => b - a);
    return xs[1] ?? this.size.x;
  }

  // ---------- off the ball ----------
  startRun(m: Man, curve: number): void {
    const d = dirOf(m.team);
    m.run = { until: this.now + (curve ? 2800 : 2200), from: { ...m.pos }, aim: { x: d, y: 0 }, curve: curve * (m.pos.y > 0 ? -1 : 1) };
  }
  private sendRunner(curve: number): void {
    const a = this.me.facing;
    let best: Man | undefined; let score = Infinity;
    for (const m of this.men) {
      if (m.team !== 0 || m === this.me || m.keeper || m.run) continue;
      const d = dist(m.pos, this.me.pos);
      const v = d + Math.abs(wrap(Math.atan2(m.pos.y - this.me.pos.y, m.pos.x - this.me.pos.x) - a)) * 9;
      if (d < 32 && v < score) { score = v; best = m; }
    }
    if (best) this.startRun(best, curve);
  }
  private callSupport(): void {
    const m = this.nearest(this.me.pos, (x) => x.team === 0 && x !== this.me && !x.keeper);
    if (!m) return;
    const a = Math.atan2(m.pos.y - this.me.pos.y, m.pos.x - this.me.pos.x);
    m.run = { until: this.now + 1400, from: { x: this.me.pos.x + Math.cos(a) * 7, y: this.me.pos.y + Math.sin(a) * 7 }, aim: { x: 0, y: 0 }, curve: 0 };
  }

  // ---------- defending ----------
  /** Goal side first: the man who can still get between the ball and the goal. */
  bestDefender(next: boolean): Man | undefined {
    const goal = { x: this.goalX(1), y: 0 };
    const b = { x: this.ball.pos.x + this.ball.vel.x * 0.3, y: this.ball.pos.y + this.ball.vel.y * 0.3 };
    const list = this.men.filter((m) => m.team === 0 && !m.keeper && m !== this.me && !m.busy)
      .map((m) => ({ m, v: dist(m.pos, b) + (dist(m.pos, goal) > dist(b, goal) ? 6 : 0) })).sort((x, y) => x.v - y.v);
    return list[next ? 1 : 0]?.m ?? list[0]?.m;
  }
  private switchTo(m: Man | undefined): void {
    if (!m || m === this.me || this.owner === this.me) return;
    this.me = m; this.pending = null; this.charge = null; this.events.push({ type: 'switch' });
  }

  private tackle(m: Man, actionId: string): void {
    const t = TACKLES[actionId];
    if (!t || !this.free(m) || this.restart || this.dead) return;
    const user = m === this.me;
    const o = this.owner;
    const report = (won: boolean, why = ''): void => {
      if (user) this.habits.tackles[won ? 'won' : 'lost']++;
      this.events.push({ type: 'tackle', by: m.id, user, won, actionId, why });
    };
    if (!o) {
      if (this.ball.z < 2.4 && dist(m.pos, this.ball.pos) < t.reach) {
        // Nobody on it. Near your own goal Circle means get rid of it.
        if (user && (this.ball.pos.x < -this.size.x * 0.55 || this.ball.z > 1.2)) { this.kick(m, 'lob-pass', 0.8, Math.atan2(m.pos.y > 0 ? 0.5 : -0.5, 1), true, true); return; }
        this.gain(m, 'loose');
      }
      return;
    }
    if (o.team === m.team) return;
    const toBall = dist(m.pos, this.ball.pos);
    const toMan = dist(m.pos, o.pos);
    const behind = Math.cos(wrap(Math.atan2(m.pos.y - o.pos.y, m.pos.x - o.pos.x) - o.facing)) < -0.2;
    const shielded = o === this.me && this.active.has('shield');
    const dodged = o === this.me && this.now < this.skillUntil;
    const reach = t.reach + (user && this.active.has('jockey') ? 0.35 : 0);
    const a = Math.atan2(this.ball.pos.y - m.pos.y, this.ball.pos.x - m.pos.x);
    if (t.slide) { m.vel = { x: Math.cos(a) * 9, y: Math.sin(a) * 9 }; m.facing = a; }
    const slideReach = t.slide ? reach + 1.8 : reach;
    if (behind && toMan < toBall && toMan < slideReach && (t.hard || t.slide)) {
      this.punish(m, t.slide ? 'slide' : 'beaten', t.missMs); report(false, 'You went through the back of him.'); this.foul(m, o); return;
    }
    if (toBall <= slideReach && !shielded && !dodged && !(behind && toMan < toBall - 0.2)) {
      if (t.slide) this.punish(m, 'slide', 450);
      report(true);
      if (t.slide) { this.owner = null; this.ball.vel = { x: Math.cos(a + 0.5) * 7, y: Math.sin(a + 0.5) * 7 }; this.side = m.team; this.lockedOut = { man: o, until: this.now + 500 }; this.events.push({ type: 'gain', by: m.id, team: m.team, user, from: o.team, how: 'tackle' }); if (m.team === 0) this.passTo = null; } else {
        this.punish(o, 'beaten', 380); this.ball.pos = { x: m.pos.x + Math.cos(a) * 0.6, y: m.pos.y + Math.sin(a) * 0.6 }; this.ball.vel = { ...m.vel }; this.gain(m, 'tackle');
      }
      return;
    }
    this.punish(m, t.slide ? 'slide' : 'beaten', t.missMs);
    report(false, toBall > slideReach ? 'Too far away. Jockey closer first.' : 'He was between you and the ball.');
  }
  private punish(m: Man, how: 'beaten' | 'slide', ms: number): void { m.busy = how; m.busyUntil = this.now + ms; m.lungeAt = null; }

  private foul(by: Man, on: Man): void {
    const penalty = Math.abs(on.pos.x - this.goalX(on.team)) < this.boxDepth && Math.abs(on.pos.y) < this.boxHalf;
    this.events.push({ type: 'foul', by: by.id, team: by.team, penalty });
    if (this.setup.rules) this.setRestart(penalty ? 'penalty' : 'free-kick', on.team, on.pos);
  }
  get boxDepth(): number { return 16.5 * Math.min(1, this.size.y / 28); }
  get boxHalf(): number { return 20.16 * Math.min(1, this.size.y / 28); }

  /** AI tackles are wound up in the open, so a pass, a turn or a skill at the right moment beats them. */
  private lunges(): void {
    const o = this.owner;
    for (const m of this.men) {
      if (m.lungeAt === null || m === this.me) continue;
      if (!o || o.team === m.team || m.busy) { m.lungeAt = null; continue; }
      if (this.now < m.lungeAt) continue;
      m.lungeAt = null; m.lungeAgain = this.now + 1400 - this.level * 700;
      this.tackle(m, 'standing-tackle');
    }
  }

  // ---------- keepers ----------
  private readShot(keeperTeam: Team, pen: boolean): void {
    const g = this.men.find((m) => m.keeper && m.team === keeperTeam);
    if (!g) return;
    const goal = this.goalX(OTHER[keeperTeam]);
    // He reads the line it starts on, so bend and dip beat him.
    const v = this.ball.vel.x;
    const time = (goal - this.ball.pos.x) / (Math.abs(v) < 1 ? 1 : v);
    if (time < 0 || time > 3) return;
    const y = this.ball.pos.y + this.ball.vel.y * time * 0.96;
    if (pen) {
      // Nobody saves penalties on reactions. He picks a side, and better keepers pick right more often.
      const right = this.random() < 0.35 + this.level * 0.35;
      this.keeperRead = { keeper: g, at: this.now + 90, y: right ? y : -Math.sign(y || 1) * 2.4 }; return;
    }
    if (Math.abs(y) > GOAL.half + 1.2) return;
    this.keeperRead = { keeper: g, at: this.now + 440 - this.level * 210 + (this.random() - 0.5) * 60, y };
  }

  private keepers(): void {
    const r = this.keeperRead;
    if (r && r.keeper !== this.me && this.now >= r.at && this.free(r.keeper)) {
      const gap = r.y - r.keeper.pos.y;
      if (Math.abs(gap) > 0.7) this.dive(r.keeper, { x: 0, y: gap });
      r.at = Infinity;
    }
    if (this.owner) return;
    for (const g of this.men) {
      if (!g.keeper || this.lastKick?.by.team === g.team || this.ball.z > 2.35 || (this.lockedOut?.man === g && this.now < this.lockedOut.until)) continue;
      const speed = Math.hypot(this.ball.vel.x, this.ball.vel.y);
      if (speed < 4 || dist(g.pos, this.ball.pos) > (g.busy === 'dive' ? 1.15 : 0.85) - Math.max(0, speed - 24) * 0.02) continue;
      const own = Math.abs(g.pos.x - this.goalX(OTHER[g.team])) < this.boxDepth;
      if (!own) continue;
      const caught = speed < 15 || (speed < 22 && this.random() < 0.55);
      this.events.push({ type: 'save', by: g.id, team: g.team, user: g === this.me, caught });
      if (caught) { this.ball.vel = { x: 0, y: 0 }; this.ball.z = 0; this.ball.vz = 0; this.gain(g, 'save'); this.holdUntil = this.now + 900; if (g.team === 0) this.me = g; return; }
      const a = Math.atan2(this.ball.pos.y - g.pos.y || 0.1, dirOf(g.team) * 0.9);
      this.ball.vel = { x: Math.cos(a) * speed * 0.35, y: Math.sin(a) * speed * 0.35 }; this.ball.vz = 2; this.keeperRead = null;
      this.lockedOut = { man: g, until: this.now + 300 };
      return;
    }
  }
  /** Keepers have the ball in their hands for a moment. Nobody can touch it, and they cannot be hurried. */
  get held(): boolean { return this.owner?.keeper === true && this.now < this.holdUntil; }

  // ---------- out, goals, restarts ----------
  private stepBall(): void {
    const b = this.ball;
    if (this.restart) return;
    if (this.held && this.owner) { b.pos = { x: this.owner.pos.x + Math.cos(this.owner.facing) * 0.4, y: this.owner.pos.y + Math.sin(this.owner.facing) * 0.4 }; b.vel = { x: 0, y: 0 }; b.z = 0; return; }
    const was = { x: b.pos.x, y: b.pos.y, z: b.z };
    const hit: BallHit | null = moveBall(b, DT, this.tuning);
    if (hit?.type === 'bounce' && hit.speed > 1.5) this.events.push(hit);
    if (this.dead?.how === 'goal') { holdInNet(b, DT, this.size.x); return; }
    if (this.dead) return;
    const line = crossLine(b, was, this.size);
    if (!line) return;
    if (line.type === 'goal') {
      const team: Team = b.pos.x > 0 ? 0 : 1;
      this.score[team]++;
      const by = this.lastKick?.by ?? this.me;
      this.events.push({ type: 'goal', team, by: by.id, user: by.team === 0, actionId: this.lastKick?.actionId ?? 'shot', header: this.lastKick?.header ?? false, speed: line.speed, y: line.y, z: line.z });
      this.die('goal', 1800, () => { this.setRestart('kick-off', OTHER[team], { x: 0, y: 0 }); });
    } else if (line.type === 'out') {
      this.events.push(line);
      const last = this.owner?.team ?? this.side;
      const wide = Math.abs(b.pos.y) > this.size.y;
      const end: Team = b.pos.x > 0 ? 0 : 1;
      const spot = wide ? { x: clamp(b.pos.x, this.size.x - 1), y: Math.sign(b.pos.y) * this.size.y } : { x: 0, y: 0 };
      const kind: RestartKind = wide ? 'throw-in' : last === end ? 'goal-kick' : 'corner';
      const team = wide || kind === 'goal-kick' ? OTHER[last] : end;
      const y = Math.sign(b.pos.y) || 1;
      if (kind === 'corner') { spot.x = this.goalX(team); spot.y = y * this.size.y; }
      if (kind === 'goal-kick') { spot.x = this.goalX(OTHER[team]) * 0.92; spot.y = y * 4; }
      this.die('out', 700, () => { this.setRestart(kind, team, spot); });
    } else if (line.type === 'post') this.events.push(line);
  }
  private die(how: 'goal' | 'out', ms: number, then: () => void): void {
    this.dead = { how, until: this.now + ms, then: this.setup.rules ? then : null };
    this.owner = null; this.pending = null; this.charge = null; this.passTo = null; this.keeperRead = null; this.flagged.clear();
  }
  private wait(): void {
    const d = this.dead;
    if (!d || this.now < d.until || !d.then) return;
    this.dead = null; d.then();
  }

  setRestart(kind: RestartKind, team: Team, at: Vec): void {
    const { size } = this;
    const d = dirOf(team);
    const spot = kind === 'penalty' ? { x: this.goalX(team) - d * Math.min(11, size.x * 0.32), y: 0 } : { x: clamp(at.x, size.x), y: clamp(at.y, size.y) };
    this.ball = still(spot); this.owner = null; this.dead = null; this.passTo = null; this.keeperRead = null; this.flagged.clear(); this.pending = null; this.charge = null; this.side = team;
    for (const m of this.men) { m.busy = null; m.busyUntil = 0; m.run = null; m.lungeAt = null; m.vel = { x: 0, y: 0 }; }
    const outfield = this.men.filter((m) => m.team === team && !m.keeper);
    const taker = kind === 'goal-kick' ? this.men.find((m) => m.team === team && m.keeper) ?? outfield[0] : [...outfield].sort((a, b) => dist(a.pos, spot) - dist(b.pos, spot))[0];
    if (!taker) return;
    if (this.setup.rules || this.setup.start) this.place(kind, team, spot, taker);
    taker.pos = { x: spot.x - (kind === 'corner' ? 0 : d * 0.7), y: spot.y + (kind === 'corner' || kind === 'throw-in' ? Math.sign(spot.y) * 0.5 : 0) };
    taker.facing = kind === 'corner' || kind === 'throw-in' ? Math.atan2(-spot.y, kind === 'corner' ? -d * 6 : d * 4) : Math.atan2(kind === 'kick-off' ? 0 : -spot.y, this.goalX(team) - spot.x);
    this.restart = { kind, team, spot, taker: taker.id, at: this.now };
    if (team === 0) this.me = taker;
    else this.me = (kind === 'penalty' ? this.men.find((m) => m.team === 0 && m.keeper) : this.bestDefender(false)) ?? this.me;
    this.events.push({ type: 'restart', kind, team });
  }

  private place(kind: RestartKind, team: Team, spot: Vec, taker: Man): void {
    const { size } = this;
    const near = kind === 'throw-in' ? 2 : 9.15 * Math.min(1, size.x / 40);
    const goal = this.goalX(team); const d = dirOf(team);
    let a = 0; let w = 0; let f = 0;
    for (const m of this.men) {
      if (m === taker) continue;
      const own = dirOf(m.team);
      if (kind === 'kick-off') { m.pos = { x: own * Math.min(-1, m.home.x > -2 ? m.home.x * 0.2 - 3 : m.home.x), y: own * m.home.y }; m.facing = m.team === 0 ? 0 : Math.PI; }
      else if (m.keeper) m.pos = { x: -own * (size.x - (kind === 'penalty' && m.team !== team ? 0.2 : 1.2)), y: 0 };
      else if (kind === 'corner') {
        const mine = m.team === team;
        const i = mine ? a++ : w++;
        const slots: [number, number][] = [[5, -2.5], [6, 2.5], [9, 0], [8, 5], [11, -5], [17, 0], [16, 8], [30, -6], [34, 6]];
        const [x, y] = slots[i] ?? [36, i * 2 - 14];
        m.pos = { x: goal - d * (x - (mine ? 0 : 1.1)), y: y + (mine ? 0 : 0.7) };
      } else if (kind === 'penalty') m.pos = { x: goal - d * (this.boxDepth + 2 + (f % 3) * 2), y: ((f++ % 8) - 3.5) * 3.4 };
      else if (kind === 'free-kick' && m.team !== team && Math.abs(goal - spot.x) < 32 && w < Math.min(3, this.men.length / 5)) {
        const to = Math.atan2(-spot.y * 0.4 - spot.y, goal - spot.x);
        m.pos = { x: spot.x + Math.cos(to) * near - Math.sin(to) * (w - 1) * 0.8, y: spot.y + Math.sin(to) * near + Math.cos(to) * (w - 1) * 0.8 }; w++;
      }
      // Everyone else is where they ran to, but opponents keep their distance.
      const g = dist(m.pos, spot);
      if (m.team !== team && g < near) { const an = Math.atan2(m.pos.y - spot.y, m.pos.x - spot.x) || Math.atan2(0.1, -d); m.pos = { x: spot.x + Math.cos(an) * near, y: spot.y + Math.sin(an) * near }; }
      m.pos.x = clamp(m.pos.x, size.x - 0.2); m.pos.y = clamp(m.pos.y, size.y);
    }
  }

  private takeRestart(stick: Vec): void {
    const r = this.restart;
    if (!r) return;
    const taker = this.men[r.taker];
    if (!taker) return;
    const waited = this.now - r.at;
    if (r.team === 0 && taker === this.me && (waited < 12_000 || !this.setup.rules)) {
      const p = this.pending;
      if (p && this.now >= p.t) { this.pending = null; this.kick(taker, p.actionId, p.power, Math.hypot(stick.x, stick.y) > 0.2 ? Math.atan2(stick.y, stick.x) : taker.facing); }
      return;
    }
    if (waited < (r.kind === 'penalty' ? 1700 : 1100)) return;
    const goal = this.goalX(r.team);
    if (r.kind === 'penalty' || (r.kind === 'free-kick' && Math.abs(goal - r.spot.x) < 27 && Math.abs(r.spot.y) < 14)) {
      const y = (this.random() < 0.5 ? -1 : 1) * (GOAL.half - 0.5 - this.random() * (1.9 - this.level));
      this.kick(taker, r.kind === 'penalty' ? 'shot' : 'finesse-shot', r.kind === 'penalty' ? 0.3 + this.random() * 0.25 : 0.5, Math.atan2(y - r.spot.y, goal - r.spot.x), false, r.kind === 'penalty');
      return;
    }
    const mates = this.men.filter((m) => m.team === r.team && m !== taker && !m.keeper);
    const inBox = mates.filter((m) => Math.abs(goal - m.pos.x) < this.boxDepth);
    const pool = r.kind === 'corner' && inBox.length ? inBox : [...mates].sort((a, b) => dist(a.pos, r.spot) - dist(b.pos, r.spot)).slice(0, 3);
    const to = pool[Math.floor(this.random() * pool.length)];
    const aim = to ? Math.atan2(to.pos.y - r.spot.y, to.pos.x - r.spot.x) : taker.facing;
    this.kick(taker, r.kind === 'corner' || (r.kind === 'goal-kick' && this.setup.styles[r.team].direct > 0.7) ? 'lob-pass' : 'ground-pass', 0.55, aim);
  }
}

function still(p: Vec): BallState { return { pos: { ...p }, z: 0, vel: { x: 0, y: 0 }, vz: 0, spin: { side: 0, top: 0 } }; }
function exitOf(id: string): 'left' | 'right' | 'back' | 'on' {
  if (id === 'sk-drag-back') return 'back';
  if (id === 'sk-cut-left') return 'right';
  if (id === 'sk-cut-right' || id.endsWith('-left') || id === 'sk-elastico') return 'left';
  if (id.endsWith('-right') || id === 'sk-reverse-elastico') return 'right';
  return 'on';
}
