import type { Boss } from '../config/bosses';
import type { Situation } from '../config/situations';
import type { Vec } from '../contracts/input';
import type { SkillArea } from './areas';
import { fullMatch } from '../sim/kickoff';
import type { Habits, Match, MatchEvent } from '../sim/match';
import { STYLES } from '../sim/styles';
import type { StyleId } from '../sim/styles';
import type { Tuning } from '../sim/tuning';

export interface GamePlan { kind: 'match' | 'boss' | 'situation'; id: string; title: string; brief: string; area: SkillArea; level: number; boss?: Boss; situation?: Situation; style: StyleId; players: 5 | 7 | 11; minutes: number }
export interface GameStats { shots: [number, number]; onTarget: [number, number]; passes: [number, number]; ballMs: [number, number]; tackles: { won: number; lost: number }; skills: number }

export const matchPlan = (style: StyleId, players: 5 | 7 | 11, level: number, minutes: number): GamePlan => ({ kind: 'match', id: `match:${style}`, title: STYLES[style].name, brief: STYLES[style].plan, area: 'tactics', style, players, level, minutes });
export const bossPlan = (boss: Boss): GamePlan => ({ kind: 'boss', id: `boss:${boss.id}`, title: boss.name, brief: boss.tip, area: boss.area, boss, style: boss.style, players: boss.players, level: boss.level, minutes: boss.minutes });
export const situationPlan = (s: Situation, level: number): GamePlan => ({ kind: 'situation', id: s.id, title: s.title, brief: s.brief, area: 'composure', situation: s, style: s.style, players: 5, level, minutes: s.seconds / 60 });

const PLACED = new Set(['finesse-shot', 'chip-shot', 'low-driven-shot']);
/** A boss wins if it scores this many. */
export const BOSS_GOALS = 3;

/** A whole match with a scorekeeper on top: normal, boss, or a pressure situation. */
export class GameRun {
  readonly match: Match;
  readonly stats: GameStats = { shots: [0, 0], onTarget: [0, 0], passes: [0, 0], ballMs: [0, 0], tackles: { won: 0, lost: 0 }, skills: 0 };
  health: number;
  result: { good: boolean; note: string } | null = null;
  /** Last thing that happened to the boss. */
  hurt: { text: string; good: boolean; at: number } | null = null;
  private streak = 0;
  private shotFrom: Vec = { x: 0, y: 0 };
  private against = 0;

  constructor(readonly plan: GamePlan, o: { tuning: Tuning; seed: number; known: Habits | null }) {
    this.health = plan.boss?.health ?? 0;
    this.match = fullMatch({ players: plan.players, style: plan.style, level: (plan.level - 1) / 9, minutes: plan.minutes, seed: o.seed, tuning: o.tuning, known: plan.boss?.mirror || plan.kind === 'match' ? o.known : null,
      ...(plan.situation ? { score: plan.situation.score, kickOff: plan.situation.kickOff } : {}) });
  }

  step(stick: Vec, sprint: boolean): MatchEvent[] {
    if (this.result) return [];
    const m = this.match;
    const events = m.step(stick, sprint);
    if (!m.restart) this.stats.ballMs[m.side] += 1000 / 120;
    for (const e of events) this.count(e);
    if (!this.result && m.over) this.whistle();
    return events;
  }

  private count(e: MatchEvent): void {
    const { stats, plan, match: m } = this;
    if (e.type === 'kick') {
      if (e.team === 0) this.shotFrom = { ...m.ball.pos };
      if (e.actionId.includes('shot') && Math.abs(m.goalX(e.team) - m.ball.pos.x) < 35) stats.shots[e.team]++;
    }
    if (e.type === 'save') stats.onTarget[e.team === 0 ? 1 : 0]++;
    if (e.type === 'gain' && e.how === 'pass') stats.passes[e.team]++;
    if (e.type === 'tackle' && e.user) stats.tackles[e.won ? 'won' : 'lost']++;
    if (e.type === 'skill' && e.worked) stats.skills++;
    if (e.type === 'gain') this.streak = e.team === 0 && e.how === 'pass' ? this.streak + 1 : 0;
    if (e.type === 'goal') {
      stats.onTarget[e.team]++;
      if (e.team === 1) { this.against++; this.streak = 0; }
      if (plan.situation?.need === 'no-goal' && e.team === 1) this.end(false, 'Conceded again');
      if (plan.situation?.need === 'keep-lead' && m.score[1] >= m.score[0]) this.end(false, 'Lead gone');
      if (plan.situation?.need === 'level' && m.score[0] >= m.score[1]) this.end(true, 'You got it back');
      if (plan.situation?.need === 'win' && e.team === 1) this.end(false, 'They got there first');
      if (plan.situation?.need === 'win' && m.score[0] > m.score[1]) this.end(true, 'You won it');
      if (plan.boss && this.against >= BOSS_GOALS) { this.end(false, `${plan.boss.name} scored ${BOSS_GOALS}`); return; }
    }
    if (plan.boss) this.fight(plan.boss, e);
  }

  private fight(boss: Boss, e: MatchEvent): void {
    const m = this.match;
    const hit = (text: string): void => { this.health--; this.hurt = { text, good: true, at: m.now }; if (this.health <= 0) this.end(true, `${boss.name} is down`); };
    const shrug = (text: string): void => { this.hurt = { text, good: false, at: m.now }; };
    if (boss.weakness === 'win-ball') {
      if (e.type === 'gain' && e.team === 0 && e.user && e.from === 1 && (e.how === 'tackle' || e.how === 'intercept')) hit('Won it');
      if (e.type === 'tackle' && e.user && !e.won && this.health < boss.health) { this.health++; shrug('You dived in. He heals'); }
    }
    if (boss.weakness === 'passes' && e.type === 'gain' && this.streak >= 3) { this.streak = 0; hit('Three passes'); }
    if (boss.weakness === 'skill' && ((e.type === 'skill' && e.worked) || (e.type === 'fake' && e.worked))) hit('He bought it');
    if (e.type !== 'goal' || e.team !== 0) return;
    if (boss.weakness === 'goal') hit('Goal');
    if (boss.weakness === 'header') { if (e.header) hit('Header'); else shrug('Along the ground does nothing. Use your head'); }
    if (boss.weakness === 'placed') { if (!e.header && PLACED.has(e.actionId)) hit('Placed'); else shrug('Too plain. Place it'); }
    if (boss.weakness === 'long-goal') { if (m.size.x - this.shotFrom.x > m.boxDepth) hit('From range'); else shrug('Inside the box does not count'); }
  }

  private whistle(): void {
    const { plan, match: m } = this;
    const [a, b] = m.score;
    if (plan.boss) { this.end(false, 'Out of time'); return; }
    if (plan.situation) {
      const { need } = plan.situation;
      this.end(need === 'no-goal' ? true : need === 'keep-lead' ? a > b : need === 'level' ? a >= b : a > b, need === 'no-goal' ? 'Settled it' : need === 'keep-lead' ? 'Seen out' : 'Out of time');
      return;
    }
    this.end(a > b, a > b ? 'You won' : a === b ? 'Draw' : 'You lost');
  }
  private end(good: boolean, note: string): void { this.result ??= { good, note }; }

  get possession(): number { const [a, b] = this.stats.ballMs; return a + b ? Math.round((a / (a + b)) * 100) : 50; }
  get leftS(): number { return Math.max(0, (this.match.setup.clockS ?? 0) - this.match.playedS); }
}
