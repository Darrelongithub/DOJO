import type { Block } from '../coach/plan';
import { AREA_NAMES } from '../coach/areas';
import { drillById } from '../config/drills';
import { SITUATIONS } from '../config/situations';
import { SKILL_AREAS } from '../contracts/drill';
import { h } from './dom';
import type { PlayHost } from './flow';
import type { Insight } from './insight';

export type Step = Block | { kind: 'place'; area: (typeof SKILL_AREAS)[number] };
export interface TodayHost extends PlayHost { run: (steps: Step[], what: string) => void; open: (tab: 'real') => void; insight: () => Insight }

export function stepName(s: Step): string {
  switch (s.kind) {
    case 'place': return AREA_NAMES[s.area];
    case 'hands': return s.side === 'moves' ? 'Skill moves' : `${s.drill === 'pressure' ? 'Pressure' : 'Combos'}, ${s.side === 'attack' ? 'attacking' : 'defending'}`;
    case 'drill': return drillById.get(s.id)?.title ?? s.id;
    case 'quiz': return s.quiz === 'decide' ? 'What now?' : 'Tactics quiz';
    case 'situation': return SITUATIONS.find((x) => x.id === s.id)?.title ?? s.id;
  }
}
export function beltMark(colour: string): HTMLElement { return h('span', { class: 'belt', style: `background:${colour}`, 'aria-hidden': 'true' }); }

export function todayScreen(main: HTMLElement, host: TodayHost): void {
  const i = host.insight();
  const { progress, attempts } = host;
  const redraw = (): void => { todayScreen(main, host); host.redrawn(); };
  const plan = i.plan(progress.value.minutes);
  const { belt, next, have } = i.belt;
  const minutes = h('select', { 'aria-label': 'Session length', change: () => { void progress.update({ minutes: Number(minutes.value) }); redraw(); main.querySelector('select')?.focus(); } }, ...[10, 20, 30, 45, 60].map((m) => h('option', { value: m, selected: m === progress.value.minutes }, `${m} minutes`)));
  const fresh = !progress.value.placed;
  const hw = progress.value.homework;
  main.replaceChildren(h('div', { class: 'train todaypage' },
    h('section', { class: 'today' },
      h('div', { class: 'coach' },
        fresh ? h('div', { class: 'callout' }, h('h2', {}, 'Placement test'), h('p', {}, 'Twelve short rounds, one per area, about ten minutes. Then drills start at your level instead of at zero. You can stop and it keeps what you did.'),
          h('div', { class: 'row' }, h('button', { class: 'primary', click: () => { host.run(SKILL_AREAS.map((area) => ({ kind: 'place' as const, area })), 'placement'); } }, 'Find my level'), h('button', { class: 'second', click: () => { void progress.update({ placed: true }); redraw(); } }, 'Skip, start from zero'))) : null,
        h('h2', {}, 'Today'),
        h('ol', { class: 'plan' }, ...plan.map((b) => h('li', {}, h('span', { class: 'skillname' }, stepName(b)), h('span', { class: 'dim' }, ` ${b.why}`)))),
        h('div', { class: 'row' }, minutes, h('button', { class: fresh ? 'second' : 'primary', click: () => { host.run(plan, 'session'); } }, 'Start session'))),
      h('div', { class: 'starts' },
        h('h2', { class: 'row' }, beltMark(belt.colour), `${belt.name} belt`),
        next ? h('p', { class: 'dim' }, `${next.name} needs level ${next.need.level} in ${next.need.areas} areas${next.need.boss ? ' and The Mirror beaten' : ''}. You have ${Math.min(have, next.need.areas)}.`) : h('p', {}, 'That is the last one.'),
        h('h2', {}, 'Work on this'),
        attempts.list.length < 20 ? h('p', { class: 'dim' }, 'Not enough data yet.') : h('ol', { class: 'plan' }, ...i.priorities.slice(0, 3).map((p) => h('li', {}, h('span', { class: 'skillname' }, AREA_NAMES[p.area]), h('span', { class: 'dim' }, ` ${p.why}`)))),
        ...i.habits.slice(0, 2).map((t) => h('p', {}, t)),
        h('h2', {}, 'Match night'),
        h('p', { class: 'dim' }, hw ? `${hw.tasks.filter((t) => t.done !== null).length} of ${hw.tasks.length} tasks ticked off.` : 'Going to your mate’s? Get two or three things to try.'),
        h('button', { class: 'second', click: () => { host.open('real'); } }, hw ? 'Tasks and journal' : 'Get tasks')))));
}
