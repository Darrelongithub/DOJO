import type { SettingsStore } from '../config/settings';
import type { Attempt } from '../contracts/attempt';
import type { ActionDef, Context, InputEvent } from '../contracts/input';
import { Forge } from '../coach/forge';
import { buildSkills, hintDelay, isCorrect, median, notes, pickSkill, reportAll, weights } from '../coach/mastery';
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
  private context: Context = 'attack';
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
      next: (last) => {
        const reports = this.reports();
        const pick = pickSkill(weights(reports, this.context), last, Math.random);
        const r = pick === null ? undefined : reports.get(pick);
        return r ? { skill: r.skill, hintDelay: hintDelay(host.attempts.list, r.skill.action.id) } : null;
      },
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
  private actions(): ActionDef[] { return this.host.store.preset.actions.filter((a) => a.context === this.context); }

  private go(mode: Mode, context: Context): void {
    if (!this.main) return;
    this.context = context;
    this.host.session.setContext(context);
    this.host.leaveMenus();
    this.mode = mode;
    const t = performance.now();
    if (mode === 'forge') this.forge.start(t, this.actions());
    if (mode === 'power') this.power.start(t, this.actions(), cleanTuning(this.host.store.value.tuning).fullPowerMs);
    this.mount(this.main);
  }
  private quit(): void { this.leave(); if (this.main) this.mount(this.main); this.host.redrawn(); }

  // ---------- overview ----------
  private home(main: HTMLElement): void {
    this.paint = null;
    const reports = this.reports();
    const advice = notes(reports, this.host.nameOf);
    const bias = powerBias(this.host.attempts.list);
    const lines = advice.map((n) => h('li', {}, n.text));
    if (bias && Math.abs(bias.bias) >= 0.05 && lines.length < 3) {
      lines.push(h('li', {}, `Power: over your last ${bias.n} tries you were ${Math.round(Math.abs(bias.bias) * 100)}% too ${bias.bias > 0 ? 'hard' : 'soft'} on average.`));
    }
    const total = (c: Context): number => [...weights(reports, c).values()].reduce((a, b) => a + b, 0);
    // Whichever side needs more work leads, so defending does not quietly get skipped.
    const first: Context = total('defend') > total('attack') ? 'defend' : 'attack';
    const button = (c: Context): HTMLElement => h('button', { class: c === first ? 'primary' : 'second', click: () => { this.go('forge', c); } }, c === 'attack' ? 'Attacking combos' : 'Defending combos');
    const level = powerLevel(this.host.attempts.list);
    const barText = { shown: 'with the bar', half: 'bar fades halfway', hidden: 'no bar' }[level.bar];

    const cell = (r: Report): HTMLElement => {
      const a = r.skill.action;
      const pct = r.accuracy === null ? '' : `${Math.round(r.accuracy * 100)}%`;
      const label = r.state === 'locked' ? `After ${r.skill.needs.map(this.host.nameOf).join(', ')}` : r.tries ? `${pct}${r.medianMs === null ? '' : `, ${Math.round(r.medianMs)} ms`}` : 'New';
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
        h('div', { class: 'starts' }, button(first), button(first === 'attack' ? 'defend' : 'attack'),
          h('button', { class: 'second', click: () => { this.go('power', 'attack'); } }, `Power by feel, ${barText}`))),
      h('div', { class: 'maps' }, map('attack'), map('defend')),
      h('p', { class: 'dim' }, 'Solid means 18 of your last 20 right, without a hint, under the target time. Automatic means it still held up days later.')));
  }

  private summary(title: string, done: Attempt[], lines: string[], again: () => void): HTMLElement {
    return h('div', { class: 'react' }, h('p', { class: 'big' }, title),
      ...lines.map((l) => h('p', {}, l)),
      done.length ? h('p', { class: 'dim' }, `${this.host.attempts.list.length} reps logged in total.`) : null,
      h('div', { class: 'row' }, h('button', { class: 'primary', click: again }, 'Go again'), h('button', { class: 'second', click: () => { this.quit(); } }, 'Back')));
  }

  // ---------- combos ----------
  private forgeView(main: HTMLElement): void {
    const count = h('p', { class: 'dim num' });
    const ask = h('p', { class: 'big ask', 'aria-live': 'assertive' });
    const how = h('div', { class: 'how' });
    const verdict = h('p', { class: 'verdict', role: 'status' });
    const stage = h('div', { class: 'react' }, count, ask, how, verdict, h('button', { click: () => { this.quit(); } }, 'Stop'));
    main.replaceChildren(stage);
    this.paint = (t) => {
      const s = this.forge.state;
      const hint = this.forge.hintVisible(t);
      const key = `${s.kind}${this.forge.done.length}${hint}`;
      if (key === this.drawn) return;
      this.drawn = key;
      if (s.kind === 'gap') { ask.textContent = 'Hands ready'; count.textContent = this.context === 'attack' ? 'Attacking' : 'Defending'; }
      if (s.kind === 'ask' || s.kind === 'verdict') {
        ask.textContent = s.skill.action.name;
        how.replaceChildren(...(hint ? [prompt(s.skill.action.binding)] : []));
        count.textContent = `${Math.min(this.forge.total, this.forge.done.length + (s.kind === 'ask' ? 1 : 0))} of ${this.forge.total}`;
      }
      stage.dataset['result'] = s.kind === 'verdict' ? (isCorrect(s.attempt) ? 'good' : 'bad') : '';
      verdict.textContent = s.kind === 'verdict' ? this.verdict(s.attempt) : '';
      if (s.kind === 'finished') {
        const d = this.forge.done;
        const wrong = d.filter((a) => !isCorrect(a));
        const m = median(d.flatMap((a) => (isCorrect(a) && a.responseMs !== null ? [a.responseMs] : [])));
        const names = [...new Set(wrong.map((a) => this.host.nameOf(a.requestedActionId ?? '')))];
        const lines = [m === null ? '' : `Typical time ${Math.round(m)} ms.`, names.length ? `Missed: ${names.join(', ')}. Those come up more next time.` : 'Clean set.'].filter(Boolean);
        main.replaceChildren(this.summary(`${d.length - wrong.length} of ${d.length}`, d, lines, () => { this.go('forge', this.context); }));
      }
    };
  }

  private verdict(a: Attempt): string {
    if (a.result === 'hit') return `${a.responseMs ?? 0} ms`;
    if (a.result === 'slow') return `Right, but ${a.responseMs ?? 0} ms is too slow`;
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
        main.replaceChildren(this.summary(`${hits} of ${d.length} in the zone`, d, [Math.abs(mean) < 0.03 ? 'No lean either way.' : `On average ${Math.round(Math.abs(mean) * 100)}% too ${mean > 0 ? 'hard' : 'soft'}.`], () => { this.go('power', 'attack'); }));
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
