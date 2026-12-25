import type { Vec } from '../contracts/input';
import { GOAL } from './ball';
import { clamp, dist, wrap } from './body';
import { dirOf, OTHER } from './match';
import type { Man, Match } from './match';

const STILL: Vec = { x: 0, y: 0 };

/** Decides what one AI player wants to do right now. Movement is cheap and frequent, choices on the ball come at human speed. */
export function think(g: Match, m: Man): void {
  if (g.restart) { atRestart(g, m); return; }
  if (g.owner === m && m !== g.me) { onBall(g, m); return; }
  if ((g.tick + m.id * 3) % 9) return;
  m.sprint = false; m.jockey = false;
  // Committed to a tackle: he steps in, and that is your moment to move the ball.
  if (m.lungeAt !== null) { go(m, g.ball.pos, true, 0.1); return; }
  if (m.role === 'static') { m.move = STILL; if (g.passTo === m || (!g.owner && dist(m.pos, g.ball.pos) < 3)) meet(g, m); return; }
  if (g.passTo === m || m === g.me) { if (m === g.me && g.owner && g.owner.team !== m.team) contain(g, m, 1.9); else meet(g, m); return; }
  if (m.keeper) { keep(g, m); return; }
  if (m.run) { if (g.now > m.run.until || (g.side !== m.team)) m.run = null; else { run(g, m); return; } }
  if (m.role === 'run') { runAcross(g, m); return; }
  if (g.owner?.team === m.team || (!g.owner && g.side === m.team)) support(g, m); else defend(g, m);
}

function go(m: Man, to: Vec, sprint = false, stop = 0.4): void {
  const d = dist(m.pos, to);
  const f = d < stop ? 0 : Math.min(1, d / 1.6);
  m.move = f ? { x: ((to.x - m.pos.x) / d) * f, y: ((to.y - m.pos.y) / d) * f } : STILL;
  m.sprint = sprint && d > 4;
}

/** Runs to where the ball will be when he gets there. */
function meet(g: Match, m: Man): void {
  let at = g.ball.pos;
  const v = Math.hypot(g.ball.vel.x, g.ball.vel.y);
  for (let t = 0.1; t < 2.6; t += 0.1) {
    // Grass and air slow it; good enough to aim a run.
    const s = Math.max(0, (v * t - 0.5 * (g.ball.z > 0.3 ? 0.8 : 2.6) * t * t) / (v || 1));
    at = { x: g.ball.pos.x + g.ball.vel.x * s, y: g.ball.pos.y + g.ball.vel.y * s };
    const h = g.ball.z + g.ball.vz * t - 4.9 * t * t;
    if (h < 2 && dist(m.pos, at) < t * 7) break;
  }
  go(m, at, true, 0.15);
}

/** Stand goal side, close enough to threaten, far enough not to be skipped past. */
function contain(g: Match, m: Man, gap: number): void {
  const goal = { x: g.goalX(OTHER[m.team]), y: 0 };
  const d = dist(g.ball.pos, goal) || 1;
  const at = { x: g.ball.pos.x + ((goal.x - g.ball.pos.x) / d) * gap, y: g.ball.pos.y + ((goal.y - g.ball.pos.y) / d) * gap };
  const far = dist(m.pos, at) > 4;
  go(m, at, far, 0.2); m.jockey = !far;
}

function run(g: Match, m: Man): void {
  const r = m.run;
  if (!r) return;
  if (!r.aim.x) { go(m, r.from, false); return; }
  const d = dirOf(m.team);
  const gone = (m.pos.x - r.from.x) * d;
  // FC 27 cuts triggered runs short: go again if you want him to keep going.
  if (gone > 18) { m.run = null; return; }
  const line = g.offsideLine(m.team);
  const held = g.setup.rules && g.owner?.team === m.team && m.pos.x * d > line - 0.6;
  // A curved run bends along the line first, then goes in behind.
  const bend = r.curve * Math.cos(Math.min(1, gone / 9) * Math.PI) * 6;
  go(m, { x: held ? line * d : m.pos.x + d * 6, y: clamp(m.pos.y + (held ? -Math.sign(m.pos.y || 1) * 4 : bend), g.size.y - 1) }, true, 0.1);
}

/** Drill runner: back and forth in front of goal, offering a moving target. */
function runAcross(g: Match, m: Man): void {
  const d = dirOf(m.team);
  const phase = Math.sin(g.now / 1100 + m.id * 1.7);
  if (g.side === m.team) go(m, { x: m.home.x * d + phase * 2, y: clamp(m.home.y * d + phase * 6, g.size.y - 1) }, false, 0.1); else contain(g, m, 3);
}

function slot(g: Match, m: Man): Vec {
  const d = dirOf(m.team);
  const s = g.setup.styles[m.team];
  const having = g.side === m.team;
  const bx = g.ball.pos.x * d;
  const extra = m.team === 0 ? g.plan.mentality * 4 + (g.plan.extra && m.home.x > 0 ? 6 : 0) + (g.plan.trap ? 4 : 0) : 0;
  const line = (s.line - 0.5) * g.size.x * 0.35;
  // The block slides with the ball and squeezes when defending.
  const x = m.home.x * (having ? 1 : 0.72) + bx * (having ? 0.55 : 0.5) + line + extra + (having ? 6 * s.numbers : -4 * (1 - s.numbers));
  const y = m.home.y * d * (having ? 1 : 0.7) + g.ball.pos.y * (having ? 0.18 : 0.35);
  return { x: clamp(x, g.size.x - 3) * d, y: clamp(y, g.size.y - 1.5) };
}

function support(g: Match, m: Man): void {
  const d = dirOf(m.team);
  const s = g.setup.styles[m.team];
  const at = slot(g, m);
  const o = g.owner;
  const boxed = m.team === 0 && g.plan.box;
  // The most advanced players look in behind now and then; quick sides more often.
  if (o && m.home.x > 0 && g.random() < 0.006 + s.direct * 0.012 && m.team === 1 && !m.run) g.startRun(m, g.random() < 0.5 ? 1 : 0);
  if ((boxed || g.ball.pos.x * d > g.size.x * 0.5) && m.home.x > -g.size.x * 0.1) {
    // Ball wide and high: fill the box.
    if (Math.abs(g.ball.pos.y) > g.boxHalf * 0.55) { go(m, { x: d * (g.size.x - 5 - (m.id % 3) * 3.5), y: ((m.id % 5) - 2) * 3 - Math.sign(g.ball.pos.y) }, true); return; }
  }
  if (g.setup.rules) at.x = Math.min(at.x * d, Math.max(g.offsideLine(m.team), g.ball.pos.x * d) - 0.8) * d;
  // Step out of a defender's shadow so the pass is on.
  const foe = g.nearest(at, (x) => x.team !== m.team);
  if (foe && o && dist(foe.pos, at) < 3) at.y += (at.y > foe.pos.y ? 1 : -1) * 3;
  go(m, at, dist(m.pos, at) > 9, 0.8);
}

function defend(g: Match, m: Man): void {
  const s = g.setup.styles[m.team];
  const o = g.owner;
  const d = dirOf(m.team);
  const target = g.ball.pos;
  if (!o && dist(m.pos, target) < 9 && g.nearest(target, (x) => x.team === m.team && !x.keeper && x !== g.me && !x.busy) === m) { meet(g, m); return; }
  if (m.role === 'attack') { go(m, slot(g, m)); return; }
  if (m.role === 'mark') { mark(g, m); return; }
  const mates = g.men.filter((x) => x.team === m.team && !x.keeper && !x.busy && x !== g.me && x.role !== 'mark' && x.role !== 'static').sort((a, b) => dist(a.pos, target) - dist(b.pos, target));
  const rank = mates.indexOf(m);
  const mine = m.team === 0;
  const pressing = mine ? (g.now < g.plan.pressUntil ? 2 : g.active.has('teammate-contain') ? 1 : 0) : s.pressers;
  const from = m.role === 'press' || (mine && pressing) ? 100 : s.pressFrom + (dist(target, { x: g.goalX(OTHER[m.team]), y: 0 }) < 22 ? 12 : 0);
  if (rank >= 0 && rank < (m.role === 'press' ? 9 : pressing) && dist(m.pos, target) < from && !g.held) {
    // Your team-mates stand off and wait for you to win it. Opponents come to take it.
    contain(g, m, mine ? 2.6 : rank ? 2.4 : 1.1 + (1 - g.level) * 0.3);
    if (!mine && o && !m.busy && m.lungeAt === null && g.now > m.lungeAgain && dist(m.pos, target) < 1.9) m.lungeAt = g.now + 380 - g.level * 230;
    return;
  }
  const at = slot(g, m);
  if (o && g.plan.trap && mine) at.x = Math.max(at.x, target.x - 9);
  // Pick up whoever is in your zone, goal side.
  const foe = g.nearest(at, (x) => x.team !== m.team && !x.keeper && x !== o);
  if (foe && dist(foe.pos, at) < 9) { at.x = at.x * 0.45 + (foe.pos.x - d * 1.4) * 0.55; at.y = at.y * 0.4 + foe.pos.y * 0.6; }
  go(m, at, dist(m.pos, at) > 7, 0.6);
}

/** Sits in the passing lane between the ball and the man he is watching. */
function mark(g: Match, m: Man): void {
  const foe = g.nearest(m.pos, (x) => x.team !== m.team && !x.keeper && x !== g.owner && x !== g.me);
  if (!foe) { contain(g, m, 3); return; }
  const f = 0.7 + g.level * 0.1;
  go(m, { x: g.ball.pos.x + (foe.pos.x - g.ball.pos.x) * f, y: g.ball.pos.y + (foe.pos.y - g.ball.pos.y) * f }, false, 0.3);
}

function keep(g: Match, m: Man): void {
  const goal = { x: g.goalX(OTHER[m.team]), y: 0 };
  const d = dist(g.ball.pos, goal) || 1;
  const o = g.owner;
  const alone = o !== null && o.team !== m.team && d < 18 && !g.men.some((x) => x.team === m.team && x !== m && !x.busy && dist(x.pos, goal) < d && dist(x.pos, g.ball.pos) < 7);
  const sent = m.team === 0 && g.active.has('keeper-rush');
  if (!o && !g.lastKick?.header && d < 11 && Math.hypot(g.ball.vel.x, g.ball.vel.y) < 9 && g.ball.z < 1.5) { meet(g, m); return; }
  const out = sent ? d - 1.2 : alone ? Math.min(6, d * 0.45) : Math.min(3.5, 0.6 + d * 0.06);
  // He leans towards the side you keep choosing.
  const k = g.setup.known?.shots; const h = g.habits.shots;
  const l = (k?.left ?? 0) + h.left * 2; const r = (k?.right ?? 0) + h.right * 2;
  const lean = m.team === 1 && l + r >= 5 ? ((r - l) / (l + r)) * 0.7 : 0;
  const at = { x: goal.x + ((g.ball.pos.x - goal.x) / d) * out, y: clamp(((g.ball.pos.y - goal.y) / d) * out * 1.5 + lean, GOAL.half) };
  go(m, at, sent || alone, 0.12); m.jockey = !sent;
}

function onBall(g: Match, m: Man): void {
  const d = dirOf(m.team);
  const goal = { x: g.goalX(m.team), y: 0 };
  const range = dist(m.pos, goal);
  const s = g.setup.styles[m.team];
  const foe = g.nearest(m.pos, (x) => x.team !== m.team && !x.busy);
  const gap = foe ? dist(foe.pos, m.pos) : 99;
  // Carry it at goal, bending round whoever is in the way.
  if ((g.tick + m.id) % 6 === 0) {
    let a = Math.atan2(goal.y - m.pos.y, goal.x - m.pos.x);
    if (foe && gap < 4.5) {
      const to = wrap(Math.atan2(foe.pos.y - m.pos.y, foe.pos.x - m.pos.x) - a);
      if (Math.abs(to) < 1) a += (to > 0 || (to === 0 && m.id % 2) ? -1 : 1) * (1.1 - Math.abs(to) * 0.4);
    }
    if (Math.abs(m.pos.y) > g.size.y - 2.5) a = Math.atan2(-m.pos.y * 0.3, d);
    m.move = { x: Math.cos(a), y: Math.sin(a) };
    m.sprint = gap > 4.5 && range > 14;
    if (m.keeper || g.held) m.move = STILL;
  }
  if (g.held || g.tick < m.thinkAt) return;
  m.thinkAt = g.tick + Math.round(18 + (1 - g.level) * 14);
  if (m.role === 'attack' && range > 13 && gap > 1.4) return;
  // Shoot when it is on.
  const open = !g.men.some((x) => x.team !== m.team && !x.keeper && !x.busy && between(m.pos, goal, x.pos, 1.1));
  if (range < 11 + g.level * 11 && (open || range < 8) && Math.abs(m.pos.y) < range * 1.1 && g.random() < 0.55 + (range < 13 ? 0.4 : 0)) {
    const keeper = g.men.find((x) => x.team !== m.team && x.keeper);
    const side = keeper && keeper.pos.y > 0.2 ? -1 : keeper && keeper.pos.y < -0.2 ? 1 : g.random() < 0.5 ? -1 : 1;
    const y = side * (GOAL.half - 0.6) + (g.random() - 0.5) * (4.2 - g.level * 3);
    g.kick(m, g.random() < 0.35 ? 'finesse-shot' : 'low-driven-shot', 0.35 + g.random() * 0.3, Math.atan2(y - m.pos.y, goal.x - m.pos.x), false, true);
    return;
  }
  if (m.role === 'attack') return;
  // Otherwise the best pass, if he is under pressure or somebody is better placed.
  let best: Man | null = null; let score = m.keeper || gap < 2.6 ? 0.1 : 0.9 - s.direct * 0.25;
  for (const x of g.men) {
    if (x.team !== m.team || x === m || x.keeper) continue;
    const far = dist(x.pos, m.pos);
    if (far < 4 || far > 34) continue;
    if (g.setup.rules && x.pos.x * d > Math.max(g.offsideLine(m.team), m.pos.x * d, 0)) continue;
    const block = g.men.some((f) => f.team !== m.team && between(m.pos, x.pos, f.pos, 1.5));
    const space = Math.min(6, dist(g.nearest(x.pos, (f) => f.team !== m.team)?.pos ?? goal, x.pos));
    const v = space * 0.13 + ((x.pos.x - m.pos.x) * d * (0.015 + s.direct * 0.035)) - (block ? 1.1 : 0) - far * 0.012 + g.random() * 0.2 * (1.5 - g.level);
    if (v > score) { score = v; best = x; }
  }
  if (best) {
    const error = (g.random() - 0.5) * (1 - g.level) * 0.22;
    const wide = Math.abs(m.pos.y) > g.boxHalf * 0.8 && range < 26;
    const long = dist(best.pos, m.pos) > 24;
    g.kick(m, wide || long || (m.keeper && s.direct > 0.7) ? 'lob-pass' : best.run ? 'through-pass' : 'ground-pass', 0.5, Math.atan2(best.pos.y - m.pos.y, best.pos.x - m.pos.x) + error);
  } else if (gap < 1.6 && range > g.size.x * 1.4) g.kick(m, 'lob-pass', 0.8, Math.atan2(m.pos.y > 0 ? 0.4 : -0.4, d), false, true);
}

/** Is p within `width` of the straight line from a to b? */
export function between(a: Vec, b: Vec, p: Vec, width: number): boolean {
  const dx = b.x - a.x; const dy = b.y - a.y; const l = dx * dx + dy * dy || 1;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l;
  return t > 0.05 && t < 0.97 && Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y) < width;
}

function atRestart(g: Match, m: Man): void {
  const r = g.restart;
  if (!r || r.taker === m.id || (g.tick + m.id * 3) % 9) return;
  m.sprint = false; m.jockey = true;
  // Jostle in the box, drift into space elsewhere.
  const t = g.now / 700 + m.id * 2.1;
  if (r.kind === 'penalty' || r.kind === 'kick-off' || m.keeper) { m.move = STILL; return; }
  m.move = { x: Math.cos(t) * 0.35, y: Math.sin(t * 1.3) * 0.35 };
  const near = dist(m.pos, r.spot);
  if (m.team !== r.team && near < (r.kind === 'throw-in' ? 2.2 : 9.3 * Math.min(1, g.size.x / 40))) m.move = { x: (m.pos.x - r.spot.x) / (near || 1), y: (m.pos.y - r.spot.y) / (near || 1) };
}
