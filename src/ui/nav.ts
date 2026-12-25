import type { InputEvent } from '../contracts/input';

const HOLD_MS = 600;
const REPEAT_AFTER_MS = 350;
const REPEAT_EVERY_MS = 70;
type Dir = 'up' | 'down' | 'left' | 'right';

/**
 * Pad Lab needs every button for testing, so the pad only drives the menus after Options is held.
 * Then D-pad moves, Cross selects, Circle or Options goes back to the lab.
 */
export class PadNav {
  on = false;
  private optionsDown: number | null = null;
  private repeat: { dir: Dir; next: number } | null = null;

  constructor(private readonly root: HTMLElement, private readonly changed: (on: boolean) => void) {}

  tick(t: number): void {
    if (!this.on && this.optionsDown !== null && t - this.optionsDown >= HOLD_MS) this.toggle(true);
    if (this.on && this.repeat && t >= this.repeat.next) { this.repeat.next = t + REPEAT_EVERY_MS; this.move(this.repeat.dir); }
  }

  /** True when the event belonged to the menus and nothing else should react. */
  handle(e: InputEvent): boolean {
    if (e.type === 'press' && e.button === 'options') this.optionsDown = e.t;
    if (e.type === 'release' && e.button === 'options') this.optionsDown = null;
    if (!this.on) return false;
    if (e.type === 'release' && e.button === this.repeat?.dir) this.repeat = null;
    if (e.type === 'press') {
      if (e.button === 'up' || e.button === 'down' || e.button === 'left' || e.button === 'right') {
        this.repeat = { dir: e.button, next: e.t + REPEAT_AFTER_MS };
        this.move(e.button);
      }
      else if (e.button === 'cross') { if (document.activeElement instanceof HTMLElement && this.targets().includes(document.activeElement)) document.activeElement.click(); }
      else if (e.button === 'circle' || e.button === 'options') this.toggle(false);
    }
    return true;
  }

  toggle(on: boolean): void {
    this.on = on;
    this.repeat = null;
    this.optionsDown = null;
    this.changed(on);
    if (on) this.ensureFocus();
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  /** Call after a screen is redrawn, so focus is never lost to a removed button. */
  ensureFocus(): void {
    if (!this.on) return;
    const all = this.targets();
    if (!all.includes(document.activeElement as HTMLElement)) (all.find((x) => x.getAttribute('aria-current') === 'page') ?? all[0])?.focus();
  }

  private targets(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>('button:not(:disabled), input, select')].filter((x) => x.offsetParent !== null);
  }

  private move(dir: Dir): void {
    const from = document.activeElement;
    if (!(from instanceof HTMLElement) || !this.targets().includes(from)) { this.ensureFocus(); return; }
    const sideways = dir === 'left' || dir === 'right';
    if (sideways && from instanceof HTMLInputElement && from.type === 'range') {
      if (dir === 'right') from.stepUp(); else from.stepDown();
      from.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (sideways && from instanceof HTMLSelectElement) {
      const i = from.selectedIndex + (dir === 'right' ? 1 : -1);
      if (i >= 0 && i < from.options.length) { from.selectedIndex = i; from.dispatchEvent(new Event('change', { bubbles: true })); }
      return;
    }
    const a = from.getBoundingClientRect();
    let best: HTMLElement | null = null;
    let bestScore = Infinity;
    for (const el of this.targets()) {
      if (el === from) continue;
      const b = el.getBoundingClientRect();
      const ahead = { up: a.top - b.bottom, down: b.top - a.bottom, left: a.left - b.right, right: b.left - a.right }[dir];
      if (ahead < -2) continue;
      // Gap between the two spans across the travel direction; zero when they overlap.
      const off = sideways ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
      const centre = sideways ? Math.abs(b.top + b.bottom - a.top - a.bottom) : Math.abs(b.left + b.right - a.left - a.right);
      const score = Math.max(0, ahead) + off * 3 + centre * 0.1;
      if (score < bestScore) { best = el; bestScore = score; }
    }
    best?.focus();
    best?.scrollIntoView({ block: 'nearest' });
  }
}
