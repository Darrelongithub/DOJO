import type { SettingsStore } from '../config/settings';
import type { InputEvent } from '../contracts/input';
import type { InputSession } from '../input/session';
import { cleanTuning, DEFAULTS, PARAMS } from '../sim/tuning';
import type { Tuning } from '../sim/tuning';
import { GOAL } from '../sim/ball';
import { KICKS } from '../sim/kicks';
import { DT, World } from '../sim/world';
import type { WorldEvent } from '../sim/world';
import { h } from './dom';
import { glyph } from './glyphs';
import { PitchView, poseOf } from './pitchview';
import { Sound } from './sound';

/** Actions that mean something on an empty pitch. The rest need team-mates or opponents. */
const HELD = new Set(['sprint', 'controlled-sprint', 'shield', 'strafe-dribble', 'stop-ball']);

export interface PitchHost { store: SettingsStore; session: InputSession; save: (tuning: Record<string, number>) => void; toast: (t: string) => void; nameOf: (id: string) => string; redrawn: () => void }

export class PitchScreen {
  readonly world: World;
  private readonly view = new PitchView();
  private readonly sound = new Sound();
  private was;
  private owed = 0;
  private last = performance.now();
  private freeze = 0;
  private goals = 0;
  private shots = 0;
  private tuneOpen = false;
  private readonly call = h('p', { class: 'big call', 'aria-live': 'polite' });
  private readonly detail = h('p', { class: 'detail' });
  private readonly tally = h('p', { class: 'num tally' });
  private readonly soundNote = h('p', {}, 'Click or press a key once for sound');

  constructor(private readonly host: PitchHost) {
    this.world = new World(cleanTuning(host.store.value.tuning));
    this.was = poseOf(this.world);
    const unlock = (): void => { this.sound.unlock(); };
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
  }

  mount(main: HTMLElement): void {
    this.last = performance.now(); this.owed = 0;
    this.world.letGo();
    const tune = h('button', { 'aria-expanded': this.tuneOpen ? 'true' : 'false', click: () => { this.tuneOpen = !this.tuneOpen; this.mount(main); this.host.redrawn(); } }, this.tuneOpen ? 'Close tuning' : 'Tune the feel');
    main.replaceChildren(h('div', { class: this.tuneOpen ? 'play tuning' : 'play' },
      h('div', { class: 'field' }, this.view.el,
        h('div', { class: 'hud' }, this.call, this.detail),
        h('div', { class: 'hud right' }, this.tally),
        h('div', { class: 'hud foot' }, tune, h('span', { class: 'keyhint' }, glyph('up'), 'new ball', glyph('down'), 'start again'), this.soundNote)),
      this.tuneOpen ? this.panel(main) : null));
    this.drawTally();
  }

  onEvent(e: InputEvent): void {
    if (e.type === 'press' && e.button === 'up') this.world.newBall();
    else if (e.type === 'press' && e.button === 'down') { this.world.restart(); this.goals = 0; this.shots = 0; this.say('', ''); this.drawTally(); }
    else if (e.type === 'actionStart' && (KICKS[e.actionId] || HELD.has(e.actionId) || e.supersedes !== undefined)) {
      this.world.command({ type: 'start', seq: e.seq, actionId: e.actionId, ...(e.supersedes === undefined ? {} : { supersedes: e.supersedes }) });
    } else if (e.type === 'actionEnd') this.world.command({ type: 'end', seq: e.seq, holdMs: e.holdMs, cancelled: e.cancelled });
    else if (e.type === 'nearMiss' && KICKS[e.wanted]) {
      const why = { 'late-modifier': 'modifier too late', 'early-release': 'modifier let go too early', 'slow-sequence': 'second press too slow', 'no-direction': 'needs a direction' }[e.reason];
      this.detail.textContent = `Almost ${this.host.nameOf(e.wanted)}: ${why}`;
    }
  }

  frame(paused: boolean): void {
    const now = performance.now();
    // After a stall, slow down rather than fast-forward through what you could not see.
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!paused) {
      const held = Math.min(this.freeze, dt);
      this.freeze -= held;
      this.owed += dt - held;
      while (this.owed >= DT) {
        this.owed -= DT;
        this.was = poseOf(this.world);
        for (const e of this.world.step(this.host.session.engine.left)) this.react(e);
      }
    }
    this.sound.volume = this.world.tuning.volume / 100;
    this.soundNote.hidden = this.sound.ready || this.sound.volume === 0;
    this.view.draw(this.world, this.was, Math.min(1, this.owed / DT), dt);
  }

  private react(e: WorldEvent): void {
    const { sound, view, host } = this;
    const kmh = (v: number): string => `${Math.round(v * 3.6)} km/h`;
    switch (e.type) {
      case 'kick': {
        const shot = KICKS[e.actionId]?.kind === 'shot';
        const heavy = e.actionId === 'power-shot';
        sound.kick(e.power);
        host.session.rumble(0.2 + e.power * 0.6, 0.3, heavy ? 180 : 70);
        if (shot) { this.shots++; this.drawTally(); }
        if (heavy || (shot && e.power > 0.6)) { this.freeze = this.world.tuning.hitStop / 1000; view.shake(heavy ? 1 : 0.4); }
        this.say(host.nameOf(e.actionId), `${Math.round(e.power * 100)}% power, ${kmh(e.speed)}${e.firstTime ? ', first time' : ''}`);
        return;
      }
      case 'goal': {
        this.goals++; this.drawTally();
        sound.goal(); view.ripple(e.speed, e.y, Math.sign(this.world.ball.pos.x)); view.shake(0.8);
        host.session.rumble(1, 0.8, 350);
        const corner = Math.abs(e.y) > GOAL.half - 1 ? (e.z > 1.5 ? 'Top corner' : e.z < 0.6 ? 'Bottom corner' : 'Off the side netting') : 'Goal';
        this.say(corner, `${host.nameOf(e.actionId)}, ${kmh(e.speed)}`);
        return;
      }
      case 'post': sound.post(); view.shake(0.6); host.session.rumble(0.6, 1, 120); this.say('Off the frame', kmh(e.speed)); return;
      case 'out': this.say('Out', 'New ball coming'); return;
      case 'fake': this.say('Fake', ''); sound.touch(true); return;
      case 'tooLate': this.detail.textContent = `${host.nameOf(e.actionId)}: too late, the ball had gone`; return;
      case 'touch': sound.touch(e.hard); if (e.hard) host.session.rumble(0.2, 0.3, 50); return;
      case 'bounce': sound.bounce(e.speed); return;
      case 'board': sound.board(); return;
      case 'newBall': this.was = poseOf(this.world); return;
    }
  }

  private say(big: string, small: string): void { this.call.textContent = big; this.detail.textContent = small; }
  private drawTally(): void { this.tally.textContent = this.shots ? `${this.goals} ${this.goals === 1 ? 'goal' : 'goals'} from ${this.shots} ${this.shots === 1 ? 'shot' : 'shots'}` : ''; }

  private panel(main: HTMLElement): HTMLElement {
    const apply = (t: Tuning): void => { this.world.tuning = t; this.host.save(t); };
    const show = (v: number, step: number, unit: string): string => `${v.toFixed(step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0)}${unit === '×' || unit === '%' ? unit : unit ? ` ${unit}` : ''}`;
    const groups = [...new Set(PARAMS.map((x) => x.group))].map((g) => h('fieldset', {}, h('legend', {}, g), ...PARAMS.filter((x) => x.group === g).map((x) => {
      const key = x.key;
      const id = `tune-${key}`;
      const out = h('output', { class: 'num' });
      const row = h('div', { class: 'param' }, h('label', { for: id }, x.name), out);
      const input = h('input', { id, type: 'range', min: x.min, max: x.max, step: x.step, value: this.world.tuning[key], input: () => { apply({ ...this.world.tuning, [key]: Number(input.value) }); paint(); } });
      const paint = (): void => { out.textContent = show(this.world.tuning[key], x.step, x.unit); row.classList.toggle('changed', Math.abs(this.world.tuning[key] - (DEFAULTS[key] ?? 0)) > 1e-9); };
      row.append(input);
      paint();
      return row;
    })));
    const remount = (): void => { this.mount(main); this.host.redrawn(); };
    const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'visually-hidden', tabindex: -1, 'aria-label': 'Tuning file', change: () => {
      void file.files?.[0]?.text().then((text) => {
        let raw: unknown = null;
        try { raw = JSON.parse(text); } catch { /* handled below */ }
        if (typeof raw !== 'object' || raw === null || !PARAMS.some((x) => Object.hasOwn(raw, x.key))) { this.host.toast('That is not a DOJO tuning file.'); return; }
        apply(cleanTuning(raw)); remount(); this.host.toast('Tuning loaded.');
      });
    } });
    return h('aside', { class: 'panel', 'aria-label': 'Tuning' },
      h('div', { class: 'row' },
        h('button', { click: () => { apply(cleanTuning({})); remount(); this.host.toast('Back to the starting values.'); } }, 'Reset'),
        h('button', { click: () => { download('dojo-tuning.json', this.world.tuning); } }, 'Export'),
        h('button', { click: () => { file.click(); } }, 'Import'), file),
      ...groups);
  }
}

export function download(name: string, data: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => { URL.revokeObjectURL(url); }, 1000);
}
