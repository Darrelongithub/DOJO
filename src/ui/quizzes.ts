import { DrillRun } from '../coach/drill-run';
import { unitReports } from '../coach/areas';
import { PLACEMENT } from '../coach/levels';
import { KEYS, Quiz, tacticName } from '../coach/quiz';
import { TacticPad, TACTICS } from '../coach/tactics';
import type { InputEvent } from '../contracts/input';
import { cleanTuning } from '../sim/tuning';
import { h } from './dom';
import { Field } from './field';
import { endButtons, ended, newId } from './flow';
import type { PlayHost } from './flow';
import { glyph } from './glyphs';

const READ_MS = 2600;

/** "What now?" on a frozen pitch, then you play it out. And tactics, answered on the D-pad where the game does too. */
export class QuizScreen {
  readonly field: Field;
  private quiz: Quiz | null = null;
  private placement = false;
  private play: DrillRun | null = null;
  private main: HTMLElement | null = null;
  private drawn = '';
  private pausedAt: number | null = null;
  private readonly pad = new TacticPad();
  private paint: () => void = () => undefined;

  constructor(private readonly host: PlayHost, private readonly back: () => void) { this.field = new Field(host.session, host.sound); }
  get playing(): boolean { return this.quiz !== null; }
  leave(): void { this.quiz = null; this.play = null; this.field.close(); }

  start(main: HTMLElement, kind: 'decide' | 'tactics', placement = false): void {
    const { host } = this;
    this.main = main; this.placement = placement; this.play = null; this.pad.reset();
    const level = placement ? 1 : unitReports(host.attempts.list).get(kind === 'decide' ? 'decide' : 'tactics')?.level ?? 1;
    this.quiz = new Quiz(kind, level, placement ? 5 : kind === 'decide' ? 8 : 10, host.attempts.list, {
      id: newId, wallClock: Date.now, random: Math.random, record: (a) => { if (a.result === 'hit') host.sound.hit(); else host.sound.miss(); if (!placement) host.record(a); },
    });
    host.session.setContext('attack'); host.leaveMenus();
    this.next();
  }
  mount(main: HTMLElement): void { this.main = main; if (this.quiz) this.view(); else this.back(); }

  onEvent(e: InputEvent): void {
    const q = this.quiz;
    if (!q) return;
    if (this.play) { this.field.onEvent(e); return; }
    if (e.type !== 'press') return;
    if (q.state.kind === 'ask') {
      if (q.state.q.options) q.press(e.t, e.button);
      else { const t = this.pad.press(e.button, e.t); if (t) q.tactic(e.t, t.id); }
    } else if (q.state.kind === 'verdict' && e.button === 'cross' && e.t - q.state.at > 500) this.go();
  }
  onSample(t: number): void { if (this.play) this.field.onSample(t); }

  frame(paused: boolean): void {
    const q = this.quiz;
    if (!q) return;
    const t = performance.now();
    // A pause must not eat your thinking time.
    if (paused) { this.pausedAt ??= t; } else if (this.pausedAt !== null) { if (q.state.kind === 'ask') q.state.since += t - this.pausedAt; this.pausedAt = null; }
    this.field.frame(paused, { marks: [], line: this.play?.drill.win === 'beat' ? this.play.line : null });
    if (paused) return;
    q.tick(t); this.pad.tick(t);
    if (this.play?.state.kind === 'finished') { this.play = null; this.next(); return; }
    this.paint();
    if (q.state.kind === 'verdict' && !q.state.q.scene && q.state.good && t - q.state.at > READ_MS / 2) this.go();
  }

  /** After reading why: scenes get played out, the rest moves on. */
  private go(): void {
    const s = this.quiz?.state;
    if (s?.kind !== 'verdict') return;
    if (s.q.scene && this.scene && !this.placement) { this.play = this.scene; this.field.frozen = false; this.drawn = ''; return; }
    this.next();
  }
  private scene: DrillRun | null = null;

  private next(): void {
    const q = this.quiz;
    if (!q) return;
    q.next(performance.now());
    if (q.state.kind === 'finished') { this.over(q); return; }
    this.scene = null; this.field.close();
    if (q.state.kind === 'ask' && q.state.q.scene) {
      const run = new DrillRun(q.state.q.scene.drill, { level: Math.min(6, q.level), seed: q.done.length + Math.floor(Math.random() * 50) + 1, tuning: cleanTuning(this.host.store.value.tuning), drillId: 'decide-play' }, { id: newId, wallClock: Date.now, record: (a) => { this.host.record(a); } });
      this.scene = run;
      this.field.view.side = this.host.store.value.camera === 'side';
      this.field.open({ get match() { return run.match; }, step: (s, sprint) => run.step(s, sprint) }, () => undefined);
      this.field.frozen = true;
    } else this.host.session.setContext('attack');
    this.view();
  }

  private view(): void {
    const { main, quiz: q } = this;
    if (!main || !q || q.state.kind === 'finished') return;
    this.drawn = '';
    const scene = q.state.q.scene !== null;
    const ask = h('p', { class: 'big ask' }, q.state.q.ask);
    const options = h('ul', { class: 'answers' });
    const fill = h('i');
    const clock = h('div', { class: 'gauge clock' }, fill);
    const why = h('p', { class: 'verdict', role: 'status' });
    const count = h('p', { class: 'dim num' }, `${q.done.length + (q.state.kind === 'ask' ? 1 : 0)} of ${q.total}, level ${q.level}`);
    const stop = h('button', { click: () => { this.leave(); if (this.host.flow) this.host.flow.stop(); else this.back(); this.host.redrawn(); } }, 'Stop');
    const box = h('div', { class: scene ? 'question' : 'react question' }, count, ask, options, clock, why);
    main.replaceChildren(scene ? h('div', { class: 'play' }, h('div', { class: 'field' }, this.field.view.el), h('div', { class: 'row spread quizbar' }, box, stop)) : h('div', { class: 'react' }, box, stop));
    this.paint = () => {
      const s = q.state;
      if (s.kind === 'finished') return;
      if (this.play) {
        const p = this.play.state;
        const key = `play${p.kind}`;
        if (key === this.drawn) return;
        this.drawn = key;
        clock.hidden = true; options.replaceChildren(); ask.textContent = p.kind === 'verdict' ? (p.good ? 'Good' : 'No') : 'Now play it'; why.textContent = p.kind === 'verdict' ? p.note : s.q.right;
        return;
      }
      fill.style.transform = `scaleX(${s.kind === 'ask' ? Math.max(0, 1 - (performance.now() - s.since) / q.limitMs) : 0})`;
      const key = `${s.kind}${q.done.length}${this.pad.open ?? ''}`;
      if (key === this.drawn) return;
      this.drawn = key;
      const mark = (o: string): string => (s.kind === 'verdict' ? (o === s.q.right ? 'right' : o === s.picked ? 'wrong' : 'faded') : '');
      if (s.q.options) options.replaceChildren(...s.q.options.map((o, i) => h('li', { class: mark(o) }, glyph(KEYS[i] ?? 'cross'), h('span', {}, o))));
      else options.replaceChildren(...(s.kind === 'verdict' ? [] : this.pad.open ? TACTICS.filter((x) => x.keys[0] === this.pad.open).map((x) => h('li', {}, glyph(x.keys[1]), h('span', {}, q.level > 3 ? '' : x.name))) : [h('li', {}, h('span', { class: 'dim' }, 'Use the D-pad: two presses'))]));
      box.dataset['result'] = s.kind === 'verdict' ? (s.good ? 'good' : 'bad') : '';
      why.replaceChildren(...(s.kind === 'verdict' ? [h('span', {}, `${s.good ? '' : s.picked === null ? 'Too slow. ' : s.q.options ? '' : `That was ${tacticName(s.picked)}. `}${s.q.why} `), h('span', { class: 'hint' }, glyph('cross'), s.q.scene && !this.placement ? 'play it' : 'next')] : []));
    };
    this.paint();
  }

  private over(q: Quiz): void {
    const { host, main } = this;
    const good = q.done.filter((a) => a.result === 'hit').length;
    this.leave();
    if (!main) return;
    const again = (): void => { this.start(main, q.kind, this.placement); };
    if (this.placement) {
      const level = Math.max(1, good - 1); const last = q.done.at(-1);
      if (last) host.record({ ...last, id: newId(), drillId: PLACEMENT + last.area, result: good ? 'hit' : 'missed', level, note: `${good} of ${q.done.length}`, responseMs: null });
      main.replaceChildren(ended(`Start at level ${level}`, [`${good} of ${q.done.length} right.`], endButtons(host, again, this.back)));
    } else {
      const wrong = q.done.filter((a) => a.result !== 'hit');
      const level = unitReports(host.attempts.list).get(q.drillId)?.level ?? q.level;
      main.replaceChildren(ended(`${good} of ${q.done.length}`, [wrong.length ? 'The ones you missed come back first next time.' : 'No mistakes.', level === q.level ? `Staying at level ${level}.` : `Now level ${level}: ${level > q.level ? 'less' : 'more'} time to think.`], endButtons(host, again, this.back)));
    }
    host.redrawn();
  }
}
