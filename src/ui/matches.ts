import { BOSS_GOALS, bossPlan, GameRun, matchPlan, situationPlan } from '../coach/game-run';
import type { GamePlan } from '../coach/game-run';
import { AREA_NAMES, beaten, unitReports } from '../coach/areas';
import { PLACEMENT } from '../coach/levels';
import { habitNotes } from '../coach/progress';
import { BOSSES } from '../config/bosses';
import { SITUATIONS } from '../config/situations';
import type { Attempt } from '../contracts/attempt';
import type { InputEvent } from '../contracts/input';
import { STYLES } from '../sim/styles';
import type { StyleId } from '../sim/styles';
import { cleanTuning } from '../sim/tuning';
import { h } from './dom';
import { callOut, Field } from './field';
import { endButtons, ended, mmss, newId } from './flow';
import type { PlayHost } from './flow';

/** Matches, bosses and pressure situations: anything with a score and a clock. */
export class MatchScreen {
  readonly field: Field;
  private run: GameRun | null = null;
  private main: HTMLElement | null = null;
  private placement = false;
  private ending = 0;
  private setup: { style: StyleId; players: 5 | 7 | 11; level: number; minutes: number } = { style: 'balanced', players: 5, level: 3, minutes: 4 };
  private hud = { big: h('p', { class: 'big call', 'aria-live': 'polite' }), detail: h('p', { class: 'detail' }), score: h('p', { class: 'num big clocktext' }), clock: h('p', { class: 'num tally' }), sub: h('p', {}), tactic: h('p', { class: 'detail tactic' }) };

  constructor(private readonly host: PlayHost) { this.field = new Field(host.session, host.sound); }
  get playing(): boolean { return this.run !== null; }
  leave(): void { this.run = null; this.field.close(); }
  mount(main: HTMLElement): void { this.main = main; if (this.run) this.view(this.run); else this.menu(main); }
  onEvent(e: InputEvent): void { this.field.onEvent(e); }
  onSample(t: number): void { this.field.onSample(t); }

  situation(id: string, placement = false): void {
    const s = SITUATIONS.find((x) => x.id === id);
    if (s) this.start(situationPlan(s, placement ? 2 : unitReports(this.host.attempts.list).get(id)?.level ?? 1), placement);
  }
  start(plan: GamePlan, placement = false): void {
    const { host } = this;
    this.placement = placement; this.ending = 0;
    const run = new GameRun(plan, { tuning: cleanTuning(host.store.value.tuning), seed: Math.floor(Math.random() * 1e9), known: host.progress.value.habits });
    this.run = run;
    this.field.view.side = host.store.value.camera === 'side';
    host.leaveMenus();
    this.field.open(run, (e) => { const c = callOut(e, host.nameOf); if (c) this.say(c[0], c[1]); });
    this.say(plan.title, plan.brief);
    if (this.main) this.view(run);
  }
  private say(a: string, b: string): void { this.hud.big.textContent = a; this.hud.detail.textContent = b; }

  frame(paused: boolean): void {
    const { run, hud } = this;
    if (!run) return;
    this.field.frame(paused);
    const m = run.match;
    const t = this.field.tactics;
    const last = t.last && performance.now() - t.last.t < 1800 ? t.last.tactic : null;
    hud.tactic.textContent = t.open ? t.choices.map((c) => `${c.keys[1]}: ${c.name}`).join('   ') : last ? `${last.name}. ${last.what}` : '';
    hud.score.textContent = `${m.score[0]} - ${m.score[1]}`;
    hud.clock.textContent = mmss(run.leftS);
    if (run.plan.boss) {
      const hurt = run.hurt && m.now - run.hurt.at < 2500 ? run.hurt.text : '';
      hud.sub.textContent = `${run.plan.boss.name} ${'●'.repeat(Math.max(0, run.health))}${'○'.repeat(run.plan.boss.health - Math.max(0, run.health))} ${hurt}`;
    }
    if (!run.result) return;
    if (!this.ending) { this.ending = performance.now(); this.say(run.result.note, ''); if (run.result.good) this.host.sound.goal(); else this.host.sound.miss(); }
    if (performance.now() - this.ending > 1600) this.over(run, run.result);
  }

  private view(run: GameRun): void {
    const { hud } = this;
    this.main?.replaceChildren(h('div', { class: 'play' }, h('div', { class: 'field' }, this.field.view.el,
      h('div', { class: 'hud' }, hud.big, hud.detail, hud.tactic), h('div', { class: 'hud right' }, hud.score, hud.clock, run.plan.boss ? hud.sub : null),
      h('div', { class: 'hud foot' }, h('button', { click: () => { this.quit(); } }, 'Stop'), h('span', { class: 'dim' }, `${STYLES[run.plan.style].name}, level ${run.plan.level}`)))));
  }
  private quit(): void {
    this.leave();
    if (this.host.flow) this.host.flow.stop(); else if (this.main) { this.menu(this.main); this.host.redrawn(); }
  }

  private over(run: GameRun, result: { good: boolean; note: string }): void {
    const { host, main } = this;
    const { plan, stats: s, match: m } = run;
    this.leave();
    void host.progress.learn(m.habits);
    const line = `${result.note}, ${m.score[0]}-${m.score[1]}`;
    const a: Attempt = { v: 1, id: newId(), sessionId: newId(), at: Date.now(), drillId: this.placement ? PLACEMENT + plan.area : plan.id, area: plan.area, requestedActionId: null, performedActionId: null, result: result.good ? 'hit' : 'missed', responseMs: null, power: null, targetPower: null, targetMs: null,
      level: this.placement ? (result.good ? 3 : 1) : plan.level, note: line, hinted: false, nearMiss: null, inputs: [] };
    host.record(a);
    if (!main) return;
    const total = s.tackles.won + s.tackles.lost;
    const lines = [`${m.score[0]}-${m.score[1]}. ${run.possession}% of the ball, ${s.shots[0]} shots to ${s.shots[1]}, ${s.passes[0]} passes.`, total ? `${s.tackles.won} of ${total} tackles won.` : 'You did not try a tackle.', ...habitNotes(host.progress.value.habits, host.nameOf).slice(0, 1)];
    if (plan.boss && !result.good) lines.push(`What hurts it: ${plan.boss.tip}`);
    if (plan.situation && !this.placement) lines.push(`Now level ${unitReports(host.attempts.list).get(plan.id)?.level ?? plan.level}.`);
    const { placement } = this;
    main.replaceChildren(ended(result.note, lines, endButtons(host, () => { this.start(plan, placement); }, () => { this.quit(); })));
    host.redrawn();
  }

  private menu(main: HTMLElement): void {
    const { host, setup } = this;
    const down = beaten(host.attempts.list);
    const units = unitReports(host.attempts.list);
    const pick = <T extends string | number>(label: string, value: T, all: readonly [T, string][], set: (v: T) => void): HTMLElement => {
      const sel = h('select', { 'aria-label': label, change: () => { const x = all.find(([v]) => String(v) === sel.value); if (x) { set(x[0]); this.menu(main); [...main.querySelectorAll('select')].find((y) => y.getAttribute('aria-label') === label)?.focus(); } } }, ...all.map(([v, n]) => h('option', { value: v, selected: v === value }, n)));
      return h('label', { class: 'pick' }, h('span', {}, label), sel);
    };
    const games = host.attempts.list.filter((a) => a.drillId === `match:${setup.style}`);
    const won = games.filter((a) => a.result === 'hit').length;
    main.replaceChildren(h('div', { class: 'train' },
      h('section', { class: 'side wide' }, h('h2', {}, 'Match'), h('div', { class: 'row' },
        pick('Opponent', setup.style, Object.values(STYLES).map((s) => [s.id, s.name] as [StyleId, string]), (v) => { setup.style = v; }),
        pick('Players', setup.players, [[5, '5 a side'], [7, '7 a side'], [11, '11 a side']], (v) => { setup.players = v; }),
        pick('Level', setup.level, Array.from({ length: 10 }, (_, i) => [i + 1, String(i + 1)] as [number, string]), (v) => { setup.level = v; }),
        pick('Minutes', setup.minutes, [2, 4, 6, 10].map((v) => [v, String(v)] as [number, string]), (v) => { setup.minutes = v; }),
        h('button', { class: 'primary', click: () => { this.start(matchPlan(setup.style, setup.players, setup.level, setup.minutes)); } }, 'Kick off')),
      h('p', { class: 'dim' }, `${STYLES[setup.style].plan} ${games.length ? `You won ${won} of ${games.length} against this.` : ''}`)),
      h('section', {}, h('h2', {}, `Boss gauntlet: ${down.size} of ${BOSSES.length} beaten`), h('ul', { class: 'map bosses' }, ...BOSSES.map((b, i) => {
        const open = i === 0 || down.has(b.id) || down.has(BOSSES[i - 1]?.id ?? '');
        return h('li', {}, h('button', { class: `skill card ${down.has(b.id) ? 'automatic' : open ? '' : 'locked'}`, disabled: !open, 'data-boss': b.id, click: () => { this.start(bossPlan(b)); } },
          h('span', { class: 'skillname' }, b.name), h('span', { class: 'num' }, down.has(b.id) ? 'Beaten' : open ? `${b.brag} ${b.tip}` : `Beat ${BOSSES[i - 1]?.name ?? ''} first`), h('span', { class: 'num' }, AREA_NAMES[b.area])));
      })), h('p', { class: 'dim' }, `Each one falls to a single skill. It wins with ${BOSS_GOALS} goals or when time runs out.`)),
      h('section', {}, h('h2', {}, 'Pressure situations'), h('ul', { class: 'map bosses' }, ...SITUATIONS.map((s) => h('li', {}, h('button', { class: 'skill card', 'data-situation': s.id, click: () => { this.situation(s.id); } },
        h('span', { class: 'skillname' }, s.title), h('span', { class: 'num' }, s.brief), h('span', { class: 'num' }, `Level ${units.get(s.id)?.level ?? 1}`))))))));
  }
}
