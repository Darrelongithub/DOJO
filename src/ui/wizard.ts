import { RemapWizard, WIZARD_STEPS } from '../input/mapping';
import type { PadMapping, StickAxis } from '../input/mapping';
import type { InputSession } from '../input/session';
import { h } from './dom';
import { BUTTON_NAMES, glyph } from './glyphs';

const AXIS_ASK: Record<StickAxis, string> = {
  lx: 'Push the left stick right', ly: 'Pull the left stick down', rx: 'Push the right stick right', ry: 'Pull the right stick down',
};

/** Full-screen "press this" remap. Finishes with a mapping, or null if cancelled. */
export function openWizard(session: InputSession, root: HTMLElement, finish: (m: PadMapping | null) => void): () => void {
  const w = new RemapWizard();
  const ask = h('div', { class: 'big ask', 'aria-live': 'polite' });
  const status = h('p', { class: 'dim' });
  const count = h('p', { class: 'eyebrow' });
  let drawn = '';

  const close = (m: PadMapping | null): void => { session.rawTap = null; el.remove(); finish(m); };
  const draw = (): void => {
    const key = `${w.index}${w.waitingForRelease}`;
    if (key === drawn) return;
    drawn = key;
    const step = w.current;
    if (!step) return;
    count.textContent = `${w.index + 1} of ${WIZARD_STEPS.length}`;
    ask.replaceChildren(...(step.kind === 'button' ? ['Press ', glyph(step.button), ` ${BUTTON_NAMES[step.button]}`] : [AXIS_ASK[step.axis]]));
    status.textContent = w.waitingForRelease ? 'Got it. Let go.' : 'Press it once, all the way, then let go.';
  };
  const el = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': true, 'aria-label': 'Set up pad buttons' },
    h('div', { class: 'sheet' }, count, ask, status,
      h('div', { class: 'row' },
        h('button', { click: () => { w.skip(); if (w.done) close(w.mapping); else draw(); } }, 'Skip this one'),
        h('button', { click: () => { close(null); } }, 'Cancel'))));
  session.release();
  session.rawTap = (t, snap) => { w.step(t, snap); if (w.done) close(w.mapping); else draw(); };
  root.append(el);
  draw();
  return () => { close(null); };
}
