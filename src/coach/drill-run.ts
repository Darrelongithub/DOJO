import type { Attempt } from '../contracts/attempt';
import type { Drill } from '../contracts/drill';
import type { Vec } from '../contracts/input';
import { dist } from '../sim/body';
import { Match } from '../sim/match';
import type { Habits, ManSetup, MatchEvent, Team } from '../sim/match';
import { STYLES } from '../sim/styles';
import type { Tuning } from '../sim/tuning';

/** Four misses ends the set early. */
export const MAX_MISSES = 4;
const READY_MS = 900;
const GATE = 1.8;
const AHEAD = 13;

export type RunState = { kind: 'ready'; until: number } | { kind: 'live' } | { kind: 'verdict'; good: boolean; note: string; until: number } | { kind: 'finished'; failed: boolean };
interface Hooks { record: (a: Attempt) => void; id: () => string; wallClock: () => number }
export interface RunOptions { level: number; tuning: Tuning; reps?: number; known?: Habits | null; drillId?: string; seed?: number; /** Moves the level every rep to find yours. Four misses do not end it. */ placement?: boolean }

/** One set of a pitch drill: sets up each rep, referees it, scores it. Knows nothing about screens. */
export class DrillRun {
  match: Match;
  state: RunState = { kind: 'ready', until: READY_MS };
  done: Attempt[] = [];
  readonly sessionId: string;
  readonly reps: number;
  /** Reps a team-mate settled without you. They do not count. */
  voids = 0;
  level: number;
  /** For `passes` and `reach`. */
  progress = 0;
  gates: Vec[] = [];
  /** Where you have to get to, for `beat`. */
  line = 0;
  /** ms since the first tick, advanced only by step(). */
  clock = 0;
  private liveAt = 0;
  private served = false;
  private fooled = false;
  private involved = true;
  private acting = false;
  private idle = 0;
  private lastPass = '';

  constructor(readonly drill: Drill, readonly opts: RunOptions, private readonly hooks: Hooks) {
    this.sessionId = hooks.id(); this.reps = opts.reps ?? drill.reps; this.level = opts.level;
    this.match = this.setUp();
  }

  get rep(): number { return this.done.length; }
  get misses(): number { return this.done.filter((a) => a.result !== 'hit').length; }
  get score(): number { return this.done.reduce((n, a) => n + (a.result === 'hit' ? (a.level ?? 1) * 10 : 0), 0); }
  /** Tighter as the level climbs. Holding on gets longer instead. */
  get limitS(): number {
    const t = this.drill.timeLimitS;
    const f = (this.level - 1) / 9;
    return this.drill.win === 'keep' || this.drill.win === 'stop' ? t * (0.8 + f * 0.6) : t * (1.15 - f * 0.35);
  }
  get leftS(): number { return this.state.kind === 'live' ? Math.max(0, this.limitS - (this.clock - this.liveAt) / 1000) : this.limitS; }
  get seed(): number { return (this.opts.seed ?? 1) * 1000 + this.rep * 37 + this.level + this.voids * 7919; }

  /** Same drill, level and rep number always gives the same picture, so your ghost is a fair race. */
  private setUp(): Match {
    const { drill, opts } = this;
    let r = this.seed;
    const rnd = (): number => { r = (r * 48271 + 11) % 2147483647; return r / 2147483647; };
    for (let i = 0; i < 4; i++) rnd();
    const flip = rnd() < 0.5 ? -1 : 1;
    const fixed = drill.start === 'corner' || drill.start === 'penalty';
    const move = (p: Vec, by: number): Vec => ({ x: Math.max(-52, Math.min(52, p.x + (rnd() - 0.5) * by)), y: Math.max(-33.5, Math.min(33.5, (p.y + (rnd() - 0.5) * by) * flip)) });
    const s = drill.scenario;
    const shift = fixed || drill.start !== 'open' ? { x: 0, y: 0 } : { x: (rnd() - 0.5) * 4, y: (rnd() - 0.5) * 4 };
    const ball = { x: s.ball.x + shift.x, y: (s.ball.y + shift.y) * flip };
    const men: ManSetup[] = s.players.filter((p) => p.from <= this.level).map((p) => {
      // Whoever starts on the ball must stay on it.
      const on = dist(p.pos, s.ball) < 1.5;
      const pos = on ? { x: p.pos.x + shift.x, y: (p.pos.y + shift.y) * flip } : p.behaviour === 'keeper' ? { ...p.pos } : move(p.pos, 3.2);
      const team: Team = p.team === 'home' ? 0 : 1;
      const mine = p.behaviour === 'user' && drill.win === 'save';
      return { team, pos, role: p.behaviour === 'user' && mine ? 'keeper' : p.behaviour, facing: team === 0 ? (drill.side === 'away' ? Math.atan2(ball.y - pos.y, ball.x - pos.x) : 0) : Math.PI };
    });
    const g = new Match({
      size: { x: 52.5, y: 34 }, men, ball, tuning: opts.tuning, styles: [STYLES.balanced, drill.side === 'away' ? STYLES.counter : STYLES.balanced], level: (this.level - 1) / 9,
      seed: this.seed, rules: false, clockS: null, known: opts.known ?? null, ...(drill.start === 'open' ? {} : { start: { kind: drill.start, team: drill.side === 'home' ? 0 : 1 } }),
    });
    const user = s.players.filter((p) => p.from <= this.level).findIndex((p) => p.behaviour === 'user');
    const me = g.men[user];
    if (me && drill.start === 'open') g.me = me;
    if (me && drill.win === 'save') { me.role = 'keeper'; me.keeper = true; g.me = me; }
    if (drill.side === 'away') g.side = 1;
    this.gates = s.gates.map((p) => move(p, 5));
    this.line = ball.x + AHEAD;
    this.progress = 0; this.served = drill.start !== 'open'; this.fooled = false; this.lastPass = ''; this.involved = drill.side === 'home' || drill.win === 'save';
    return g;
  }

  step(stick: Vec, sprint: boolean): MatchEvent[] {
    this.clock += 1000 / 120;
    const s = this.state;
    if (s.kind === 'finished') return [];
    if (s.kind === 'ready') { if (this.clock >= s.until) { this.state = { kind: 'live' }; this.liveAt = this.clock; } return []; }
    if (s.kind === 'verdict' && this.clock >= s.until) {
      const failed = this.misses >= MAX_MISSES && !this.opts.placement;
      if (failed || this.rep >= this.reps) { this.state = { kind: 'finished', failed }; return []; }
      this.match = this.setUp(); this.state = { kind: 'ready', until: this.clock + READY_MS };
      return [];
    }
    if (s.kind === 'live') this.serve();
    const events = this.match.step(stick, sprint);
    if (s.kind === 'live') { this.acting = Math.hypot(stick.x, stick.y) > 0.2; this.referee(events); }
    return events;
  }

  /** If a team-mate starts with the ball, he plays it to you. */
  private serve(): void {
    const g = this.match;
    if (this.served || this.drill.start !== 'open' || this.drill.side !== 'home') return;
    const o = g.owner;
    if (!o || o.team !== 0 || o === g.me) { this.served = true; return; }
    if (this.clock - this.liveAt < 700) return;
    const me = g.me;
    g.kick(o, 'ground-pass', 0.45, Math.atan2(me.pos.y - o.pos.y, me.pos.x - o.pos.x)); g.me = me; g.passTo = me;
    this.served = true;
  }

  private referee(events: MatchEvent[]): void {
    const { drill, match: g } = this;
    const defending = drill.side === 'away';
    const allowed = new Set(drill.actionIds);
    const need = drill.strict ? allowed : null;
    if (events.some((e) => e.type === 'tackle' && e.user) || (this.acting && dist(g.me.pos, g.ball.pos) < 3)) this.involved = true;
    for (const e of events) {
      if (this.state.kind !== 'live') return;
      if (e.type === 'skill' || e.type === 'fake') { if (e.worked) this.fooled = true; }
      if (e.type === 'kick' && e.team === 0) this.lastPass = e.actionId;
      if (e.type === 'foul' && e.team === 0) { this.end(false, e.penalty ? 'Penalty given away' : 'Foul'); return; }
      if (e.type === 'goal') {
        if (e.team === 1) { this.end(false, 'Goal against you'); return; }
        if (drill.win === 'header' && !e.header) this.end(false, 'Goal, but not a header');
        else if (drill.win === 'first-time' && !this.firstTime) this.end(false, 'Goal, but you took a touch');
        else if (need && !need.has(e.actionId)) this.end(false, 'Goal, but not with the shot asked for');
        else if (drill.win === 'goal' || drill.win === 'header' || drill.win === 'first-time') this.end(true, 'Goal');
        else this.end(false, 'That was not the job');
        return;
      }
      if (e.type === 'kick' && e.team === 0 && e.user) this.firstTime = e.firstTime;
      if (e.type === 'save') {
        // Defending means no shot at all. The keeper bailing you out is not a win.
        if (e.team === 0 && drill.win !== 'save') { this.end(false, 'He got his shot off'); return; }
        if (e.team === 0) { this.end(true, e.caught ? 'Caught it' : 'Saved'); return; }
        this.end(false, 'Keeper saved it'); return;
      }
      if (e.type === 'out') {
        if (drill.win === 'save') this.end(true, 'He missed');
        else if (defending) this.end(true, 'Out of play');
        else this.end(false, ['goal', 'first-time', 'header'].includes(drill.win) && this.shot ? 'Off target' : 'Out of play');
        return;
      }
      if (e.type === 'kick' && e.team === 0) this.shot = e.actionId.includes('shot');
      if (e.type === 'gain') {
        if (e.team === 1 && !defending) { this.end(false, e.how === 'intercept' ? 'Pass cut out' : e.how === 'tackle' ? 'Tackled' : 'Lost the ball'); return; }
        if (e.team === 0 && defending && (drill.win === 'win-ball' || drill.win === 'stop')) { this.end(true, e.how === 'tackle' ? 'Clean tackle' : e.how === 'intercept' ? 'Read the pass' : 'Won it'); return; }
        if (e.team === 0 && drill.win === 'passes' && e.how === 'pass' && this.served) {
          if (need && !need.has(this.lastPass)) continue;
          this.progress++;
          if (this.progress >= drill.count) { this.end(true, drill.count > 1 ? `${drill.count} passes` : 'Found him'); return; }
        }
      }
      if (e.type === 'kick' && e.team === 0 && defending && e.user) { this.end(true, 'Cleared'); return; }
    }
    if (this.state.kind !== 'live') return;
    if (drill.win === 'beat' && this.served && g.owner?.team === 0 && g.ball.pos.x > this.line) {
      if (drill.strict && !this.fooled) this.end(false, 'You got past, but without a skill'); else this.end(true, 'Past him');
      return;
    }
    if (drill.win === 'reach') {
      const next = this.gates[this.progress];
      if (next && g.owner === g.me && dist(g.ball.pos, next) < GATE && ++this.progress >= this.gates.length) { this.end(true, 'All gates'); return; }
    }
    if (this.leftS <= 0) {
      if (drill.win === 'keep' || drill.win === 'stop') this.end(true, drill.win === 'keep' ? 'Kept it' : 'Held him up');
      else this.end(false, 'Out of time');
    }
  }
  private firstTime = false;
  private shot = false;

  private end(good: boolean, note: string): void {
    if (good && !this.involved) {
      // Twice is not bad luck, it is standing around.
      if (++this.idle >= 2) { this.idle = 0; this.end(false, 'You never got involved'); return; }
      this.voids++;
      this.state = { kind: 'verdict', good: false, note: 'A team-mate did that, not you. Again', until: this.clock + 900 };
      return;
    }
    this.idle = 0;
    const a: Attempt = {
      v: 1, id: this.hooks.id(), sessionId: this.sessionId, at: Math.round(this.hooks.wallClock()), drillId: this.opts.drillId ?? this.drill.id, area: this.drill.area,
      requestedActionId: this.drill.actionIds[0] ?? null, performedActionId: this.lastPass || null, result: good ? 'hit' : 'missed', responseMs: Math.round(this.clock - this.liveAt),
      power: null, targetPower: null, targetMs: Math.round(this.limitS * 1000), level: this.level, note, hinted: false, nearMiss: null, inputs: [],
    };
    this.done.push(a); this.hooks.record(a);
    if (this.opts.placement) this.level = good ? Math.min(9, this.level + 2) : Math.max(1, this.level - 1);
    this.state = { kind: 'verdict', good, note, until: this.clock + (good ? 1100 : 1600) };
    this.shot = false; this.firstTime = false;
  }
}
