import { homework, ladderStep } from '../coach/plan';
import { AREA_NAMES } from '../coach/areas';
import { drillById, DRILLS } from '../config/drills';
import { CONCEDED, LADDER } from '../contracts/progress';
import type { Conceded, Film, JournalEntry } from '../contracts/progress';
import { ai, base64 } from './ai';
import { h } from './dom';
import { cutFrames, MAX_CLIP_S, openVideo } from './film';
import { newId } from './flow';
import type { CoachHost } from './coach';

interface Draft { opponent: string; kind: JournalEntry['kind']; difficulty: JournalEntry['difficulty']; nums: Record<'us' | 'them' | 'shots' | 'possession' | 'tackles', string>; conceded: Conceded[]; note: string }
const blank = (): Draft => ({ opponent: '', kind: 'friend', difficulty: null, nums: { us: '', them: '', shots: '', possession: '', tackles: '' }, conceded: [], note: '' });
const FIELDS: [keyof Draft['nums'], string, number][] = [['us', 'My goals', 99], ['them', 'Their goals', 99], ['shots', 'My shots', 100], ['possession', 'Possession %', 100], ['tackles', 'My tackles', 100]];

/** Everything about matches on the real thing: tasks before, journal after, clips to look back at. */
export class RealScreen {
  private draft = blank();
  private main: HTMLElement | null = null;
  private video: HTMLVideoElement | null = null;
  private fileName = '';
  private clip = { from: 0, length: 12, fps: 5, focus: '' };
  private busy = '';
  private gemini: boolean | null = null;
  constructor(private readonly host: CoachHost) {}

  mount(main: HTMLElement): void { this.main = main; this.draw(); void ai.status().then((r) => { this.gemini = r.ok && r.value.gemini; this.draw(); }); }
  leave(): void { this.main = null; this.video?.pause(); }
  private draw(): void {
    const { main } = this;
    if (!main) return;
    const y = window.scrollY;
    main.replaceChildren(h('div', { class: 'maps even' }, h('div', { class: 'train' }, this.tasks(), this.journalForm()), h('div', { class: 'train' }, this.film(), this.history())));
    window.scrollTo(0, y);
    this.host.redrawn();
  }

  // ---------- before ----------
  private tasks(): HTMLElement {
    const { progress } = this.host;
    const hw = progress.value.homework;
    const fresh = (): void => { void progress.update({ homework: homework(this.host.insight().priorities, hw, Date.now()) }); this.draw(); };
    const tick = (id: string, done: boolean): void => { if (hw) { void progress.update({ homework: { ...hw, tasks: hw.tasks.map((t) => (t.id === id ? { ...t, done: t.done === done ? null : done } : t)) } }); this.draw(); } };
    const rung = ladderStep(progress.value.ladder, progress.value.journal);
    const move = (d: number): void => { const next = LADDER[LADDER.indexOf(progress.value.ladder) + d]; if (next) { void progress.update({ ladder: next }); this.draw(); } };
    return h('section', {}, h('h2', {}, 'Before: things to try'),
      hw ? h('ul', { class: 'report tasks' }, ...hw.tasks.map((t) => h('li', { class: 'row spread' }, h('span', {}, t.text), h('span', { class: 'switch' }, h('button', { 'aria-pressed': t.done === true ? 'true' : 'false', click: () => { tick(t.id, true); } }, 'Did it'), h('button', { 'aria-pressed': t.done === false ? 'true' : 'false', click: () => { tick(t.id, false); } }, 'Did not'))))) : h('p', { class: 'dim' }, 'Two or three things picked from your weak spots.'),
      h('button', { click: fresh }, hw ? 'New tasks' : 'Give me tasks'),
      h('h2', {}, `Playing the computer: ${progress.value.ladder}`),
      h('p', { class: 'dim' }, rung.of ? `${rung.wins} wins in your last ${rung.of} at this level. Three in four moves you up.` : 'Start here if your mate lets you warm up against the AI. Three wins in four moves you up.'),
      rung.move ? h('button', { class: 'primary', click: () => { move(rung.move); } }, rung.move > 0 ? `Move up to ${LADDER[LADDER.indexOf(progress.value.ladder) + 1] ?? ''}` : 'Drop one level for now') : null);
  }

  // ---------- after ----------
  private journalForm(): HTMLElement {
    const { draft: d, host } = this;
    const who = h('input', { id: 'j-who', type: 'text', maxlength: 60, value: d.opponent, input: () => { d.opponent = who.value; } });
    const kind = h('select', { id: 'j-kind', change: () => { d.kind = kind.value as Draft['kind']; d.difficulty = d.kind === 'ai' ? host.progress.value.ladder : null; this.draw(); } }, ...([['friend', 'My mate'], ['ai', 'The computer'], ['online', 'Someone online']] as const).map(([v, n]) => h('option', { value: v, selected: v === d.kind }, n)));
    const level = h('select', { id: 'j-level', change: () => { d.difficulty = LADDER.find((x) => x === level.value) ?? null; } }, ...LADDER.map((l) => h('option', { value: l, selected: l === d.difficulty }, l)));
    const label = (t: string, el: HTMLElement): HTMLElement => h('label', { class: 'fieldlabel' }, h('span', {}, t), el);
    const nums = FIELDS.map(([k, n, max]) => { const el = h('input', { id: `j-${k}`, type: 'number', min: 0, max, inputmode: 'numeric', value: d.nums[k], input: () => { d.nums[k] = el.value; } }); return label(n, el); });
    const note = h('textarea', { id: 'j-note', rows: 2, maxlength: 500, input: () => { d.note = note.value; } }, d.note);
    const ways = Object.entries(CONCEDED) as [Conceded, readonly [string, string]][];
    const add = (c: Conceded, by: number): void => { if (by > 0) d.conceded.push(c); else { const i = d.conceded.lastIndexOf(c); if (i >= 0) d.conceded.splice(i, 1); } this.draw(); };
    const picture = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'visually-hidden', tabindex: -1, 'aria-label': 'Stats picture', change: () => { const f = picture.files?.[0]; if (f) void this.readStats(f); } });
    return h('section', {}, h('h2', {}, 'After: what happened'),
      h('div', { class: 'row' }, label('Against', kind), d.kind === 'ai' ? label('Difficulty', level) : label('Name', who), ...nums),
      h('fieldset', {}, h('legend', {}, 'How did they score?'), h('div', { class: 'ways' }, ...ways.map(([id, [name]]) => { const n = d.conceded.filter((c) => c === id).length; return h('span', { class: 'way' }, h('button', { 'aria-label': `One less: ${name}`, disabled: !n, click: () => { add(id, -1); } }, '−'), h('button', { class: n ? 'on' : '', click: () => { add(id, 1); } }, `${name}${n ? ` ${n}` : ''}`)); }))),
      label('Anything else', note),
      h('div', { class: 'row' }, h('button', { class: 'primary', click: () => { this.save(); } }, 'Save match'), this.gemini ? h('button', { disabled: this.busy !== '', click: () => { this.notice(() => { picture.click(); }); } }, this.busy === 'stats' ? 'Reading' : 'Read a photo of the stats') : null, picture));
  }
  private save(): void {
    const { draft: d, host } = this;
    const num = (k: keyof Draft['nums'], max: number): number | null => { const v = Number(d.nums[k]); return d.nums[k].trim() === '' || !Number.isFinite(v) || v < 0 || v > max ? null : Math.round(v); };
    const us = num('us', 99); const them = num('them', 99);
    if (us === null || them === null) { host.toast('Put the score in first.'); return; }
    if (d.conceded.length > them) { host.toast(`You ticked ${d.conceded.length} ways they scored, but they scored ${them}.`); return; }
    const e: JournalEntry = { id: newId(), at: Date.now(), opponent: d.opponent.trim(), kind: d.kind, difficulty: d.kind === 'ai' ? d.difficulty ?? host.progress.value.ladder : null, us, them, shots: num('shots', 100), possession: num('possession', 100), tackles: num('tackles', 100), conceded: [...d.conceded], note: d.note.trim() };
    void host.progress.update({ journal: [...host.progress.value.journal, e] });
    this.draft = blank(); this.draw(); host.toast(d.conceded.length ? 'Saved. How they scored now shapes your plan.' : 'Saved.');
  }
  private async readStats(f: File): Promise<void> {
    if (f.size > 8_000_000) { this.host.toast('That picture is over 8 MB. Take a smaller one.'); return; }
    this.busy = 'stats'; this.draw();
    const r = await ai.stats(f.type, await base64(f));
    this.busy = '';
    if (r.ok) { for (const [k] of FIELDS) { const v = r.value[k]; if (v !== null) this.draft.nums[k] = String(v); } this.host.toast('Check the numbers, then save.'); } else this.host.toast(r.error.message);
    this.draw();
  }
  private history(): HTMLElement {
    const list = this.host.progress.value.journal.slice(-8).reverse();
    return h('section', {}, h('h2', {}, 'Matches'), list.length ? h('ul', { class: 'report' }, ...list.map((j) => h('li', {}, h('span', { class: 'num skillname' }, `${j.us}-${j.them}`), ` ${j.kind === 'ai' ? j.difficulty ?? 'computer' : j.opponent || 'your mate'}, ${new Date(j.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}. `, h('span', { class: 'dim' }, [j.possession === null ? '' : `${j.possession}% of the ball.`, j.conceded.length ? `Conceded: ${[...new Set(j.conceded)].map((c) => CONCEDED[c][0].toLowerCase()).join(', ')}.` : '', j.note].filter(Boolean).join(' '))))) : h('p', { class: 'dim' }, 'None yet. How you concede on match night steers what you train here.'));
  }

  // ---------- film ----------
  /** Shown once, before anything leaves the laptop. */
  private notice(then: () => void): void {
    const { progress } = this.host;
    if (progress.value.filmNotice) { then(); return; }
    const box = h('div', { class: 'overlay' }, h('div', { class: 'sheet' }, h('p', { class: 'big' }, 'Before you send anything'),
      h('p', {}, 'Pictures go to Google’s Gemini. On the free plan Google may use them to improve its products, and people may look at them. Keep faces and chat messages out of the shot. DOJO sends still frames only, never sound.'),
      h('div', { class: 'row' }, h('button', { class: 'primary', click: () => { void progress.update({ filmNotice: true }); box.remove(); then(); } }, 'Got it, go on'), h('button', { class: 'second', click: () => { box.remove(); this.host.redrawn(); } }, 'Do not send'))));
    document.querySelector('#app')?.append(box);
    box.querySelector('button')?.focus();
  }
  private film(): HTMLElement {
    const { video, clip } = this;
    const file = h('input', { type: 'file', accept: 'video/*', class: 'visually-hidden', tabindex: -1, 'aria-label': 'Match clip', change: () => {
      const f = file.files?.[0]; if (!f) return;
      this.busy = 'opening'; this.draw();
      openVideo(f).then((v) => { if (this.video) URL.revokeObjectURL(this.video.src); this.video = v; v.controls = true; this.fileName = f.name; clip.from = 0; clip.length = Math.min(12, Math.max(1, Math.floor(v.duration))); v.currentTime = 0; }, () => { this.host.toast('Chrome cannot play that video. MP4 from the PS4 or a phone usually works.'); }).finally(() => { this.busy = ''; this.draw(); });
    } });
    const range = (id: string, name: string, value: number, min: number, max: number, step: number, unit: string, set: (v: number) => void): HTMLElement => {
      const out = h('output', { class: 'num' }, `${value} ${unit}`);
      const el = h('input', { id, type: 'range', min, max, step, value, input: () => { set(Number(el.value)); out.textContent = `${el.value} ${unit}`; } });
      return h('div', { class: 'param' }, h('label', { for: id }, name), out, el);
    };
    const focus = h('input', { id: 'f-focus', type: 'text', maxlength: 300, placeholder: 'I am the red team, why was he free?', value: clip.focus, input: () => { clip.focus = focus.value; } });
    return h('section', { class: 'filmroom' }, h('h2', {}, 'Film room'),
      this.gemini === false ? h('p', { class: 'dim' }, 'Needs a free Gemini key in .env (aistudio.google.com). You can still watch a clip here and log the match.') : h('p', { class: 'dim' }, `Film the screen with your phone, or press Share on the PS4 and copy it to a USB stick. Pick up to ${MAX_CLIP_S} seconds.`),
      h('div', { class: 'row' }, h('button', { disabled: this.busy !== '', click: () => { file.click(); } }, this.busy === 'opening' ? 'Opening' : video ? 'Another clip' : 'Open a clip'), file),
      video ? h('div', { class: 'train' }, video,
        range('f-from', 'Start', clip.from, 0, Math.max(0, Math.floor(video.duration - 1)), 0.5, 's', (v) => { clip.from = v; video.currentTime = v; }),
        range('f-length', 'Length', clip.length, 1, Math.min(MAX_CLIP_S, Math.max(1, Math.ceil(video.duration))), 1, 's', (v) => { clip.length = v; }),
        range('f-fps', 'Frames a second', clip.fps, 1, 10, 1, '', (v) => { clip.fps = v; }),
        h('label', { class: 'fieldlabel' }, h('span', {}, 'What should it look for?'), focus),
        this.gemini ? h('button', { class: 'primary', disabled: this.busy !== '', id: 'f-send', click: () => { this.notice(() => { void this.review(video); }); } }, this.busy || 'Review this') : null) : null,
      ...this.host.progress.value.films.slice(-3).reverse().map((f) => this.filmView(f)));
  }
  private async review(v: HTMLVideoElement): Promise<void> {
    const { clip, host } = this;
    const length = Math.max(1, Math.min(clip.length, MAX_CLIP_S, v.duration - clip.from));
    this.busy = 'Cutting frames'; this.draw();
    const show = (t: string): void => { this.busy = t; const b = this.main?.querySelector('#f-send'); if (b) b.textContent = t; };
    try {
      const frames = await cutFrames(v, clip.from, length, clip.fps, (p) => { show(`Cutting frames ${Math.round(p * 100)}%`); });
      show('Watching it');
      const r = await ai.clip({ lengthS: length, fps: clip.fps, focus: clip.focus, frames, drills: DRILLS.map((d) => ({ id: d.id, title: d.title })) });
      if (r.ok) {
        const notes = r.value.notes.map((n) => ({ ...n, atS: Math.round((n.atS + clip.from) * 10) / 10, wrong: false }));
        if (notes.length) await host.progress.update({ films: [...host.progress.value.films, { id: newId(), at: Date.now(), name: this.fileName.slice(0, 120), lengthS: length, notes }] });
        host.toast(notes.length ? 'Done. Click a time to check it yourself.' : r.value.unclear ? 'Too unclear to judge. Film it straight on, or raise the frames a second.' : 'Not enough to say anything about this clip.');
      } else host.toast(r.error.message);
    } catch (e) { host.toast(e instanceof Error ? e.message : 'That clip could not be cut.'); }
    this.busy = ''; this.draw();
  }
  private filmView(f: Film): HTMLElement {
    const { host } = this;
    const mark = (i: number): void => { void host.progress.update({ films: host.progress.value.films.map((x) => (x.id === f.id ? { ...x, notes: x.notes.map((n, k) => (k === i ? { ...n, wrong: !n.wrong } : n)) } : x)) }); this.draw(); };
    const mine = this.video !== null && this.fileName === f.name;
    return h('div', { class: 'review' }, h('p', { class: 'dim' }, `${f.name}, ${new Date(f.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`), h('ul', { class: 'report' }, ...f.notes.map((n, i) => {
      const d = n.drillId ? drillById.get(n.drillId) : undefined;
      return h('li', { class: n.wrong ? 'struck' : '' }, h('button', { class: 'num', disabled: !mine, title: mine ? 'Show this moment' : 'Open the clip again to jump there', click: () => { if (this.video) { this.video.pause(); this.video.currentTime = n.atS; this.video.scrollIntoView({ block: 'center' }); } } }, `${n.atS.toFixed(1)} s`),
        h('div', {}, h('p', {}, n.mistake), h('p', { class: 'dim' }, `Better: ${n.better}`), h('div', { class: 'row' }, d && !n.wrong ? h('button', { click: () => { host.play(d); } }, d.title) : n.area && !n.wrong ? h('span', { class: 'dim' }, AREA_NAMES[n.area]) : null, h('button', { 'aria-pressed': n.wrong ? 'true' : 'false', click: () => { mark(i); } }, n.wrong ? 'Marked wrong' : 'This is wrong'))));
    })));
  }
}
