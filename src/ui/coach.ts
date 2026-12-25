import { drillById } from '../config/drills';
import type { AiReply, AiRequest } from '../contracts/ai';
import type { AiStatus } from '../contracts/api';
import type { Drill } from '../contracts/drill';
import type { ProgressData } from '../contracts/progress';
import { AREA_NAMES } from '../coach/areas';
import { weeklyLines } from '../coach/plan';
import { statLabel } from '../coach/stats';
import { ai } from './ai';
import { h } from './dom';
import type { TodayHost } from './today';

export interface CoachHost extends TodayHost { play: (d: Drill) => void }
const MODEL_NAMES: Record<string, string> = { 'openai/gpt-oss-20b': 'Questions', 'openai/gpt-oss-120b': 'Weekly plan', 'whisper-large-v3-turbo': 'Voice' };
const PROFILE: [keyof ProgressData['profile'], string, string][] = [['strengths', 'Good at', 'Fast on the wing, calm in front of goal'], ['habits', 'Bad habits', 'I sprint all the time, I dive in'], ['plan', 'My plan', 'Learn to jockey before anything else']];

const unitName = (host: CoachHost) => (id: string): string => {
  const i = host.insight();
  const area = Object.entries(AREA_NAMES).find(([a]) => a === id)?.[1];
  const unit = [...i.areas.values()].flatMap((a) => a.units).find((u) => u.id === id)?.title;
  return area ?? unit ?? host.nameOf(id);
};
/** One reply, with the numbers it rests on and buttons to act on it. */
export function replyView(r: AiReply, host: CoachHost): HTMLElement {
  return h('div', { class: 'reply' }, r.notEnoughData ? h('p', { class: 'dim' }, 'Not enough data.') : null, h('p', {}, r.message),
    r.priorities.length ? h('ol', { class: 'plan' }, ...r.priorities.map((p) => {
      const d = p.drill?.type === 'composed' ? p.drill.drill : p.drill ? drillById.get(p.drill.id) : undefined;
      return h('li', {}, h('span', {}, p.claim), h('span', { class: 'dim num' }, ` ${p.evidence.map((e) => (e.type === 'stat' ? statLabel(e.key, e.value, unitName(host)) : `at ${e.atS} s`)).join(', ')}`), d ? h('button', { click: () => { host.play(d); } }, p.drill?.type === 'composed' ? `Play "${d.title}"` : d.title) : null);
    })) : null);
}

export class CoachScreen {
  private status: AiStatus | null = null;
  private talk: { who: 'you' | 'coach'; body: () => HTMLElement }[] = [];
  private busy = '';
  private recorder: MediaRecorder | null = null;
  private main: HTMLElement | null = null;
  private draft = '';
  constructor(private readonly host: CoachHost) {}

  mount(main: HTMLElement): void { this.main = main; this.draw(); void this.refresh(); }
  leave(): void { if (this.recorder?.state === 'recording') this.recorder.stop(); this.main = null; }
  private async refresh(): Promise<void> { const r = await ai.status(); this.status = r.ok ? r.value : { groq: false, gemini: false, usage: [] }; this.draw(); }

  async ask(job: AiRequest['job'], question: string | null): Promise<void> {
    if (this.busy) return;
    if (question) this.talk.push({ who: 'you', body: () => h('p', {}, question) });
    this.busy = 'Thinking'; this.draft = ''; this.draw();
    const r = await ai.coach(this.request(job, question));
    this.busy = '';
    this.talk.push(r.ok ? { who: 'coach', body: () => replyView(r.value, this.host) } : { who: 'coach', body: () => h('div', {}, h('p', {}, r.error.message), h('p', { class: 'dim' }, 'From your numbers, without AI:'), this.rules()) });
    await this.refresh();
  }
  request(job: AiRequest['job'], question: string | null, focus: string | null = null): AiRequest {
    const { profile } = this.host.progress.value;
    return { v: 1, job, question: question?.slice(0, 1000) ?? null, stats: this.host.insight().stats(focus), profile: PROFILE.flatMap(([k, n]) => (profile[k] ? [`${n}: ${profile[k]}`] : [])).join('\n').slice(0, 4000), drillIds: [...drillById.keys()] };
  }
  /** The coach that never needs the internet. */
  private rules(): HTMLElement {
    const i = this.host.insight();
    return this.host.attempts.list.length < 20 ? h('p', {}, 'Not enough data. Do a session first.') : h('ol', { class: 'plan' }, ...i.priorities.slice(0, 3).map((p) => h('li', {}, p.why)), ...i.habits.slice(0, 2).map((t) => h('li', {}, t)));
  }

  private async record(): Promise<void> {
    if (this.recorder) { this.recorder.stop(); return; }
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { this.host.toast('Chrome has no permission to use the microphone.'); return; }
    const parts: Blob[] = [];
    const rec = new MediaRecorder(stream);
    this.recorder = rec;
    const limit = window.setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 45_000);
    rec.ondataavailable = (e) => { parts.push(e.data); };
    rec.onstop = () => {
      clearTimeout(limit); for (const t of stream.getTracks()) t.stop();
      this.recorder = null;
      if (!this.main) return;
      this.busy = 'Listening back'; this.draw();
      void ai.voice(new Blob(parts, { type: rec.mimeType || 'audio/webm' })).then((r) => {
        this.busy = '';
        if (r.ok && r.value.text) void this.ask('chat', r.value.text); else { this.host.toast(r.ok ? 'I heard nothing.' : r.error.message); this.draw(); }
      });
    };
    rec.start(); this.draw();
  }

  private draw(): void {
    const { main, host, status } = this;
    if (!main) return;
    const on = status?.groq === true;
    const typing = main.contains(document.activeElement) && document.activeElement?.id === 'question';
    const input = h('input', { id: 'question', type: 'text', maxlength: 500, 'aria-label': 'Question', placeholder: 'Why do I keep losing the ball?', value: this.draft, input: () => { this.draft = input.value; }, keydown: (e) => { if ((e as KeyboardEvent).key === 'Enter' && input.value.trim()) void this.ask('chat', input.value.trim()); } });
    const { profile } = host.progress.value;
    const area = ([k, name, eg]: (typeof PROFILE)[number]): HTMLElement => { const t = h('textarea', { id: `p-${k}`, rows: 2, maxlength: 1200, placeholder: eg, change: () => { void host.progress.update({ profile: { ...host.progress.value.profile, [k]: t.value } }); } }, profile[k]); return h('label', { class: 'fieldlabel' }, h('span', {}, name), t); };
    main.replaceChildren(h('div', { class: 'maps coachpage' },
      h('section', { class: 'train' }, h('h2', {}, 'Coach'),
        status === null ? h('p', { class: 'dim' }, 'Checking') : on ? null : h('div', { class: 'callout' }, h('p', {}, 'No Groq key, so this is the coach that works from rules. For the AI one: copy .env.example to .env, paste a free key from console.groq.com, press the button.'), h('button', { click: () => { void this.refresh(); } }, 'Look again')),
        h('div', { class: 'talk', 'aria-live': 'polite' }, ...(this.talk.length ? this.talk.slice(-8).map((t) => h('div', { class: `say ${t.who}` }, t.body())) : [h('div', { class: 'say coach' }, this.rules())]), this.busy ? h('p', { class: 'dim' }, `${this.busy}...`) : null),
        on ? h('div', { class: 'row' }, input, h('button', { class: 'second', disabled: this.busy !== '', click: () => { if (input.value.trim()) void this.ask('chat', input.value.trim()); } }, 'Ask'), h('button', { class: 'second', disabled: this.busy !== '', 'aria-pressed': this.recorder ? 'true' : 'false', click: () => { void this.record(); } }, this.recorder ? 'Stop and send' : 'Ask out loud')) : null,
        on ? h('div', { class: 'row' }, h('button', { disabled: this.busy !== '', click: () => { void this.ask('debrief', null); } }, 'Debrief my last training'), h('button', { disabled: this.busy !== '', click: () => { void this.ask('weekly-plan', null); } }, 'Plan next week')) : null),
      h('section', { class: 'train' }, h('h2', {}, 'What the coach knows about you'), ...PROFILE.map(area), h('p', { class: 'dim' }, 'Yours to edit. Saved when you leave the field.'),
        h('h2', {}, 'Noticed on the pitch'), ...(host.insight().habits.length ? host.insight().habits.map((t) => h('p', {}, t)) : [h('p', { class: 'dim' }, 'No clear habits yet.')]),
        h('h2', {}, 'This week'), h('ul', { class: 'report' }, ...weeklyLines(host.insight().weekly).slice(0, 5).map((t) => h('li', {}, t))),
        on ? h('div', {}, h('h2', {}, 'Free requests today'), h('ul', { class: 'report' }, ...status.usage.filter((u) => MODEL_NAMES[u.model]).map((u) => h('li', { class: 'num' }, `${MODEL_NAMES[u.model] ?? u.model}: ${u.used}${u.limit ? ` of ${u.limit}` : ''}${u.waitS ? `, wait ${u.waitS} s` : ''}`)))) : null)));
    if (typing) { const q = main.querySelector<HTMLInputElement>('#question'); q?.focus(); q?.setSelectionRange(q.value.length, q.value.length); }
    host.redrawn();
  }
}
