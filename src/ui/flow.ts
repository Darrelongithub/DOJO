import type { SettingsStore } from '../config/settings';
import type { AttemptStore } from '../coach/store';
import type { ProgressStore } from '../coach/progress';
import type { Attempt } from '../contracts/attempt';
import type { InputSession } from '../input/session';
import { h } from './dom';
import type { Sound } from './sound';

/** What every playing screen needs from the app. */
export interface PlayHost {
  store: SettingsStore; session: InputSession; attempts: AttemptStore; progress: ProgressStore; sound: Sound;
  nameOf: (id: string) => string; toast: (t: string) => void; leaveMenus: () => void; redrawn: () => void;
  record: (a: Attempt) => void;
  /** Set while a training plan is running: the end of a set leads to the next one. */
  flow: Flow | null;
}
export interface Flow { label: string; next: () => void; stop: () => void }

/** The two buttons at the end of a set. */
export function endButtons(host: PlayHost, again: () => void, back: () => void): HTMLElement {
  const f = host.flow;
  return h('div', { class: 'row' }, ...(f
    ? [h('button', { class: 'primary', click: f.next }, f.label), h('button', { class: 'second', click: again }, 'Go again'), h('button', { click: f.stop }, 'End session')]
    : [h('button', { class: 'primary', click: again }, 'Go again'), h('button', { class: 'second', click: back }, 'Back')]));
}
export function ended(title: string, lines: string[], buttons: HTMLElement, extra: Node | null = null): HTMLElement {
  return h('div', { class: 'react' }, h('p', { class: 'big' }, title), ...lines.map((l) => h('p', {}, l)), extra, buttons);
}
export const newId = (): string => crypto.randomUUID();
export function mmss(s: number): string { const v = Math.ceil(s); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; }
