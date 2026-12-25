import type { DrillRun } from '../src/coach/drill-run';
import type { Vec } from '../src/contracts/input';
import { dist } from '../src/sim/body';
import { between } from '../src/sim/brain';
import type { Match } from '../src/sim/match';

const NONE: Vec = { x: 0, y: 0 };
const to = (a: Vec, b: Vec): Vec => { const d = dist(a, b) || 1; const f = Math.min(1, d); return { x: ((b.x - a.x) / d) * f, y: ((b.y - a.y) / d) * f }; };

/** A decent player with human inputs only: sticks, presses and holds. Proves a drill can be won. */
export class Bot {
  private seq = 0;
  private hold: { seq: number; until: number; aim: Vec } | null = null;
  private restUntil = 0;
  private skillAt = 0;
  private held = new Map<string, number>();
  constructor(private readonly run: DrillRun) {}

  step(): { stick: Vec; sprint: boolean } {
    const { match: g, drill, state } = this.run;
    const t = g.now;
    if (state.kind !== 'live') { this.hold = null; this.held.clear(); this.restUntil = 0; this.skillAt = 0; return { stick: NONE, sprint: false }; }
    if (this.hold) {
      if (t >= this.hold.until) { g.command({ type: 'end', seq: this.hold.seq, holdMs: 0 + this.ms, cancelled: false }); this.last = this.hold.aim; this.hold = null; this.restUntil = t + 420; }
      const at = this.hold?.aim ?? this.last; if (this.hold) this.last = at; return { stick: to(g.owner === g.me || g.restart ? g.ball.pos : g.me.pos, at), sprint: false };
    }
    if (t < this.restUntil && g.passTo === g.me && g.owner === null && !this.shooting) return { stick: NONE, sprint: false };
    if (t < this.restUntil) return { stick: to(g.owner === g.me ? g.ball.pos : g.me.pos, this.last), sprint: false };
    return drill.side === 'home' ? this.attack(g) : this.defend(g);
  }
  private last: Vec = NONE;
  private shooting = false;
  private ms = 0;
  private press(g: Match, actionId: string, ms: number, at: Vec): { stick: Vec; sprint: boolean } {
    const aim = to(g.ball.pos, at);
    this.shooting = actionId.includes('shot');
    this.ms = ms; this.hold = { seq: ++this.seq, until: g.now + ms, aim: at };
    g.command({ type: 'start', seq: this.seq, actionId });
    return { stick: aim, sprint: false };
  }
  private keep(g: Match, id: string, on: boolean): void {
    const seq = this.held.get(id);
    if (on && seq === undefined) { this.held.set(id, ++this.seq); g.command({ type: 'start', seq: this.seq, actionId: id }); }
    if (!on && seq !== undefined) { this.held.delete(id); g.command({ type: 'end', seq, holdMs: 0, cancelled: false }); }
  }

  private attack(g: Match): { stick: Vec; sprint: boolean } {
    const { drill } = this.run;
    const me = g.me;
    const goal = { x: 52.5, y: 0 };
    const foe = g.nearest(me.pos, (m) => m.team === 1 && !m.busy);
    const gap = foe ? dist(foe.pos, me.pos) : 99;
    const shotAt = { x: 52.5, y: (g.men.find((m) => m.keeper && m.team === 1)?.pos.y ?? 0) > 0 ? -2.9 : 2.9 };
    const mates = g.men.filter((m) => m.team === 0 && m !== me && !m.keeper);
    const clear = mates.filter((m) => !g.men.some((f) => f.team === 1 && between(me.pos, m.pos, f.pos, 1.3))).sort((a, b) => space(g, b.pos) - space(g, a.pos));
    const shot = drill.actionIds.find((a) => a.includes('shot') && a !== 'power-shot') ?? 'shot';
    if (g.restart) {
      if (g.now - g.restart.at < 500) return { stick: NONE, sprint: false };
      if (drill.start === 'corner') return this.press(g, 'lob-pass', 560, { x: 45, y: 0 });
      if (drill.start === 'throw-in') return this.press(g, 'ground-pass', 250, clear[0]?.pos ?? goal);
      return this.press(g, shot, drill.start === 'penalty' ? 330 : 520, { x: 52.5, y: this.run.rep % 2 ? 2.9 : -2.9 });
    }
    if (g.owner !== me) {
      const soon = g.passTo === me && dist(g.ball.pos, me.pos) < 9;
      if ((drill.win === 'first-time' || drill.win === 'header' || drill.start === 'corner') && soon && me.pos.x > 33) return this.press(g, 'shot', 380, shotAt);
      return { stick: g.passTo === me ? NONE : to(me.pos, g.ball.pos), sprint: true };
    }
    switch (drill.win) {
      case 'goal': {
        const far = dist(me.pos, goal);
        if (gap < 3.2 && gap > 1.3 && g.now > this.skillAt && foe && foe.pos.x > me.pos.x - 1) { g.skill(foe.pos.y > me.pos.y ? 'sk-ball-roll-left' : 'sk-ball-roll-right'); this.skillAt = g.now + 900; return { stick: { x: Math.cos(me.facing), y: Math.sin(me.facing) }, sprint: true }; }
        if (far < (drill.id === 'fin-long' ? 26 : 17) || (gap < 6 && far < 21)) return this.press(g, shot, 330, shotAt);
        return { stick: to(me.pos, { x: 42, y: me.pos.y * 0.5 }), sprint: far > 24 };
      }
      case 'first-time': case 'header': {
        if (g.now < 250) return { stick: { x: 1, y: 0 }, sprint: false };
        const m = [...mates].sort((a, b) => dist(a.pos, goal) - dist(b.pos, goal))[0];
        return this.press(g, drill.win === 'header' ? 'lob-pass' : 'ground-pass', drill.win === 'header' ? 520 : 350, m?.pos ?? goal);
      }
      case 'passes': {
        const wantsLob = drill.actionIds.includes('lob-pass') && drill.strict;
        const pick = wantsLob ? [...mates].sort((a, b) => space(g, b.pos) - space(g, a.pos))[0] : clear[0];
        if (!pick) return { stick: foe ? to(foe.pos, me.pos) : NONE, sprint: false };
        return this.press(g, drill.strict ? (drill.actionIds[0] ?? 'ground-pass') : 'ground-pass', wantsLob ? 620 : 320, pick.pos);
      }
      case 'keep': {
        this.keep(g, 'shield', gap < 3);
        return { stick: gap < 5 && foe ? to(foe.pos, me.pos) : NONE, sprint: false };
      }
      case 'reach': {
        const next = this.run.gates[this.run.progress] ?? goal;
        return { stick: to(me.pos, next), sprint: dist(me.pos, next) > 9 };
      }
      default: {
        if (gap < 3.2 && gap > 1.4 && g.now > this.skillAt && foe && foe.pos.x > me.pos.x - 1) { g.skill(foe.pos.y > me.pos.y ? 'sk-ball-roll-left' : 'sk-ball-roll-right'); this.skillAt = g.now + 900; }
        const side = foe && gap < 8 && foe.pos.x > me.pos.x ? (foe.pos.y > me.pos.y ? -1 : 1) * 0.35 : 0;
        const beaten = g.now < this.skillAt - 200;
        return { stick: beaten ? { x: Math.cos(me.facing) * 0.6 + 0.6, y: Math.sin(me.facing) * 0.5 } : to(me.pos, { x: me.pos.x + 10, y: me.pos.y + side * 10 }), sprint: beaten || gap > 6 };
      }
    }
  }

  private defend(g: Match): { stick: Vec; sprint: boolean } {
    const me = g.me; const b = g.ball.pos;
    if (this.run.drill.win === 'save') {
      const fast = Math.hypot(g.ball.vel.x, g.ball.vel.y);
      if (g.lastKick && fast > 9 && !me.busy) {
        const y = b.y + (g.ball.vel.y / (Math.abs(g.ball.vel.x) || 1)) * Math.abs(me.pos.x - b.x);
        if (Math.abs(y - me.pos.y) > 0.6 && g.now - g.lastKick.at > 200) g.dive(me, { x: 0, y: y - me.pos.y });
      }
      return { stick: g.restart || g.lastKick ? NONE : to(me.pos, { x: -51, y: b.y * 0.12 }), sprint: false };
    }
    if (g.restart) return { stick: to(me.pos, { x: b.x * 0.9, y: b.y * 0.2 }), sprint: false };
    const best = g.bestDefender(false);
    if (best && dist(best.pos, b) + 3 < dist(me.pos, b) && g.now > this.skillAt) { g.command({ type: 'start', seq: ++this.seq, actionId: 'switch-player' }); this.skillAt = g.now + 500; return { stick: NONE, sprint: false }; }
    const goal = { x: -52.5, y: 0 };
    const d = dist(b, goal) || 1;
    const o = g.owner;
    const loose = !o || dist(o.pos, b) > 0.75;
    const gap = loose ? 0 : 1.4;
    const at = { x: b.x + ((goal.x - b.x) / d) * gap, y: b.y + ((goal.y - b.y) / d) * gap };
    this.keep(g, 'jockey', dist(me.pos, b) < 4);
    if (dist(me.pos, b) < 1.3 && loose && g.now > this.skillAt) { g.command({ type: 'start', seq: ++this.seq, actionId: 'standing-tackle' }); this.skillAt = g.now + 700; }
    return { stick: to(me.pos, at), sprint: dist(me.pos, at) > 4 };
  }
}
function space(g: Match, p: Vec): number { return dist(g.nearest(p, (m) => m.team === 1)?.pos ?? { x: 99, y: 99 }, p); }
