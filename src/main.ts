import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './style.css';
import { median } from './coach/mastery';
import { AttemptStore } from './coach/store';
import { ProgressStore } from './coach/progress';
import { parseSettings, SettingsStore } from './config/settings';
import type { ActionDef, Context, InputEvent } from './contracts/input';
import { perform, rotateStick } from './input/script';
import { InputSession } from './input/session';
import type { Status } from './input/session';
import { Checklist, checkItems } from './ui/checklist';
import { h } from './ui/dom';
import { BUTTON_NAMES, glyph, prompt } from './ui/glyphs';
import { PadNav } from './ui/nav';
import { PadView } from './ui/padview';
import { download, PitchScreen } from './ui/pitch';
import { CoachScreen } from './ui/coach';
import { DrillScreen } from './ui/drills';
import type { PlayHost } from './ui/flow';
import { insight } from './ui/insight';
import { MatchScreen } from './ui/matches';
import { progressScreen } from './ui/progress';
import { QuizScreen } from './ui/quizzes';
import { RealScreen } from './ui/real';
import { stepName, todayScreen } from './ui/today';
import type { Step, TodayHost } from './ui/today';
import { drillById } from './config/drills';
import type { Attempt } from './contracts/attempt';
import type { SKILL_AREAS } from './contracts/drill';
import { Sound } from './ui/sound';
import { libraryById } from './config/library';
import { TrainScreen } from './ui/train';
import { ReactionTest } from './ui/reaction';
import { openWizard } from './ui/wizard';

interface Backup { dojo?: unknown; settings?: unknown; attempts?: unknown; progress?: unknown }
type Tab = 'today' | 'train' | 'drills' | 'quiz' | 'match' | 'real' | 'coach' | 'progress' | 'pitch' | 'live' | 'checklist' | 'reactions' | 'settings';
const TABS: [Tab, string][] = [['today', 'Today'], ['train', 'Hands'], ['drills', 'Drills'], ['quiz', 'Decide'], ['match', 'Match'], ['real', 'Real game'], ['coach', 'Coach'], ['progress', 'Progress'], ['pitch', 'Pitch'], ['live', 'Pad'], ['settings', 'Settings']];
/** Three screens that share the Pad tab. */
const PAD_TABS: [Tab, string][] = [['live', 'Live view'], ['checklist', 'Checklist'], ['reactions', 'Reactions']];

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing #app');
let storage: Pick<Storage, 'getItem' | 'setItem'>;
try { storage = window.localStorage; } catch { storage = { getItem: () => null, setItem: () => { throw new Error('blocked'); } }; }
const store = new SettingsStore(storage);
const session = new InputSession(store, new URLSearchParams(location.search).get('pad') === 'fake');
const [attempts, progress] = await Promise.all([AttemptStore.open(), ProgressStore.open()]);
const sound = new Sound();
const view = new PadView();
const reaction = new ReactionTest();
let tab: Tab = 'today';
let onFrame: (() => void) | null = null;
let closeWizard: (() => void) | null = null;
let checkDirty = false;
let drift: { until: number; max: number; show: (max: number) => void } | null = null;

const checklist = new Checklist(store.value.checked, () => { save({ checked: [...checklist.done] }); checkDirty = true; });

function save(change: Parameters<SettingsStore['update']>[0]): void {
  if (!store.update(change)) toast('Chrome is blocking storage, so this will be lost on refresh.');
}
function actionById(id: string): ActionDef | undefined { return store.preset.actions.find((a) => a.id === id); }
function nameOf(id: string): string { return actionById(id)?.name ?? libraryById.get(id)?.name ?? id; }

// ---------- frame ----------
const status = h('p', { class: 'status', role: 'status' });
const tabs = h('nav', { 'aria-label': 'Sections' }, ...TABS.map(([id, name]) => h('button', { class: 'tab', 'data-tab': id, click: () => { stopPlay(); show(id); } }, name)));
const padTabs = h('nav', { class: 'subnav', 'aria-label': 'Pad screens', hidden: true }, ...PAD_TABS.map(([id, name]) => h('button', { class: 'tab', 'data-sub': id, click: () => { show(id); } }, name)));
const main = h('main');
const hint = h('p', { class: 'hint' });
const toastEl = h('p', { class: 'toast', role: 'alert', hidden: true });
const gate = h('div', { class: 'overlay gate' });
root.append(h('header', {}, h('h1', {}, 'DOJO'), tabs, padTabs, status), main, h('footer', {}, hint), gate, toastEl);

let toastTimer = 0;
function toast(text: string): void {
  toastEl.textContent = text; toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toastEl.hidden = true; }, 5000);
}

const nav = new PadNav(root, (on) => { document.body.classList.toggle('menus', on); if (on) session.release(); drawHint(); });
function drawHint(): void {
  hint.replaceChildren(...(nav.on
    ? [glyph('up'), glyph('down'), glyph('left'), glyph('right'), ' move ', glyph('cross'), ' select ', glyph('circle'), ' close the menus']
    : ['Hold ', glyph('options'), ' to use the menus with your pad']));
}

// ---------- screens ----------
const pitch = new PitchScreen({ store, session, save: (tuning) => { save({ tuning }); }, toast, nameOf, redrawn: () => { nav.ensureFocus(); } }, sound);
let toldUnsaved = false;
const host: PlayHost = {
  store, session, attempts, progress, sound, nameOf, toast, flow: null, redrawn: () => { nav.ensureFocus(); },
  leaveMenus: () => { if (nav.on) nav.toggle(false); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); },
  record: (a: Attempt) => {
    void attempts.add(a).then(() => {
      if (attempts.saved || toldUnsaved) return;
      toldUnsaved = true;
      toast('Chrome is blocking storage, so this training will not be saved.');
    });
  },
};
const train = new TrainScreen(host);
const drills = new DrillScreen(host);
const quiz = new QuizScreen(host, () => { quizHome(); });
const matches = new MatchScreen(host);
const today: TodayHost = Object.assign(host, { run: runPlan, open: (t: 'real') => { show(t); }, insight: () => insight(host) });
const coachHost = Object.assign(today, { play: (d: Parameters<DrillScreen['start']>[0]) => { endFlow(); show('drills'); drills.start(d); } });
const coach = new CoachScreen(coachHost);
const real = new RealScreen(coachHost);

// ---------- training plans ----------
let plan: { steps: Step[]; at: number; what: string } | null = null;
function endFlow(): void { plan = null; host.flow = null; }
function runPlan(steps: Step[], what: string): void { plan = { steps, at: -1, what }; nextStep(); }
function nextStep(): void {
  if (!plan) return;
  plan.at++;
  const s = plan.steps[plan.at];
  if (!s) { finishPlan(); return; }
  const after = plan.steps[plan.at + 1];
  host.flow = {
    label: after ? `Next: ${stepName(after)}` : 'Finish', next: nextStep,
    stop: () => { const placing = plan?.what === 'placement' && plan.at > 0; endFlow(); if (placing) void progress.update({ placed: true }); show('today'); },
  };
  play(s);
}
/** One drill per area that shows most about it. */
const PLACE: Partial<Record<(typeof SKILL_AREAS)[number], string>> = { 'first-touch': 'touch-gates', passing: 'pass-rondo', dribbling: 'drib-one', finishing: 'fin-box', crossing: 'cross-cutback', defending: 'def-tackle', 'keeper-penalties': 'keep-pens', 'set-pieces': 'set-free' };
function play(s: Step): void {
  switch (s.kind) {
    case 'hands': show('train', true); train.begin(main, s.side, s.drill); return;
    case 'drill': { const d = drillById.get(s.id); show('drills', true); if (d) drills.start(d); return; }
    case 'quiz': show('quiz', true); quiz.start(main, s.quiz); return;
    case 'situation': show('match', true); matches.situation(s.id); return;
    case 'place': {
      if (s.area === 'pad-fluency') { show('train', true); train.begin(main, 'attack', 'combos'); return; }
      if (s.area === 'decisions' || s.area === 'tactics') { show('quiz', true); quiz.start(main, s.area === 'decisions' ? 'decide' : 'tactics', true); return; }
      if (s.area === 'composure') { show('match', true); matches.situation('comp-after', true); return; }
      const d = drillById.get(PLACE[s.area] ?? ''); show('drills', true); if (d) drills.start(d, true);
    }
  }
}
function finishPlan(): void {
  const done = plan;
  endFlow();
  if (done?.what === 'placement') void progress.update({ placed: true });
  show('today');
  toast(done?.what === 'placement' ? 'Placed. Drills now start at your level.' : 'Session done.');
}

function quizHome(): void {
  quiz.leave();
  const i = insight(host);
  const card = (kind: 'decide' | 'tactics', name: string, text: string): HTMLElement => { const a = i.areas.get(kind === 'decide' ? 'decisions' : 'tactics')?.units[0]; return h('section', { class: 'side' }, h('h2', {}, name), h('p', {}, text), h('p', { class: 'dim num' }, a?.tries ? `Level ${a.level}. ${Math.round((a.recent ?? 0) * 100)}% right lately.` : 'Not played yet.'), h('button', { class: 'primary', 'data-quiz': kind, click: () => { quiz.start(main, kind); } }, 'Start')); };
  main.replaceChildren(h('div', { class: 'maps even' }, card('decide', 'What now?', 'The match freezes. Four options, one for each face button, and the clock runs. Then you play it out.'), card('tactics', 'Tactics', 'Set your team with the D-pad, exactly as in the game, and say what beats what.')));
  nav.ensureFocus();
}
function playing(): { onEvent(e: InputEvent): void; onSample(t: number): void } | null { return tab === 'train' ? train : tab === 'drills' ? drills : tab === 'quiz' ? quiz : tab === 'match' ? matches : null; }
const halted = (): boolean => nav.on || !gate.hidden || closeWizard !== null;
function drillsScreen(): void { drills.mount(main); onFrame = () => { drills.frame(halted()); }; }
function quizScreen(): void { quiz.mount(main); onFrame = () => { quiz.frame(halted()); }; }
function matchScreen(): void { matches.mount(main); onFrame = () => { matches.frame(halted()); }; }
function trainScreen(): void { train.mount(main); onFrame = () => { train.frame(halted()); }; }
function pitchScreen(): void {
  if (session.engine.context !== 'attack') session.setContext('attack');
  pitch.mount(main);
  onFrame = () => { pitch.frame(halted()); };
}

const FEED_MAX = 7;
const feed = h('ol', { class: 'feed', 'aria-label': 'What the pad just did' });
const actionName = h('p', { class: 'big' });
const actionHow = h('div', { class: 'how' });
const powerBar = h('div', { class: 'power' }, h('i'));
let lastMove = 0;
let charging: { seq: number; since: number } | null = null;

function resetReadout(): void {
  feed.replaceChildren();
  actionName.textContent = 'Do something';
  actionHow.replaceChildren(h('span', { class: 'dim' }, 'Any pass, shot, tackle or skill flick. It gets named here.'));
  setPower(0); charging = null;
}
function setPower(v: number): void { (powerBar.firstElementChild as HTMLElement).style.transform = `scaleX(${v})`; }
function log(kind: string, text: string, detail = ''): void {
  feed.prepend(h('li', { class: kind }, h('span', {}, text), h('span', { class: 'num' }, detail)));
  while (feed.childElementCount > FEED_MAX) feed.lastElementChild?.remove();
}

const WHY = {
  'late-modifier': (ms: number) => `the modifier came ${ms} ms late`,
  'early-release': (ms: number) => `you let the modifier go ${ms} ms early`,
  'slow-sequence': (ms: number) => `second press was ${ms} ms too slow`,
  'no-direction': () => 'no left stick direction',
};

function readout(e: InputEvent): void {
  switch (e.type) {
    case 'actionStart': {
      const a = actionById(e.actionId);
      if (!a) return;
      const ongoing = a.binding.type === 'state';
      if (!ongoing) lastMove = e.t;
      // Sprint and jockey come and go constantly; do not let them bury the pass or shot you just made.
      if (!ongoing || (!charging && e.t - lastMove > 1200)) {
        actionName.textContent = a.name;
        actionHow.replaceChildren(prompt(a.binding));
        setPower(0);
        charging = a.power ? { seq: e.seq, since: e.t } : null;
      }
      log('action', a.name, e.supersedes === undefined ? '' : 'upgrade');
      return;
    }
    case 'actionEnd': {
      if (charging?.seq === e.seq) { setPower(e.power); charging = null; }
      if (e.power > 0 && !e.cancelled) log('', `${nameOf(e.actionId)} power`, `${Math.round(e.power * 100)}%`);
      return;
    }
    case 'nearMiss': log('miss', `Almost ${nameOf(e.wanted)}: ${WHY[e.reason](Math.round(e.ms))}`); return;
    case 'release': if (!e.cancelled) log('', BUTTON_NAMES[e.button], `${Math.round(e.holdMs)} ms`); return;
    case 'doubleTap': log('', `Double tap ${BUTTON_NAMES[e.button]}`, `${Math.round(e.gapMs)} ms`); return;
    case 'flick': log('', `Flick ${e.dir}`, `${Math.round(e.ms)} ms`); return;
    case 'stickHold': log('', `Stick held ${e.dir}`); return;
    case 'rotate': log('', `Rotate ${e.clockwise ? 'clockwise' : 'anticlockwise'}`, `${e.degrees}°`); return;
    default: return;
  }
}

function contextSwitch(redraw: () => void): HTMLElement {
  const b = (c: Context, name: string): HTMLElement => h('button', {
    'aria-pressed': session.engine.context === c ? 'true' : 'false', 'data-context': c,
    click: () => { session.setContext(c); resetReadout(); redraw(); },
  }, name);
  return h('div', { class: 'switch', role: 'group', 'aria-label': 'Control set' }, b('attack', 'Attacking'), b('defend', 'Defending'));
}

function liveScreen(): void {
  resetReadout();
  const left = h('span', { class: 'num' });
  const right = h('span', { class: 'num' });
  const l2 = h('span', { class: 'num' });
  const r2 = h('span', { class: 'num' });
  const hz = h('span', { class: 'num' });
  const cell = (name: string, v: HTMLElement): HTMLElement => h('div', {}, h('dt', {}, name), h('dd', {}, v));
  main.replaceChildren(h('div', { class: 'live' },
    h('section', { class: 'stage', 'aria-label': 'Controller' }, view.el,
      h('dl', { class: 'readings' }, cell('Left stick', left), cell('Right stick', right), cell('L2', l2), cell('R2', r2), cell('Reads per second', hz))),
    h('section', { class: 'side', 'aria-label': 'Recognised action' }, contextSwitch(() => { show('live'); }), actionName, actionHow, powerBar, feed)));
  const pct = (v: number): string => `${Math.round(v * 100)}%`;
  const put = (el: HTMLElement, text: string): void => { if (el.textContent !== text) el.textContent = text; };
  onFrame = () => {
    const e = session.engine;
    put(left, pct(Math.hypot(e.left.x, e.left.y))); put(right, pct(Math.hypot(e.right.x, e.right.y)));
    put(l2, pct(e.values[6] ?? 0)); put(r2, pct(e.values[7] ?? 0)); put(hz, String(session.pollHz));
    if (charging) setPower(Math.min(1, (performance.now() - charging.since) / 1000));
  };
}

function checklistScreen(): void {
  const items = checkItems(store.preset);
  const actions = session.engine.context === 'attack' ? 'Attacking' : 'Defending';
  const cells = new Map<string, HTMLElement>();
  const total = h('p', { class: 'big' });
  // Only the active control set is listed, so it all fits on screen while your hands are on the pad.
  const group = (g: string): HTMLElement => h('section', {}, h('h2', {}, g), h('ul', {}, ...items.filter((i) => i.group === g).map((i) => {
    const a = i.id.startsWith('action:') ? actionById(i.id.slice(7)) : undefined;
    const li = h('li', {}, h('span', { class: 'tick', 'aria-hidden': 'true' }), h('span', {}, i.name), a ? prompt(a.binding) : null);
    cells.set(i.id, li);
    return li;
  })));
  main.replaceChildren(h('div', { class: 'checks' },
    h('div', { class: 'row spread' }, total, contextSwitch(() => { show('checklist'); }),
      h('button', { click: () => { checklist.reset(); } }, 'Start over')),
    h('div', { class: 'groups' }, h('div', {}, group('Buttons'), group('Sticks, triggers, gestures')), group(actions))));
  checkDirty = true;
  onFrame = () => {
    if (!checkDirty) return;
    checkDirty = false;
    for (const [id, li] of cells) li.classList.toggle('done', checklist.done.has(id));
    const n = items.filter((i) => checklist.done.has(i.id)).length;
    total.textContent = n === items.length ? `All ${n} work` : `${n} of ${items.length} working`;
  };
}

/** Median of the most recent saved run. */
function lastReaction(): number | null {
  const last = attempts.list.findLast((a) => a.drillId === 'reaction')?.sessionId;
  return last === undefined ? null : median(attempts.list.flatMap((a) => (a.sessionId === last && a.result === 'hit' && a.responseMs !== null ? [a.responseMs] : [])));
}

function reactionScreen(): void {
  const ask = h('div', { class: 'big ask', 'aria-live': 'assertive' });
  const line = h('p', { class: 'dim' });
  const start = h('button', { class: 'primary', click: () => {
    if (nav.on) nav.toggle(false);
    start.blur();
    reaction.start(performance.now());
  } }, 'Start 12 reps');
  const results = h('div', { class: 'results' });
  main.replaceChildren(h('div', { class: 'react' }, ask, line, start, results));
  let drawn = '';
  onFrame = () => {
    const s = reaction.state;
    const key = `${s.kind}${reaction.reps.length}/${reaction.early}`;
    if (key === drawn) return;
    drawn = key;
    start.hidden = s.kind === 'wait' || s.kind === 'show';
    const early = reaction.early ? ` ${reaction.early} early.` : '';
    if (s.kind === 'idle') { ask.textContent = 'How fast are your hands?'; line.textContent = 'A button appears. Press it. Times include your screen and pad delay.'; results.replaceChildren(); }
    if (s.kind === 'wait') { ask.textContent = 'Wait for it'; line.textContent = `Rep ${reaction.reps.length + 1} of ${reaction.total}.${early}`; results.replaceChildren(); }
    if (s.kind === 'show') ask.replaceChildren(glyph(s.button));
    if (s.kind === 'finished') {
      const r = reaction.summary();
      const before = lastReaction();
      const sessionId = crypto.randomUUID();
      for (const x of reaction.reps) void attempts.add({
        v: 1, id: crypto.randomUUID(), sessionId, at: Date.now(), drillId: 'reaction', area: 'pad-fluency', requestedActionId: `button:${x.asked}`, performedActionId: `button:${x.pressed}`,
        result: x.asked === x.pressed ? 'hit' : 'wrong', responseMs: Math.round(x.ms), power: null, targetPower: null, targetMs: null, hinted: false, nearMiss: null, inputs: [],
      });
      start.textContent = 'Go again';
      ask.textContent = r.median === null ? 'No correct presses' : `${Math.round(r.median)} ms median`;
      line.textContent = `${r.correct} of ${reaction.total} correct.${early}${r.best === null ? '' : ` Best ${Math.round(r.best)} ms.`}${r.slowest ? ` Slowest: ${BUTTON_NAMES[r.slowest.button]}, ${Math.round(r.slowest.ms)} ms.` : ''}${before === null ? '' : ` Last time: ${Math.round(before)} ms.`}`;
      results.replaceChildren(...reaction.reps.map((x) => h('div', { class: x.asked === x.pressed ? 'rep' : 'rep bad' },
        glyph(x.asked), h('span', { class: 'num' }, x.asked === x.pressed ? `${Math.round(x.ms)}` : 'wrong'))));
    }
  };
}

function settingsScreen(): void {
  const dzOut = h('output', { class: 'num' }, store.value.deadzone.toFixed(2));
  const setDz = (v: number): void => { dz.value = String(v); dzOut.textContent = v.toFixed(2); save({ deadzone: v }); session.refresh(); };
  const dz = h('input', { id: 'dz', type: 'range', min: 0, max: 0.4, step: 0.01, value: store.value.deadzone, input: () => { setDz(Number(dz.value)); } });
  const driftOut = h('p', { class: 'dim', 'aria-live': 'polite' }, 'Finds out how far your sticks wander when you are not touching them.');
  const driftBtn = h('button', { click: () => {
    driftBtn.disabled = true;
    driftOut.textContent = 'Hands off both sticks...';
    drift = { until: performance.now() + 2500, max: 0, show: (max) => {
      driftBtn.disabled = false;
      const v = Math.min(0.4, Math.max(0.05, Math.ceil((max + 0.03) * 100) / 100));
      setDz(v);
      driftOut.textContent = max > 0.3 ? `Wandered ${Math.round(max * 100)}%. Either you touched it or that stick is worn out. Deadzone set to ${v.toFixed(2)}.`
        : `Wandered ${Math.round(max * 100)}%. Deadzone set to ${v.toFixed(2)}.`;
      nav.ensureFocus();
    } };
  } }, 'Measure drift');

  const rumble = h('input', { id: 'rumble', type: 'checkbox', checked: store.value.rumble, change: () => { save({ rumble: rumble.checked }); } });
  const testRumble = h('button', { click: () => {
    if (!store.value.rumble) toast('Rumble is switched off.');
    else if (!session.rumble(0.8, 0.5, 250)) toast('Chrome says this device cannot rumble.');
  } }, 'Test rumble');

  const pick = h('select', { id: 'preset', change: () => { save({ presetId: pick.value }); session.refresh(); } },
    ...store.presets.map((p) => h('option', { value: p.id, selected: p.id === store.preset.id }, p.name)));
  const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'visually-hidden', tabindex: -1, 'aria-label': 'Preset file', change: () => {
    void file.files?.[0]?.text().then((text) => {
      const r = store.importPreset(text);
      if (r.ok) { session.refresh(); show('settings'); toast(`Now using ${r.preset.name}.`); } else toast(r.error);
      file.value = '';
    });
  } });
  const exportPreset = (): void => { const p = store.preset; download(`${p.id}-copy.json`, { ...p, id: `${p.id}-copy`, name: `${p.name} copy` }); };

  const speedOut = h('output', { class: 'num' }, `${store.value.targetMs} ms`);
  const speed = h('input', { id: 'speed', type: 'range', min: 300, max: 1500, step: 50, value: store.value.targetMs, input: () => { save({ targetMs: Number(speed.value) }); speedOut.textContent = `${speed.value} ms`; } });
  const backup = h('input', { type: 'file', accept: 'application/json,.json', class: 'visually-hidden', tabindex: -1, 'aria-label': 'Backup file', change: () => {
    void backup.files?.[0]?.text().then(async (text) => {
      let raw = null as Backup | null;
      try { raw = JSON.parse(text) as Backup | null; } catch { /* handled below */ }
      if (raw?.dojo !== 1) { toast('That is not a DOJO backup.'); return; }
      const r = await attempts.merge(raw.attempts);
      await progress.restore(raw.progress);
      save(parseSettings(JSON.stringify(raw.settings ?? {})));
      checklist.done.clear(); for (const x of store.value.checked) checklist.done.add(x);
      pitch.reload(); session.refresh(); show('settings');
      toast(`Restored. ${r.added} new reps${r.skipped ? `, ${r.skipped} skipped as duplicates or damaged` : ''}.`);
    });
    backup.value = '';
  } });

  const camera = h('select', { id: 'camera', change: () => { save({ camera: camera.value === 'above' ? 'above' : 'side' }); } }, h('option', { value: 'side', selected: store.value.camera === 'side' }, 'From the side, like the game'), h('option', { value: 'above', selected: store.value.camera === 'above' }, 'From above'));

  const pad = session.pad;
  const mapped = pad ? pad.id in store.value.mappings : false;
  const padText = pad ? `${pad.id}. ${mapped ? 'Using your own button setup.' : pad.mapping === 'standard' ? 'Chrome knows this pad.' : 'Not set up yet.'}` : 'No pad connected.';
  main.replaceChildren(h('div', { class: 'settings' },
    h('section', {}, h('h2', {}, 'Sticks'), h('div', { class: 'row' }, h('label', { for: 'dz' }, 'Deadzone'), dz, dzOut), h('div', { class: 'row' }, driftBtn), driftOut),
    h('section', {}, h('h2', {}, 'Pad'), h('p', { class: 'dim wrap' }, padText),
      h('div', { class: 'row' },
        h('button', { disabled: !pad, click: () => { remap(); } }, 'Set up buttons'),
        mapped && pad ? h('button', { click: () => {
          save({ mappings: Object.fromEntries(Object.entries(store.value.mappings).filter(([id]) => id !== pad.id)) });
          session.refresh(); show('settings');
        } }, 'Forget my setup') : null),
      h('div', { class: 'row' }, h('label', { class: 'check' }, rumble, 'Rumble'), testRumble)),
    h('section', {}, h('h2', {}, 'Controls'), h('div', { class: 'row' }, h('label', { for: 'preset' }, 'Preset'), pick),
      h('p', { class: 'dim' }, 'Your game uses different buttons? Export this, edit the file, import it back.'),
      h('div', { class: 'row' }, h('button', { click: exportPreset }, 'Export'), h('button', { click: () => { file.click(); } }, 'Import'), file)),
    h('section', {}, h('h2', {}, 'Training'), h('div', { class: 'row' }, h('label', { for: 'speed' }, 'Target time'), speed, speedOut),
      h('p', { class: 'dim' }, 'For a plain button. Combos get a bit more.'),
      h('div', { class: 'row' }, h('label', { for: 'camera' }, 'Camera'), camera)),
    h('section', {}, h('h2', {}, 'Your progress'), h('p', { class: 'dim' }, `${attempts.list.length} reps saved in this browser. Clearing its data deletes them, so back up now and then.`),
      h('div', { class: 'row' }, h('button', { click: () => { download('dojo-backup.json', { dojo: 1, settings: store.value, attempts: attempts.list, progress: progress.value }); } }, 'Back up'), h('button', { click: () => { backup.click(); } }, 'Restore'), backup)),
    session.fake ? h('section', {}, h('h2', {}, 'Fake pad'), h('div', { class: 'row' }, h('button', { click: () => { fakeTour(session.engine.context); show('live'); } }, 'Play every input'))) : null));
  onFrame = null;
}

function stopPlay(): void { endFlow(); drills.leave(); quiz.leave(); matches.leave(); train.leave(); }
/** `inPlan` keeps a running session going; choosing a tab yourself ends it. */
function show(next: Tab, inPlan = false): void {
  if (!inPlan && next !== tab) endFlow();
  if (next !== tab || inPlan) { drills.leave(); quiz.leave(); matches.leave(); coach.leave(); real.leave(); }
  tab = next;
  onFrame = null;
  if (next !== 'reactions') reaction.stop();
  if (next !== 'train') train.leave();
  drift = null;
  for (const b of tabs.querySelectorAll('button')) {
    if (b.dataset['tab'] === (PAD_TABS.some(([id]) => id === next) ? 'live' : next)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  padTabs.hidden = !PAD_TABS.some(([id]) => id === next);
  for (const b of padTabs.querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset['sub'] === next ? 'true' : 'false');
  ({ today: () => { todayScreen(main, today); }, drills: drillsScreen, quiz: quizScreen, match: matchScreen, real: () => { real.mount(main); }, coach: () => { coach.mount(main); }, progress: () => { progressScreen(main, today); }, train: trainScreen, pitch: pitchScreen, live: liveScreen, checklist: checklistScreen, reactions: reactionScreen, settings: settingsScreen })[next]();
  nav.ensureFocus();
}

/** Scripted run through one control set, for checking the lab without a pad. */
function fakeTour(context: Context): void {
  const f = session.fake;
  if (!f) return;
  const gap = [{ ms: 500 }];
  for (const a of store.preset.actions) if (a.context === context) f.play([...perform(a.binding), ...gap]);
  f.play([{ ms: 500, right: { x: 0, y: -1 } }, ...gap, ...rotateStick(400), ...gap]);
}

// ---------- devices ----------
function remap(): void {
  const pad = session.pad;
  if (!pad || closeWizard || !root) return;
  nav.toggle(false);
  gate.hidden = true;
  closeWizard = openWizard(session, root, (m) => {
    closeWizard = null;
    if (m && !m.buttons.cross) toast('Not saved: Cross has to be set, or the pad cannot use the menus.');
    else if (m) {
      const unset = 20 - Object.keys(m.buttons).length - Object.keys(m.axes).length;
      save({ mappings: { ...store.value.mappings, [pad.id]: m } });
      toast(unset ? `Saved. ${unset} skipped, so those will not work.` : 'Saved. Every button is set.');
    }
    session.refresh();
    drawStatus(session.status);
    show(tab);
  });
}

function drawStatus(s: Status): void {
  status.textContent = { waiting: '', pad: 'Pad connected', keyboard: 'Keyboard', fake: 'Fake pad', lost: 'Pad disconnected', unmapped: 'Unknown pad' }[s];
  status.dataset['status'] = s;
  const keys = h('p', { class: 'dim keys' }, 'No pad? Use the keyboard: WASD move, arrows right stick, J K L I face buttons, Q L1, E R1, Space L2, Shift R2, Enter Options. Press K to start.');
  const message: Partial<Record<Status, Node[]>> = {
    waiting: [h('p', { class: 'big' }, 'Press any button'), h('p', { class: 'dim' }, 'Plug the pad in with USB or pair it over Bluetooth. Chrome only sees it after a press.'), keys],
    lost: [h('p', { class: 'big' }, 'Pad disconnected'), h('p', { class: 'dim' }, 'Paused. Reconnect it and press a button.'), keys],
    unmapped: [h('p', { class: 'big' }, 'New pad'), h('p', { class: 'dim' }, 'Chrome does not know its layout, so show me where each button is. Takes a minute.'), h('button', { class: 'primary', click: () => { remap(); } }, 'Set up buttons')],
  };
  const body = message[s];
  gate.hidden = !body || closeWizard !== null;
  gate.replaceChildren(h('div', { class: 'sheet' }, ...(body ?? [])));
}

session.onStatus((s) => {
  if (s === 'lost') { closeWizard?.(); reaction.stop(); drift = null; nav.toggle(false); }
  drawStatus(s);
  if (s === 'pad' || s === 'lost') show(tab);
  if (s === 'unmapped') remap();
});
session.onSample((t) => { if (!halted()) playing()?.onSample(t); });
session.on((e) => {
  // Releases still reach the pitch, so opening the menus mid-sprint cannot leave you sprinting.
  const menus = nav.handle(e);
  if (tab === 'pitch' && (!menus || e.type === 'actionEnd')) pitch.onEvent(e);
  if (menus) { if (e.type === 'actionEnd') playing()?.onEvent(e); return; }
  checklist.onEvent(e);
  playing()?.onEvent(e);
  if (tab === 'live') readout(e);
  if (tab === 'reactions') reaction.onEvent(e);
});

function draw(): void {
  requestAnimationFrame(draw);
  const now = performance.now();
  nav.tick(now);
  const e = session.engine;
  if (tab === 'live') view.update(e.values, session.frame?.left ?? { x: 0, y: 0 }, session.frame?.right ?? { x: 0, y: 0 }, store.value.deadzone);
  if (session.frame && !nav.on) checklist.onFrame(session.frame);
  if (tab === 'reactions') reaction.frame(now);
  if (drift && session.frame) {
    const d = drift;
    // The first half second is you putting the pad down.
    if (now > d.until - 2000) for (const k of ['left', 'right'] as const) d.max = Math.max(d.max, Math.hypot(session.frame[k].x, session.frame[k].y));
    if (now >= d.until) { drift = null; d.show(d.max); }
  }
  onFrame?.();
}

drawHint();
drawStatus(session.status);
show('today');
session.start();
requestAnimationFrame(draw);
