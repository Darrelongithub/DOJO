import type { Attempt } from '../contracts/attempt';
import { BUTTONS } from '../contracts/input';
import type { ActionDef, Button, Context, InputEvent } from '../contracts/input';
import { CALM, Forge } from '../coach/forge';
import type { Question } from '../coach/forge';
import { CHAIN, chainLevel, chainTarget, FINISH, pickFinish, LIVES, MIN_READY, pickChain, PRESSURE, pressureBest, pressureLimit, pressureNote } from '../coach/overload';
import { buildLibrary, buildMoves, buildSkills, hintDelay, isCorrect, isReady, notes, pickSkill, reportAll, weights } from '../coach/mastery';
import type { Report } from '../coach/mastery';
import { powerBias, PowerLab, powerLevel } from '../coach/power';
import { LIBRARY, libraryById, STILL, twins } from '../config/library';
import type { LibraryMove } from '../config/library';
import { MOVES, moveById } from '../config/moves';
import type { Facing, Tier } from '../config/moves';
import { LibraryReader } from '../input/library';
import { cleanTuning } from '../sim/tuning';
import { h } from './dom';
import { movePrompt, prompt } from './glyphs';
import { endButtons } from './flow';
import type { PlayHost } from './flow';

type Mode = 'home' | 'library' | 'forge' | 'power';
type Drill = 'combos' | 'chains' | 'pressure' | 'finish' | 'library' | Tier;
type Side = Context | 'moves';
const SIDES: Record<Side, string> = { attack: 'Attacking', defend: 'Defending', moves: 'Skills' };
type Shelf = 'new' | LibraryMove['stars'];
const SHELVES: readonly [Shelf, string][] = [[1, '1★'], [2, '2★'], [3, '3★'], [4, '4★'], [5, '5★'], [0, 'Juggling'], ['new', 'New']];
const onShelf = (m: LibraryMove, s: Shelf): boolean => (s === 'new' ? m.since !== null : m.stars === s);
const starText = (m: LibraryMove): string => (m.stars ? `${m.stars}★` : 'juggling');
const FACING: Record<Facing, string> = { up: 'You are running up the screen', right: 'You are running right', left: 'You are running left' };
const WHY = {
  'late-modifier': (ms: number) => `The modifier came ${ms} ms late. Hold it first.`,
  'early-release': () => 'You let the modifier go before the button.',
  'slow-sequence': (ms: number) => `Second press ${ms} ms too slow.`,
  'no-direction': () => 'You forgot the left stick.',
};
const anyWay = (): Facing => (['right', 'left', 'up'] as const)[Math.floor(Math.random() * 3)] ?? 'up';
const id = (): string => crypto.randomUUID();
const wallClock = (): number => Date.now();

export class TrainScreen {
  private mode: Mode = 'home';
  private chosen: Side | null = null;
  private readonly reader = new LibraryReader();
  private reading: Question | null = null;
  private tip = '';
  private drill: Drill = 'combos';
  /** What the library is showing, and which of its moves are being drilled. */
  private shelf: Shelf = 2;
  private picks: string[] = [];
  /** Targets when the set began, to show what moved. */
  private before = new Map<string, number>();
  private main: HTMLElement | null = null;
  private drawn = '';
  private paint: ((t: number) => void) | null = null;
  private readonly forge: Forge;
  private readonly power: PowerLab;

  constructor(private readonly host: PlayHost) {
    const record = (a: Attempt): void => {
      const good = isCorrect(a);
      if (good) host.sound.hit(); else { host.sound.miss(); host.session.rumble(0.3, 0.6, 90); }
      host.record(a);
    };
    this.forge = new Forge({
      record, id, wallClock,
      next: (last) => this.question(last),
    });
    this.power = new PowerLab({ record, id, wallClock, history: () => host.attempts.list, random: Math.random });
  }

  mount(main: HTMLElement): void {
    this.main = main; this.drawn = '';
    ({ home: () => { this.home(main); }, library: () => { this.library(main); }, forge: () => { this.forgeView(main); }, power: () => { this.powerView(main); } })[this.mode]();
  }

  get playing(): boolean { return this.mode === 'forge' || this.mode === 'power'; }
  /** Straight into one drill, from a training plan. */
  begin(main: HTMLElement, side: Side, drill: Drill): void { this.main = main; this.chosen = side; this.go('forge', drill); }

  /** Back to the overview. Finished reps are already saved. */
  leave(): void { this.forge.stop(); this.power.stop(); this.mode = 'home'; this.paint = null; }

  onEvent(e: InputEvent): void {
    // Skill moves are judged from the stick path instead; the plain inputs are still logged.
    const s = this.forge.state;
    const kicking = s.kind === 'ask' && s.step > 0;
    if (this.mode === 'forge' && (this.side !== 'moves' || kicking || e.type === 'press' || e.type === 'release' || e.type === 'stickPush')) this.forge.onEvent(e);
    if (this.mode === 'power') this.power.onEvent(e);
  }

  /** Every pad sample, not every drawn frame: a flick can be over in 40 ms. */
  onSample(t: number): void {
    const s = this.forge.state;
    if (this.mode !== 'forge' || this.side !== 'moves' || s.kind !== 'ask' || s.shownAt === null || s.step > 0) return;
    const move = libraryById.get(s.q.steps[0]?.action.id ?? '');
    if (!move) return;
    if (this.reading !== s.q) { this.reading = s.q; this.tip = ''; this.reader.begin(move, s.q.facing ?? 'up'); }
    const { engine } = this.host.session;
    const held = new Set<Button>(BUTTONS.filter((_, i) => (engine.values[i] ?? 0) >= 0.25));
    const out = this.reader.step(t, engine.left, engine.right, held);
    if (!out) return;
    if (!out.ok) this.tip = out.tip;
    this.forge.answer(t, out.ok, out.ok ? move.id : out.performed);
  }

  frame(paused: boolean): void {
    if (paused) return;
    const t = performance.now();
    const engine = this.host.session.engine;
    const neutral = engine.values.every((v) => v < 0.15) && !engine.left.x && !engine.left.y && !engine.right.x && !engine.right.y;
    // You can keep running forward between skill moves, as you would in a match.
    const ready = this.side === 'moves' ? !engine.right.x && !engine.right.y && engine.values.every((v, i) => v < 0.15 || BUTTONS[i] === 'r2') : neutral;
    if (this.mode === 'forge') this.forge.frame(t, ready);
    if (this.mode === 'power') this.power.frame(t, neutral);
    this.paint?.(t);
  }

  private reports(): Map<string, Report> { return reportAll(buildSkills(this.host.store.preset, this.host.store.value.targetMs), this.host.attempts.list, Date.now()); }
  private actions(): ActionDef[] { return this.host.store.preset.actions.filter((a) => a.context === this.side); }
  private get side(): Side { return this.chosen ?? 'attack'; }
  private moveReports(tier?: Tier): Map<string, Report> {
    return reportAll(buildMoves(MOVES.filter((m) => !tier || m.tier === tier), this.host.store.value.targetMs), this.host.attempts.list, Date.now());
  }

  private libraryReports(ids?: readonly string[]): Map<string, Report> {
    return reportAll(buildLibrary(LIBRARY.filter((m) => !ids || ids.includes(m.id)), this.host.store.value.targetMs), this.host.attempts.list, Date.now());
  }

  private question(last: string | null): Question | null {
    const moves = this.side === 'moves';
    const reports = this.drill === 'library' ? this.libraryReports(this.picks) : moves ? this.moveReports(this.drill === 'spicy' || this.drill === 'essential' ? this.drill : undefined) : this.reports();
    const context: Context = this.side === 'defend' ? 'defend' : 'attack';
    if (this.drill === 'chains') {
      const level = chainLevel(this.host.attempts.list);
      const chain = pickChain(reports, context, level.length, last, Math.random);
      if (!chain) return null;
      const targetMs = chainTarget(chain, level.stretch);
      return { steps: chain.map((r) => r.skill), hintDelay: null, targetMs, limitMs: Math.max(4000, targetMs * 2) };
    }
    if (this.drill === 'finish') {
      const pair = pickFinish(reports, this.reports(), last, Math.random);
      if (!pair) return null;
      const targetMs = chainTarget(pair, chainLevel(this.host.attempts.list, FINISH).stretch);
      return { steps: pair.map((r) => r.skill), hintDelay: null, targetMs, limitMs: Math.max(4000, targetMs * 2), facing: anyWay() };
    }
    const w = weights(reports, context);
    if (this.drill === 'pressure') for (const [key, r] of reports) if (r.skill.action.context === context) w.set(key, isReady(r) ? Math.max(1, w.get(key) ?? 0) : 0);
    const pick = pickSkill(w, last, Math.random);
    const r = pick === null ? undefined : reports.get(pick);
    if (!r) return null;
    // Once you know a move, you get it running sideways too, where every stick direction turns with you.
    const facing: Facing = moves && isReady(r) ? anyWay() : 'up';
    if (this.drill === 'pressure') { const ms = pressureLimit(r, this.forge.survived); return { steps: [r.skill], hintDelay: null, targetMs: ms, limitMs: ms, facing }; }
    return { steps: [r.skill], hintDelay: hintDelay(this.host.attempts.list, r.skill.action.id), targetMs: r.paceMs, limitMs: 4000, facing };
  }

  private go(mode: 'forge' | 'power', drill: Drill = 'combos'): void {
    if (!this.main) return;
    this.drill = drill;
    this.host.session.setContext(mode === 'forge' && this.side === 'defend' ? 'defend' : 'attack');
    this.host.leaveMenus();
    this.mode = mode;
    const t = performance.now();
    if (mode === 'forge') {
      this.before = new Map([...(drill === 'library' ? this.libraryReports(this.picks) : this.side === 'moves' ? this.moveReports() : this.reports())].map(([key, r]) => [key, r.paceMs]));
      const area = this.side === 'moves' ? { area: 'dribbling' as const } : {};
      this.forge.start(t, this.side === 'moves' ? (drill === 'finish' ? this.host.store.preset.actions.filter((a) => a.context === 'attack') : []) : this.actions(), drill === 'pressure' ? { drill: PRESSURE, total: Infinity, lives: LIVES, neutralMs: 60, goodMs: 180, badMs: 1100, ...area }
        : drill === 'finish' ? { ...CALM, drill: FINISH, total: 12, goodMs: 800, ...area }
        : drill === 'chains' ? { ...CALM, drill: CHAIN, total: 12, goodMs: 800 } : { ...CALM, ...area, ...(drill === 'library' && this.picks.length === 1 ? { total: 10 } : {}) });
    } else this.power.start(t, this.host.store.preset.actions.filter((a) => a.context === 'attack'), cleanTuning(this.host.store.value.tuning).fullPowerMs);
    this.mount(this.main);
  }
  private quit(): void {
    const back = this.mode === 'forge' && this.drill === 'library';
    this.leave();
    if (this.host.flow) { this.host.flow.stop(); return; }
    if (back) this.mode = 'library';
    if (this.main) this.mount(this.main); this.host.redrawn();
  }

  // ---------- overview ----------
  private home(main: HTMLElement): void {
    this.paint = null;
    const reports = this.reports();
    const moves = this.moveReports();
    const all = new Map([...reports, ...moves]);
    const cracked = pressureNote(this.host.attempts.list, all, this.host.nameOf);
    const advice = [...(cracked ? [cracked] : []), ...notes(all, this.host.nameOf)].slice(0, 3);
    const bias = powerBias(this.host.attempts.list);
    const lines = advice.map((n) => h('li', {}, n.text));
    if (bias && Math.abs(bias.bias) >= 0.05 && lines.length < 3) {
      lines.push(h('li', {}, `Power: over your last ${bias.n} tries you were ${Math.round(Math.abs(bias.bias) * 100)}% too ${bias.bias > 0 ? 'hard' : 'soft'} on average.`));
    }
    const total = (c: Context): number => [...weights(reports, c).values()].reduce((a, b) => a + b, 0);
    // Whichever side needs more work leads, so defending does not quietly get skipped.
    this.chosen ??= total('defend') > total('attack') ? 'defend' : 'attack';
    const side = this.chosen;
    const ready = [...(side === 'moves' ? moves : reports).values()].filter((r) => (side === 'moves' || r.skill.action.context === side) && isReady(r)).length;
    const open = ready >= MIN_READY;
    const chain = chainLevel(this.host.attempts.list);
    const best = pressureBest(this.host.attempts.list, side);
    const pickSide = (c: Side): HTMLElement => h('button', { 'aria-pressed': c === side ? 'true' : 'false', click: () => { this.chosen = c; this.home(main); this.host.redrawn(); } }, SIDES[c]);
    const level = powerLevel(this.host.attempts.list);
    const barText = { shown: 'with the bar', half: 'bar fades halfway', hidden: 'no bar' }[level.bar];

    const cell = (r: Report): HTMLElement => {
      const a = r.skill.action;
      const pct = r.accuracy === null ? '' : `${Math.round(r.accuracy * 100)}%`;
      const label = r.state === 'locked' ? `After ${r.skill.needs.map(this.host.nameOf).join(', ')}` : r.tries ? `${pct}${r.medianMs === null ? '' : `, ${Math.round(r.medianMs)} ms, aim ${r.paceMs}`}` : 'New';
      return h('li', { class: `skill ${r.state}` }, h('span', { class: 'skillname' }, a.name, moveById.has(a.id) ? h('span', { class: 'stars', 'aria-label': `${moveById.get(a.id)?.stars ?? 0} star players` }, ` ${moveById.get(a.id)?.stars ?? 0}★`) : null), h('span', { class: 'num' }, label), h('i', { style: `transform:scaleX(${Math.min(1, r.tries / 20) * (r.accuracy ?? 0)})` }));
    };
    const map = (name: string, mine: Report[]): HTMLElement => {
      const done = mine.filter((r) => r.state === 'solid' || r.state === 'automatic').length;
      return h('section', {}, h('h2', {}, `${name}: ${done} of ${mine.length} solid`), h('ul', { class: 'map' }, ...mine.map(cell)));
    };
    main.replaceChildren(h('div', { class: 'train' },
      h('section', { class: 'today' },
        h('div', { class: 'coach' }, h('h2', {}, 'Work on this'),
          lines.length ? h('ol', {}, ...lines) : h('p', { class: 'dim' }, this.host.attempts.list.length ? 'Nothing stands out yet. Keep doing sets.' : 'Not enough data. Do a set of combos and I will tell you what is slowing you down.')),
        h('div', { class: 'starts' },
          h('div', { class: 'switch', role: 'group', 'aria-label': 'What to train' }, pickSide('attack'), pickSide('defend'), pickSide('moves')),
          ...(side === 'moves' ? [
            h('button', { class: 'primary', click: () => { this.go('forge', 'essential'); } }, 'Essentials'),
            h('button', { class: 'second', click: () => { this.go('forge', 'spicy'); } }, 'Feeling spicy'),
            h('button', { class: 'second', click: () => { this.mode = 'library'; this.mount(main); this.host.redrawn(); } }, `All ${LIBRARY.length} moves`),
            h('button', { class: 'second', disabled: ready < 2, click: () => { this.go('forge', 'finish'); } }, `Skill, then finish, level ${chainLevel(this.host.attempts.list, FINISH).level}`),
          ] : [
            h('button', { class: 'primary', click: () => { this.go('forge'); } }, 'Combos'),
            h('button', { class: 'second', disabled: !open, click: () => { this.go('forge', 'chains'); } }, `Chains, level ${chain.level}`),
          ]),
          h('button', { class: 'second', disabled: !open, click: () => { this.go('forge', 'pressure'); } }, best ? `Pressure, best ${best}` : 'Pressure'),
          open ? null : h('p', { class: 'dim' }, side === 'moves' ? `Skill, then finish opens with 2 moves that are 80% right over 10 tries, Pressure with ${MIN_READY}. You have ${ready}.` : `Chains and pressure open once ${MIN_READY} moves are 80% right over 10 tries. You have ${ready}.`),
          side === 'attack' ? h('button', { class: 'second', click: () => { this.go('power'); } }, `Power by feel, ${barText}`) : null)),
      side === 'moves'
        ? h('div', { class: 'maps even' }, map('Essentials', [...moves.values()].filter((r) => moveById.get(r.skill.action.id)?.tier === 'essential')), map('Spicy', [...moves.values()].filter((r) => moveById.get(r.skill.action.id)?.tier === 'spicy')))
        : h('div', { class: 'maps' }, map('Attacking', [...reports.values()].filter((r) => r.skill.action.context === 'attack')), map('Defending', [...reports.values()].filter((r) => r.skill.action.context === 'defend'))),
      side === 'moves' ? h('p', { class: 'dim' }, 'Community-verified: read from launch photos of FC 27’s own skill moves list and compared with four guides. Confirm any move in that list in the game. Stars are what your player needs. Learn a move running up the screen first; then it comes running left and right, where the stick turns with you.') : null,
      h('p', { class: 'dim' }, 'Solid means 18 of your last 20 right, without a hint, under the target time. Automatic means it still held up days later. Aim is your own target: beat it and it drops.')));
  }

  // ---------- every move ----------
  private library(main: HTMLElement): void {
    this.paint = null;
    const reports = this.libraryReports();
    const show = LIBRARY.filter((m) => onShelf(m, this.shelf));
    const drill = (ids: string[]): void => { this.picks = ids; this.go('forge', 'library'); };
    const tag = (text: string, kind = ''): HTMLElement => h('span', { class: `tag ${kind}` }, text);
    const row = (m: LibraryMove): HTMLElement => {
      const r = reports.get(m.id);
      const same = twins(m);
      const tier = moveById.get(m.id)?.tier;
      const done = r?.tries ? `${Math.round((r.accuracy ?? 0) * 100)}% of ${Math.min(20, r.tries)}${r.state === 'learning' ? '' : `, ${r.state}`}` : '';
      const small = [m.when, m.doubt ? `Unconfirmed. ${m.doubt}` : '', m.differs ? `${m.differs} DOJO follows the game’s list.` : '', same.length ? `Same input as ${same.map((x) => `${x.name} (${starText(x)})`).join(', ')}.` : ''].filter(Boolean).join(' ');
      return h('li', { class: 'entry' },
        h('div', { class: 'title' }, h('b', {}, m.name), this.shelf === 'new' ? h('span', { class: 'stars' }, starText(m)) : null,
          m.since === 27 ? tag('New in 27', 'fresh') : m.since === 'late' ? tag('After FC 26 launch') : null, m.doubt ? tag('Unconfirmed', 'doubt') : null,
          tier ? tag(tier === 'essential' ? 'Essential' : 'Spicy') : null, done ? h('span', { class: 'dim num' }, done) : null),
        movePrompt(m, 'up'),
        small ? h('p', { class: 'dim' }, small) : null,
        h('button', { 'aria-label': `Drill ${m.name}`, click: () => { drill([m.id]); } }, 'Drill'));
    };
    const pick = ([id, name]: readonly [Shelf, string]): HTMLElement => h('button', { 'aria-pressed': id === this.shelf ? 'true' : 'false', click: () => {
      this.shelf = id; this.library(main); this.host.redrawn();
      main.querySelector<HTMLElement>('.shelves [aria-pressed=true]')?.focus();
    } }, name);
    main.replaceChildren(h('div', { class: 'library' },
      h('div', { class: 'shelves' },
        h('button', { click: () => { this.mode = 'home'; this.mount(main); this.host.redrawn(); } }, 'Back'),
        h('div', { class: 'switch', role: 'group', 'aria-label': 'Which moves' }, ...SHELVES.map(pick)),
        h('button', { class: 'primary', click: () => { drill(show.map((m) => m.id)); } }, `Drill all ${show.length}`)),
      h('p', { class: 'dim' }, this.shelf === 'new'
        ? 'Every source agrees on four new moves in FC 27. The rest were not on FC 26’s launch list; guides disagree on whether FC 27 or an update to FC 26 brought them.'
        : this.shelf === 0 ? 'Tricks for a ball already in the air. Start with Ball juggle, standing still.' : `For players with ${this.shelf} or more skill stars. Community-verified: confirm a move in FC 27’s own skill moves list.`),
      h('ul', { class: 'entries' }, ...show.map(row))));
  }

  private summary(title: string, done: Attempt[], lines: string[], again: () => void): HTMLElement {
    return h('div', { class: 'react' }, h('p', { class: 'big' }, title),
      ...lines.map((l) => h('p', {}, l)),
      done.length ? h('p', { class: 'dim' }, `${this.host.attempts.list.length} reps logged in total.`) : null,
      endButtons(this.host, again, () => { this.quit(); }));
  }

  // ---------- combos, chains, pressure ----------
  private forgeView(main: HTMLElement): void {
    const pressure = this.drill === 'pressure';
    const count = h('p', { class: 'dim num' });
    const ask = h('p', { class: 'big ask', 'aria-live': 'assertive' });
    const facing = h('p', { class: 'facing' });
    const when = h('p', { class: 'dim' });
    const moves = this.side === 'moves';
    const how = h('div', { class: 'how' });
    const fill = h('i');
    const clock = pressure ? h('div', { class: 'gauge clock' }, fill) : null;
    const verdict = h('p', { class: 'verdict', role: 'status' });
    const stage = h('div', { class: this.drill === 'chains' ? 'react chain' : this.drill === 'finish' ? 'react moves chain' : this.side === 'moves' ? 'react moves' : 'react' }, count, moves ? facing : null, ask, how, moves && !pressure ? when : null, clock, verdict, h('button', { click: () => { this.quit(); } }, 'Stop'));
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
      if (s.kind === 'gap') { ask.textContent = 'Hands ready'; count.textContent = pressure ? `${LIVES} lives. The clock gets shorter.` : SIDES[this.side]; }
      if (s.kind === 'ask' || s.kind === 'verdict') {
        ask.replaceChildren(...s.q.steps.flatMap((x, i) => [...(i ? [h('span', { class: 'then' }, 'then')] : []), h('span', { class: i < step ? 'did' : '' }, x.action.name)]));
        // Under pressure the answer only appears after a mistake, or it would flash past.
        const show = hint && !(pressure && s.kind === 'verdict' && isCorrect(s.attempt));
        const move = libraryById.get(s.q.steps[0]?.action.id ?? '');
        const way = s.q.facing ?? 'up';
        how.replaceChildren(...(!show ? [] : move ? [movePrompt(move, way), ...s.q.steps.slice(1).map((x) => prompt(x.action.binding))] : s.q.steps.map((x) => prompt(x.action.binding))));
        when.textContent = show && move ? move.when : '';
        facing.replaceChildren(h('span', { class: `runner ${way}`, 'aria-hidden': 'true' }, '↑'), ` ${move && (move.stars === 0 || move.when === STILL) ? FACING[way].replace('running', 'facing') : FACING[way]}`);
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
    if (this.drill === 'finish') lines.push(`Skill, then finish is at level ${chainLevel(this.host.attempts.list, FINISH).level}.`);
    else if (this.drill !== 'chains') {
      const moved = [...(this.drill === 'library' ? this.libraryReports(this.picks) : this.side === 'moves' ? this.moveReports() : this.reports())].flatMap(([key, r]) => {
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
    const at = this.forge.state;
    if (a.result === 'wrong' && this.side === 'moves' && at.kind === 'verdict' && at.step === 0) return `${a.performedActionId ? `That was ${this.host.nameOf(a.performedActionId)}. ` : ''}${this.tip}`;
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
