import type { SettingsStore } from '../config/settings';
import type { Attempt } from '../contracts/attempt';
import type { ActionDef, Context, InputEvent } from '../contracts/input';
import { CALM, Forge } from '../coach/forge';
import type { Question } from '../coach/forge';
import { CHAIN, chainLevel, chainTarget, LIVES, MIN_READY, pickChain, PRESSURE, pressureBest, pressureLimit, pressureNote } from '../coach/overload';
import { buildSkills, hintDelay, isCorrect, isReady, notes, pickSkill, reportAll, weights } from '../coach/mastery';
import type { Report } from '../coach/mastery';
import { powerBias, PowerLab, powerLevel } from '../coach/power';
import type { AttemptStore } from '../coach/store';
import type { InputSession } from '../input/session';
import { cleanTuning } from '../sim/tuning';
import { h } from './dom';
import { prompt } from './glyphs';
import type { Sound } from './sound';

export interface TrainHost {
  store: SettingsStore; session: InputSession; attempts: AttemptStore; sound: Sound;
  nameOf: (id: string) => string; toast: (t: string) => void; leaveMenus: () => void; redrawn: () => void;
}
type Mode = 'home' | 'forge' | 'power';
type Drill = 'combos' | 'chains' | 'pressure';
const WHY = {
  'late-modifier': (ms: number) => `The modifier came ${ms} ms late. Hold it first.`,
  'early-release': () => 'You let the modifier go before the button.',
  'slow-sequence': (ms: number) => `Second press ${ms} ms too slow.`,
  'no-direction': () => 'You forgot the left stick.',
};
const id = (): string => crypto.randomUUID();
const wallClock = (): number => Date.now();

export class TrainScreen {
  private mode: Mode = 'home';
  private context: Context | null = null;
  private drill: Drill = 'combos';
  /** Targets when the set began, to show what moved. */
  private before = new Map<string, number>();
  private main: HTMLElement | null = null;
  private drawn = '';
  private paint: ((t: number) => void) | null = null;
  private toldUnsaved = false;
  private readonly forge: Forge;
  private readonly power: PowerLab;

  constructor(private readonly host: TrainHost) {
    const record = (a: Attempt): void => {
      const good = isCorrect(a);
      if (good) host.sound.hit(); else { host.sound.miss(); host.session.rumble(0.3, 0.6, 90); }
      void host.attempts.add(a).then(() => {
        if (host.attempts.saved || this.toldUnsaved) return;
        this.toldUnsaved = true;
        host.toast('Chrome is blocking storage, so this training will not be saved.');
      });
    };
    this.forge = new Forge({
      record, id, wallClock,
      next: (last) => this.question(last),
    });
    this.power = new PowerLab({ record, id, wallClock, history: () => host.attempts.list, random: Math.random });
  }

  mount(main: HTMLElement): void {
    this.main = main; this.drawn = '';
    ({ home: () => { this.home(main); }, forge: () => { this.forgeView(main); }, power: () => { this.powerView(main); } })[this.mode]();
  }

  /** Back to the overview. Finished reps are already saved. */
  leave(): void { this.forge.stop(); this.power.stop(); this.mode = 'home'; this.paint = null; }

  onEvent(e: InputEvent): void {
    if (this.mode === 'forge') this.forge.onEvent(e);
    if (this.mode === 'power') this.power.onEvent(e);
  }

  frame(paused: boolean): void {
    if (paused) return;
    const t = performance.now();
    const engine = this.host.session.engine;
    const neutral = engine.values.every((v) => v < 0.15) && !engine.left.x && !engine.left.y && !engine.right.x && !engine.right.y;
    if (this.mode === 'forge') this.forge.frame(t, neutral);
    if (this.mode === 'power') this.power.frame(t, neutral);
    this.paint?.(t);
  }

  private reports(): Map<string, Report> { return reportAll(buildSkills(this.host.store.preset, this.host.store.value.targetMs), this.host.attempts.list, Date.now()); }
  private actions(): ActionDef[] { return this.host.store.preset.actions.filter((a) => a.context === this.side); }
  private get side(): Context { return this.context ?? 'attack'; }

  private question(last: string | null): Question | null {
    const reports = this.reports();
    if (this.drill === 'chains') {
      const level = chainLevel(this.host.attempts.list);
      const chain = pickChain(reports, this.side, level.length, last, Math.random);
      if (!chain) return null;
      const targetMs = chainTarget(chain, level.stretch);
      return { steps: chain.map((r) => r.skill), hintDelay: null, targetMs, limitMs: Math.max(4000, targetMs * 2) };
    }
    const w = weights(reports, this.side);
    if (this.drill === 'pressure') for (const [key, r] of reports) if (r.skill.action.context === this.side) w.set(key, isReady(r) ? Math.max(1, w.get(key) ?? 0) : 0);
    const pick = pickSkill(w, last, Math.random);
    const r = pick === null ? undefined : reports.get(pick);
    if (!r) return null;
    if (this.drill === 'pressure') { const ms = pressureLimit(r, this.forge.survived); return { steps: [r.skill], hintDelay: null, targetMs: ms, limitMs: ms }; }
    return { steps: [r.skill], hintDelay: hintDelay(this.host.attempts.list, r.skill.action.id), targetMs: r.paceMs, limitMs: 4000 };
  }

  private go(mode: 'forge' | 'power', drill: Drill = 'combos'): void {
    if (!this.main) return;
    this.drill = drill;
    this.host.session.setContext(mode === 'power' ? 'attack' : this.side);
    this.host.leaveMenus();
    this.mode = mode;
    const t = performance.now();
    if (mode === 'forge') {
      this.before = new Map([...this.reports()].map(([key, r]) => [key, r.paceMs]));
      this.forge.start(t, this.actions(), drill === 'pressure' ? { drill: PRESSURE, total: Infinity, lives: LIVES, neutralMs: 60, goodMs: 180, badMs: 1100 }
        : drill === 'chains' ? { ...CALM, drill: CHAIN, total: 12, goodMs: 800 } : CALM);
    } else this.power.start(t, this.host.store.preset.actions.filter((a) => a.context === 'attack'), cleanTuning(this.host.store.value.tuning).fullPowerMs);
    this.mount(this.main);
  }
  private quit(): void { this.leave(); if (this.main) this.mount(this.main); this.host.redrawn(); }

  // ---------- overview ----------
  private home(main: HTMLElement): void {
    this.paint = null;
    const reports = this.reports();
    const cracked = pressureNote(this.host.attempts.list, reports, this.host.nameOf);
    const advice = [...(cracked ? [cracked] : []), ...notes(reports, this.host.nameOf)].slice(0, 3);
    const bias = powerBias(this.host.attempts.list);
    const lines = advice.map((n) => h('li', {}, n.text));
    if (bias && Math.abs(bias.bias) >= 0.05 && lines.length < 3) {
      lines.push(h('li', {}, `Power: over your last ${bias.n} tries you were ${Math.round(Math.abs(bias.bias) * 100)}% too ${bias.bias > 0 ? 'hard' : 'soft'} on average.`));
    }
    const total = (c: Context): number => [...weights(reports, c).values()].reduce((a, b) => a + b, 0);
    // Whichever side needs more work leads, so defending does not quietly get skipped.
    this.context ??= total('defend') > total('attack') ? 'defend' : 'attack';
    const side = this.context;
    const ready = [...reports.values()].filter((r) => r.skill.action.context === side && isReady(r)).length;
    const open = ready >= MIN_READY;
    const chain = chainLevel(this.host.attempts.list);
    const best = pressureBest(this.host.attempts.list, side);
    const pickSide = (c: Context, name: string): HTMLElement => h('button', { 'aria-pressed': c === side ? 'true' : 'false', click: () => { this.context = c; this.home(main); this.host.redrawn(); } }, name);
    const level = powerLevel(this.host.attempts.list);
    const barText = { shown: 'with the bar', half: 'bar fades halfway', hidden: 'no bar' }[level.bar];

    const cell = (r: Report): HTMLElement => {
      const a = r.skill.action;
      const pct = r.accuracy === null ? '' : `${Math.round(r.accuracy * 100)}%`;
      const label = r.state === 'locked' ? `After ${r.skill.needs.map(this.host.nameOf).join(', ')}` : r.tries ? `${pct}${r.medianMs === null ? '' : `, ${Math.round(r.medianMs)} ms, aim ${r.paceMs}`}` : 'New';
      return h('li', { class: `skill ${r.state}` }, h('span', { class: 'skillname' }, a.name), h('span', { class: 'num' }, label), h('i', { style: `transform:scaleX(${Math.min(1, r.tries / 20) * (r.accuracy ?? 0)})` }));
    };
    const map = (c: Context): HTMLElement => {
      const mine = [...reports.values()].filter((r) => r.skill.action.context === c);
      const done = mine.filter((r) => r.state === 'solid' || r.state === 'automatic').length;
      return h('section', {}, h('h2', {}, `${c === 'attack' ? 'Attacking' : 'Defending'}: ${done} of ${mine.length} solid`), h('ul', { class: 'map' }, ...mine.map(cell)));
    };
    main.replaceChildren(h('div', { class: 'train' },
      h('section', { class: 'today' },
        h('div', { class: 'coach' }, h('h2', {}, 'Work on this'),
          lines.length ? h('ol', {}, ...lines) : h('p', { class: 'dim' }, this.host.attempts.list.length ? 'Nothing stands out yet. Keep doing sets.' : 'Not enough data. Do a set of combos and I will tell you what is slowing you down.')),
        h('div', { class: 'starts' },
          h('div', { class: 'switch', role: 'group', 'aria-label': 'What to train' }, pickSide('attack', 'Attacking'), pickSide('defend', 'Defending')),
          h('button', { class: 'primary', click: () => { this.go('forge'); } }, 'Combos'),
          h('button', { class: 'second', disabled: !open, click: () => { this.go('forge', 'chains'); } }, `Chains, level ${chain.level}`),
          h('button', { class: 'second', disabled: !open, click: () => { this.go('forge', 'pressure'); } }, best ? `Pressure, best ${best}` : 'Pressure'),
          open ? null : h('p', { class: 'dim' }, `Chains and pressure open once ${MIN_READY} moves are 80% right over 10 tries. You have ${ready}.`),
          side === 'attack' ? h('button', { class: 'second', click: () => { this.go('power'); } }, `Power by feel, ${barText}`) : null)),
      h('div', { class: 'maps' }, map('attack'), map('defend')),
      h('p', { class: 'dim' }, 'Solid means 18 of your last 20 right, without a hint, under the target time. Automatic means it still held up days later. Aim is your own target: beat it and it drops.')));
  }

  private summary(title: string, done: Attempt[], lines: string[], again: () => void): HTMLElement {
    return h('div', { class: 'react' }, h('p', { class: 'big' }, title),
      ...lines.map((l) => h('p', {}, l)),
      done.length ? h('p', { class: 'dim' }, `${this.host.attempts.list.length} reps logged in total.`) : null,
      h('div', { class: 'row' }, h('button', { class: 'primary', click: again }, 'Go again'), h('button', { class: 'second', click: () => { this.quit(); } }, 'Back')));
  }

  // ---------- combos, chains, pressure ----------
  private forgeView(main: HTMLElement): void {
    const pressure = this.drill === 'pressure';
    const count = h('p', { class: 'dim num' });
    const ask = h('p', { class: 'big ask', 'aria-live': 'assertive' });
    const how = h('div', { class: 'how' });
    const fill = h('i');
    const clock = pressure ? h('div', { class: 'gauge clock' }, fill) : null;
    const verdict = h('p', { class: 'verdict', role: 'status' });
    const stage = h('div', { class: this.drill === 'chains' ? 'react chain' : 'react' }, count, ask, how, clock, verdict, h('button', { click: () => { this.quit(); } }, 'Stop'));
    main.replaceChildren(stage);
    this.paint = (t) => {
      const f = this.forge;
      const s = f.state;
      if (clock && s.kind === 'ask') fill.style.transform = `scaleX(${s.shownAt === null ? 1 : Math.max(0, 1 - (t - s.shownAt) / s.q.limitMs)})`;
      const hint = f.hintVisible(t);
      const step = s.kind === 'ask' || s.kind === 'verdict' ? s.step : 0;
      const key = `${s.kind}${f.done.length}${hint}${step}`;
      if (key === this.drawn) return;
      this.drawn = key;
      const lives = f.lives === 1 ? 'Last life' : `${f.lives} lives`;
      if (s.kind === 'gap') { ask.textContent = 'Hands ready'; count.textContent = pressure ? `${LIVES} lives. The clock gets shorter.` : this.side === 'attack' ? 'Attacking' : 'Defending'; }
      if (s.kind === 'ask' || s.kind === 'verdict') {
        ask.replaceChildren(...s.q.steps.flatMap((x, i) => [...(i ? [h('span', { class: 'then' }, 'then')] : []), h('span', { class: i < step ? 'did' : '' }, x.action.name)]));
        // Under pressure the answer only appears after a mistake, or it would flash past.
        const show = hint && !(pressure && s.kind === 'verdict' && isCorrect(s.attempt));
        how.replaceChildren(...(show ? s.q.steps.map((x) => prompt(x.action.binding)) : []));
        count.textContent = pressure ? `${f.survived} survived. ${lives}` : `${Math.min(f.opts.total, f.done.length + (s.kind === 'ask' ? 1 : 0))} of ${f.opts.total}`;
      }
      stage.dataset['result'] = s.kind === 'verdict' ? ({ hit: 'good', slow: 'slow', wrong: 'bad', missed: 'bad', cancelled: '' })[s.attempt.result] : '';
      verdict.textContent = s.kind === 'verdict' ? this.verdict(s.attempt) : '';
      if (s.kind === 'finished') main.replaceChildren(this.forgeSummary());
    };
  }

  private forgeSummary(): HTMLElement {
    const d = this.forge.done;
    const again = (): void => { this.go('forge', this.drill); };
    const wrong = d.filter((a) => !isCorrect(a));
    const names = [...new Set(wrong.map((a) => (a.requestedActionId ?? '').split('>').map(this.host.nameOf).join(' then ')))];
    if (this.drill === 'pressure') {
      const best = pressureBest(this.host.attempts.list, this.side, this.forge.sessionId);
      const n = this.forge.survived;
      return this.summary(`${n} survived`, d, [n > best ? (best ? `New best. The old one was ${best}.` : 'That is your first score to beat.') : `Your best is ${best}.`, names.length ? `What got you: ${names.join(', ')}.` : ''].filter(Boolean), again);
    }
    const inside = d.filter((a) => a.result === 'hit').length;
    const lines = [`${inside} inside the target time.`, names.length ? `Missed: ${names.join(', ')}.` : 'No mistakes.'];
    if (this.drill === 'combos') {
      const moved = [...this.reports()].flatMap(([key, r]) => {
        const was = this.before.get(key);
        // The first ten tries only find your level, so that is not progress to announce.
        return was !== undefined && was !== r.paceMs && r.tries >= 20 ? [`${this.host.nameOf(key)} ${was} to ${r.paceMs} ms`] : [];
      });
      if (moved.length) lines.push(`Targets moved: ${moved.slice(0, 4).join(', ')}.`);
    } else lines.push(`Chains are at level ${chainLevel(this.host.attempts.list).level}.`);
    return this.summary(`${d.length - wrong.length} of ${d.length}`, d, lines, again);
  }

  private verdict(a: Attempt): string {
    if (a.result === 'hit') return `${a.responseMs ?? 0} ms`;
    if (a.result === 'slow') return `Right, but ${a.responseMs ?? 0} ms. Beat ${a.targetMs ?? 0}.`;
    const did = a.performedActionId ? `That was ${this.host.nameOf(a.performedActionId)}.` : 'Out of time.';
    return `${did} ${a.nearMiss ? WHY[a.nearMiss.reason](a.nearMiss.ms) : ''}`.trim();
  }

  // ---------- power ----------
  private powerView(main: HTMLElement): void {
    const count = h('p', { class: 'dim num' });
    const ask = h('p', { class: 'big ask', 'aria-live': 'assertive' });
    const how = h('div', { class: 'how' });
    const fill = h('i');
    const zone = h('b');
    const bar = h('div', { class: 'gauge' }, zone, fill);
    const verdict = h('p', { class: 'verdict', role: 'status' });
    const stage = h('div', { class: 'react' }, count, ask, how, bar, verdict, h('button', { click: () => { this.quit(); } }, 'Stop'));
    main.replaceChildren(stage);
    this.paint = (t) => {
      const s = this.power.state;
      if (s.kind === 'idle') return;
      if (s.kind === 'finished') {
        if (this.drawn === 'finished') return;
        this.drawn = 'finished';
        const d = this.power.done;
        const hits = d.filter((a) => a.result === 'hit').length;
        const off = d.flatMap((a) => (a.power !== null && a.targetPower !== null ? [a.power - a.targetPower] : []));
        const mean = off.length ? off.reduce((a, b) => a + b, 0) / off.length : 0;
        main.replaceChildren(this.summary(`${hits} of ${d.length} in the zone`, d, [Math.abs(mean) < 0.03 ? 'No lean either way.' : `On average ${Math.round(Math.abs(mean) * 100)}% too ${mean > 0 ? 'hard' : 'soft'}.`], () => { this.go('power'); }));
        return;
      }
      const v = s.kind === 'verdict' ? s.attempt.power ?? 0 : this.power.charge(t) ?? 0;
      const see = s.kind === 'verdict' || s.level.bar === 'shown' || (s.level.bar === 'half' && v < s.target / 2);
      fill.style.transform = `scaleX(${see ? v : 0})`;
      const key = `${s.kind}${this.power.done.length}`;
      if (key === this.drawn) return;
      this.drawn = key;
      const pct = (x: number): string => `${Math.round(x * 100)}%`;
      ask.textContent = `${s.action.name} at ${pct(s.target)}`;
      how.replaceChildren(prompt(s.action.binding));
      zone.style.left = `${Math.max(0, s.target - s.level.tolerance) * 100}%`;
      zone.style.right = `${Math.max(0, 1 - s.target - s.level.tolerance) * 100}%`;
      count.textContent = `${Math.min(this.power.total, this.power.done.length + (s.kind === 'ask' ? 1 : 0))} of ${this.power.total}`;
      stage.dataset['result'] = s.kind === 'verdict' ? (s.attempt.result === 'hit' ? 'good' : 'bad') : '';
      verdict.textContent = s.kind !== 'verdict' ? '' : s.attempt.power === null ? `That was ${this.host.nameOf(s.attempt.performedActionId ?? '')}.`
        : `${pct(s.attempt.power)}. ${s.attempt.result === 'hit' ? 'In the zone.' : s.attempt.power > s.target ? 'Too hard.' : 'Too soft.'}`;
    };
  }
}
