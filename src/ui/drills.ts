import { DrillRun, MAX_MISSES } from '../coach/drill-run';
import { AREA_NAMES, unitReports } from '../coach/areas';
import type { SkillArea } from '../coach/areas';
import { PLACEMENT } from '../coach/levels';
import type { DrillReport } from '../coach/levels';
import { DRILLS, drillById } from '../config/drills';
import { moveById } from '../config/moves';
import type { Attempt } from '../contracts/attempt';
import type { Drill } from '../contracts/drill';
import type { InputEvent } from '../contracts/input';
import { cleanTuning } from '../sim/tuning';
import { h } from './dom';
import { callOut, Field } from './field';
import { endButtons, ended, newId } from './flow';
import type { PlayHost } from './flow';
import { glyph, prompt } from './glyphs';

const PLACEMENT_REPS = 4;
/** Pictures per level before they repeat. Enough that you learn the situation, few enough for a fair ghost race. */
const SETS = 5;
const GHOST_EVERY = 4;

export class DrillScreen {
  readonly field: Field;
  private run: DrillRun | null = null;
  private main: HTMLElement | null = null;
  private setKey = '';
  private best = 0;
  private path: number[] = [];
  private ticks = 0;
  private hud = { big: h('p', { class: 'big call', 'aria-live': 'polite' }), detail: h('p', { class: 'detail' }), count: h('p', { class: 'num tally' }), clock: h('p', { class: 'num big clocktext' }), sub: h('p', { class: 'num' }), tactic: h('p', { class: 'detail tactic' }) };
  private drawn = '';

  constructor(private readonly host: PlayHost) { this.field = new Field(host.session, host.sound); }

  get playing(): boolean { return this.run !== null; }
  mount(main: HTMLElement): void { this.main = main; if (this.run) this.playView(main); else this.list(main); }
  leave(): void { this.run = null; this.field.close(); }
  onEvent(e: InputEvent): void { this.field.onEvent(e); }
  onSample(t: number): void { this.field.onSample(t); }

  /** `composed` is a drill from the AI coach. It has passed the same checks as ours. */
  start(drill: Drill, placement = false): void {
    const { host } = this;
    const r = unitReports(host.attempts.list).get(drill.id);
    const level = placement ? 2 : r?.level ?? drill.difficulty;
    const set = Math.floor((r?.tries ?? 0) / drill.reps) % SETS;
    this.setKey = `${drill.id}/${level}/${set}`;
    this.best = this.bestScore(drill.id);
    this.path = []; this.ticks = 0; this.drawn = '';
    const run = new DrillRun(drill, { level, seed: set + 1, tuning: cleanTuning(host.store.value.tuning), known: null, ...(placement ? { placement: true, reps: PLACEMENT_REPS } : {}) }, {
      id: newId, wallClock: Date.now, record: (a) => { this.finished(a, placement); },
    });
    this.run = run;
    this.field.view.side = host.store.value.camera === 'side';
    host.leaveMenus();
    this.field.open({ get match() { return run.match; }, step: (s, sprint) => { const e = run.step(s, sprint); this.track(run); return e; } }, (e) => {
      const c = callOut(e, host.nameOf);
      if (c && run.state.kind === 'live') this.say(c[0], c[1]);
    });
    if (this.main) this.mount(this.main);
  }

  frame(paused: boolean): void {
    const { run, hud } = this;
    if (!run) return;
    const ghost = this.ghostAt(run);
    this.field.frame(paused, { ghost, gates: run.gates, gate: run.progress, line: run.drill.win === 'beat' ? run.line : null });
    const s = run.state;
    if (s.kind === 'finished') { this.over(run); return; }
    const t = this.field.tactics;
    hud.tactic.textContent = t.open ? t.choices.map((c) => `${c.keys[1]}: ${c.name}`).join('   ') : '';
    hud.clock.textContent = run.leftS.toFixed(1);
    const key = `${s.kind}${run.rep}/${run.progress}/${run.voids}`;
    if (key === this.drawn) return;
    this.drawn = key;
    hud.count.textContent = `${Math.min(run.reps, run.rep + (s.kind === 'verdict' ? 0 : 1))} of ${run.reps}`;
    const lives = MAX_MISSES - run.misses;
    hud.sub.textContent = run.opts.placement ? `Level ${run.level}` : `Level ${run.level}. ${run.score} points${this.best ? `, best ${this.best}` : ''}. ${lives} ${lives === 1 ? 'miss' : 'misses'} left`;
    if (s.kind === 'ready') this.say('Ready', run.drill.brief);
    if (s.kind === 'live') this.say('Go', run.drill.count > 1 && run.drill.win === 'passes' ? `${run.progress} of ${run.drill.count} passes` : '');
    if (s.kind === 'verdict') this.say(s.good ? 'Good' : 'No', s.note, s.good ? 'good' : 'bad');
  }
  private say(big: string, small: string, mood = ''): void { this.hud.big.textContent = big; this.hud.detail.textContent = small; this.hud.big.dataset['mood'] = mood; }

  // ---------- ghosts ----------
  private track(run: DrillRun): void {
    if (run.state.kind === 'live') { if (this.ticks++ % GHOST_EVERY === 0) { const { me, ball } = run.match; this.path.push(...[me.pos.x, me.pos.y, ball.pos.x, ball.pos.y].map((v) => Math.round(v * 10))); } }
    else if (run.state.kind === 'ready') { this.path = []; this.ticks = 0; }
  }
  private ghostKey(rep: number): string { return `${this.setKey}/${rep}`; }
  private ghostAt(run: DrillRun): { me: { x: number; y: number }; ball: { x: number; y: number } } | null {
    if (run.state.kind !== 'live' || run.opts.placement) return null;
    const p = this.host.progress.value.ghosts[this.ghostKey(run.rep)]?.path;
    const i = Math.floor(this.ticks / GHOST_EVERY) * 4;
    const [a, b, c, d] = p?.slice(i, i + 4) ?? [];
    return a === undefined || b === undefined || c === undefined || d === undefined ? null : { me: { x: a / 10, y: b / 10 }, ball: { x: c / 10, y: d / 10 } };
  }
  private finished(a: Attempt, placement: boolean): void {
    const { host, run } = this;
    const good = a.result === 'hit';
    if (good) host.sound.hit(); else { host.sound.miss(); host.session.rumble(0.3, 0.6, 90); }
    if (!run) return;
    void host.progress.learn(run.match.habits);
    if (placement) return;
    host.record(a);
    const key = this.ghostKey(run.rep - 1);
    const old = host.progress.value.ghosts[key];
    // Only races against the clock have a faster way of winning.
    if (good && !['keep', 'stop'].includes(run.drill.win) && (!old || (a.responseMs ?? Infinity) < old.ms)) void host.progress.update({ ghosts: { ...host.progress.value.ghosts, [key]: { ms: a.responseMs ?? 0, path: this.path.slice(0, 6000) } } });
  }

  private bestScore(id: string): number {
    const by = new Map<string, number>();
    for (const a of this.host.attempts.list) if (a.drillId === id && a.result === 'hit') by.set(a.sessionId, (by.get(a.sessionId) ?? 0) + (a.level ?? 1) * 10);
    return Math.max(0, ...by.values());
  }

  // ---------- views ----------
  private playView(main: HTMLElement): void {
    const { hud, run } = this;
    if (!run) return;
    main.replaceChildren(h('div', { class: 'play' }, h('div', { class: 'field' }, this.field.view.el,
      h('div', { class: 'hud' }, h('p', { class: 'eyebrow' }, run.opts.placement ? `Placement: ${AREA_NAMES[run.drill.area]}` : run.drill.title), hud.big, hud.detail, hud.tactic),
      h('div', { class: 'hud right' }, hud.clock, hud.count, hud.sub),
      h('div', { class: 'hud foot' }, h('button', { click: () => { this.quit(); } }, 'Stop'), h('span', { class: 'row' }, ...run.drill.actionIds.slice(0, 5).flatMap((id) => {
        const a = this.host.store.preset.actions.find((x) => x.id === id);
        return a ? [h('span', { class: 'keyhint' }, a.name, prompt(a.binding))] : moveById.has(id) ? [] : [];
      }))))));
    this.drawn = '';
  }
  private quit(): void { this.leave(); if (this.host.flow) this.host.flow.stop(); else if (this.main) { this.mount(this.main); this.host.redrawn(); } }

  private over(run: DrillRun): void {
    const { host, main } = this;
    this.leave();
    if (!main) return;
    const good = run.done.filter((a) => a.result === 'hit').length;
    if (run.opts.placement) {
      const level = Math.max(1, Math.round(run.done.reduce((n, a) => n + (a.level ?? 1), run.level) / (run.done.length + 1)));
      const last = run.done.at(-1);
      if (last) host.record({ ...last, id: newId(), drillId: PLACEMENT + run.drill.area, result: good ? 'hit' : 'missed', level, note: `${good} of ${run.done.length}`, responseMs: null });
      main.replaceChildren(ended(`${AREA_NAMES[run.drill.area]}: start at level ${level}`, [`${good} of ${run.done.length} good.`], endButtons(host, () => { this.start(run.drill, true); }, () => { this.quit(); })));
      host.redrawn(); return;
    }
    const after = unitReports(host.attempts.list).get(run.drill.id);
    const why = new Map<string, number>();
    for (const a of run.done) if (a.result !== 'hit' && a.note) why.set(a.note, (why.get(a.note) ?? 0) + 1);
    const top = [...why].sort((a, b) => b[1] - a[1])[0];
    const failed = run.state.kind === 'finished' && run.state.failed;
    const lines = [
      failed ? `Set failed: ${MAX_MISSES} misses.` : `${run.score} points.${run.score > this.best && this.best ? ` Old best ${this.best}.` : ''}`,
      top ? `Most common: ${top[0]}, ${top[1]} ${top[1] === 1 ? 'time' : 'times'}.` : 'No misses.',
      after && after.level !== run.level ? (after.level > run.level ? `Up to level ${after.level}. It gets harder now.` : `Back to level ${after.level}.`) : `Staying at level ${run.level}.`,
    ];
    main.replaceChildren(ended(`${good} of ${run.done.length}`, lines, endButtons(host, () => { this.start(run.drill); }, () => { this.quit(); })));
    host.redrawn();
  }

  private list(main: HTMLElement): void {
    const reports = unitReports(this.host.attempts.list);
    const card = (r: DrillReport): HTMLElement => {
      const d = drillById.get(r.id);
      const needs = d?.prerequisites.map((p) => drillById.get(p)?.title ?? p).join(', ');
      return h('li', {}, h('button', { class: `skill card ${r.open ? '' : 'locked'}`, disabled: !r.open, 'data-drill': r.id, click: () => { if (d) this.start(d); } },
        h('span', { class: 'skillname' }, r.title), h('span', { class: 'num' }, r.open ? (r.tries ? `Level ${r.level}, ${Math.round((r.recent ?? 0) * 100)}% lately` : r.level > 1 ? `New, starts at ${r.level}` : 'New') : `3 good reps of ${needs ?? ''} first`),
        h('i', { style: `transform:scaleX(${r.tries ? r.level / 10 : 0})` })));
    };
    const areas = [...new Set(DRILLS.map((d) => d.area))].sort((a, b) => Number(b === 'defending') - Number(a === 'defending'));
    main.replaceChildren(h('div', { class: 'train' }, h('p', { class: 'dim' }, `Sets of 8 or 10. ${MAX_MISSES} misses ends one. Four good in a block of five moves you up a level. The outline that runs with you is your own fastest rep.`),
      h('div', { class: 'areas' }, ...areas.map((a: SkillArea) => h('section', {}, h('h2', {}, AREA_NAMES[a]), h('ul', { class: 'map' }, ...DRILLS.filter((d) => d.area === a).flatMap((d) => { const r = reports.get(d.id); return r ? [card(r)] : []; }))))),
      h('p', { class: 'hint' }, 'In a drill, hold ', glyph('options'), ' to pause.')));
  }
}
