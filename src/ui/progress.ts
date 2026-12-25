import { AREA_NAMES, BELTS } from '../coach/areas';
import { FORGE, isCorrect, median } from '../coach/mastery';
import { bench, weeklyLines } from '../coach/plan';
import { GAPS } from '../config/gaps';
import type { Attempt } from '../contracts/attempt';
import { h, s } from './dom';
import { beltMark } from './today';
import type { TodayHost } from './today';

interface Point { day: string; at: number; ms: number; n: number }
const MIN_REPS = 5;
/** Median time of right answers per training day. */
export function trend(list: readonly Attempt[]): Point[] {
  const by = new Map<string, Attempt[]>();
  for (const a of list) if (a.drillId === FORGE && !a.hinted && isCorrect(a) && a.responseMs !== null && !a.requestedActionId?.startsWith('sk-')) { const d = new Date(a.at).toDateString(); const l = by.get(d); if (l) l.push(a); else by.set(d, [a]); }
  return [...by].flatMap(([, l]) => { const ms = median(l.map((a) => a.responseMs ?? 0)); const at = l[0]?.at ?? 0; return ms === null || l.length < MIN_REPS ? [] : [{ day: new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), at, ms: Math.round(ms), n: l.length }]; }).sort((a, b) => a.at - b.at).slice(-30);
}

function chart(points: Point[]): HTMLElement {
  const W = 720; const H = 220; const L = 56; const R = 70; const T = 16; const B = 34;
  const top = Math.ceil(Math.max(...points.map((p) => p.ms)) / 250) * 250;
  const x = (i: number): number => L + (points.length < 2 ? 0 : (i / (points.length - 1)) * (W - L - R));
  const y = (v: number): number => T + (1 - v / top) * (H - T - B);
  const tip = h('p', { class: 'num tip', 'aria-live': 'polite' });
  const cross = s('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' });
  const dot = s('circle', { class: 'point', r: 5, visibility: 'hidden' });
  const last = points.length - 1;
  const show = (i: number | null): void => {
    const p = i === null ? undefined : points[i];
    for (const e of [cross, dot]) e.setAttribute('visibility', p ? 'visible' : 'hidden');
    const shown = p ?? points[last];
    if (p && i !== null) { cross.setAttribute('x1', String(x(i))); cross.setAttribute('x2', String(x(i))); dot.setAttribute('cx', String(x(i))); dot.setAttribute('cy', String(y(p.ms))); }
    tip.textContent = shown ? `${shown.day}: ${shown.ms} ms over ${shown.n} reps` : '';
  };
  const end = points[last];
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Median time per day, from ${points[0]?.ms ?? 0} to ${end?.ms ?? 0} ms`, tabindex: 0,
    pointermove: (e) => { const box = svg.getBoundingClientRect(); const px = (((e as PointerEvent).clientX - box.left) / box.width) * W; show(Math.max(0, Math.min(last, Math.round(((px - L) / (W - L - R)) * last)))); }, pointerleave: () => { show(null); } },
    ...[0, top / 2, top].flatMap((v) => [s('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), s('text', { x: L - 8, y: y(v) + 5, 'text-anchor': 'end' }, String(v))]),
    ...[...new Set([0, last])].map((i) => s('text', { x: x(i), y: H - 8, 'text-anchor': i ? 'end' : 'start' }, points[i]?.day ?? '')),
    s('polyline', { points: points.map((p, i) => `${x(i)},${y(p.ms)}`).join(' ') }), cross, dot,
    end ? s('circle', { class: 'point', cx: x(last), cy: y(end.ms), r: 5 }) : null, end ? s('text', { class: 'endlabel', x: x(last) + 12, y: y(end.ms) + 6 }, `${end.ms} ms`) : null);
  show(null);
  return h('div', { class: 'chart' }, svg, tip);
}

export function progressScreen(main: HTMLElement, host: TodayHost): void {
  const i = host.insight();
  const list = host.attempts.list;
  const points = trend(list);
  const report = weeklyLines(i.weekly);
  const rested = bench(i.weekly, list, i.areas, host.progress.value.benched, Date.now());
  if (JSON.stringify(rested) !== JSON.stringify(host.progress.value.benched)) void host.progress.update({ benched: rested });
  const at = BELTS.findIndex((b) => b.id === i.belt.belt.id);
  const table = h('details', {}, h('summary', {}, 'Show as a table'), h('table', {}, h('tr', {}, h('th', {}, 'Day'), h('th', {}, 'Median ms'), h('th', {}, 'Reps')), ...points.map((p) => h('tr', {}, h('td', {}, p.day), h('td', { class: 'num' }, String(p.ms)), h('td', { class: 'num' }, String(p.n))))));
  main.replaceChildren(h('div', { class: 'train' },
    h('section', {}, h('h2', {}, `${i.belt.belt.name} belt`), h('ol', { class: 'belts' }, ...BELTS.map((b, n) => h('li', { class: n <= at ? 'got' : '' }, beltMark(b.colour), h('span', {}, b.name), h('span', { class: 'dim' }, b.need.areas ? `level ${b.need.level} in ${b.need.areas}${b.need.boss ? ', beat The Mirror' : ''}` : 'you showed up'))))),
    h('div', { class: 'maps even' },
      h('section', {}, h('h2', {}, 'Skill map'), h('ul', { class: 'meters' }, ...[...i.areas.values()].map((a) => h('li', {}, h('span', {}, AREA_NAMES[a.area]), h('span', { class: 'meter', 'aria-hidden': 'true' }, h('i', { style: `transform:scaleX(${Math.min(1, a.level / 9)})` })), h('span', { class: 'num' }, a.tries || a.level > 0 ? a.level.toFixed(1) : 'new')))),
        h('p', { class: 'dim' }, 'From 0 to 9, earned by results only. A drill counts after five reps, and every drill in the area counts.')),
      h('section', {}, h('h2', {}, 'How fast your hands are'), points.length < 2 ? h('p', { class: 'dim' }, `Needs two days with at least ${MIN_REPS} right answers in Combos. You have ${points.length}.`) : h('div', {}, chart(points), table),
        h('h2', {}, 'This week'), h('ul', { class: 'report' }, ...report.map((t) => h('li', {}, t))))),
    h('section', {}, h('h2', {}, 'Where DOJO is not the real game'), h('table', { class: 'gaps' }, h('thead', {}, h('tr', {}, h('th', {}, 'Difference'), h('th', {}, 'What we do about it'), h('th', {}, 'Status'))), h('tbody', {}, ...GAPS.map((g) => h('tr', {}, h('td', {}, g.gap), h('td', { class: 'dim' }, g.doing), h('td', { class: `gap-${g.status}` }, g.status))))))));
}
