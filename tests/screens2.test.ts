import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { createElement } from 'react';
import { ComboForge } from '../src/ui/screens/ComboForge.tsx';
import { FreePitch } from '../src/ui/screens/FreePitch.tsx';
import { SkillMap } from '../src/ui/screens/SkillMap.tsx';
import { GapLedger } from '../src/ui/screens/Placeholders.tsx';
import { SKILL_CATALOGUE, SKILL_ORDER } from '../src/data/skills.ts';
import { STAGES } from '../src/core/contracts/index.ts';
import { GAPS } from '../src/data/gaps.ts';

/**
 * The phase-3 screens have to render without a canvas: usePitch returns a live canvas but the first paint
 * must not depend on one. These are the same class of test as screens.test.ts, one level deeper.
 */
describe('loop screens render', () => {
  it('renders Combo Forge with a real stage strip', () => {
    const html = renderToString(createElement(ComboForge, { skillId: 'finesseShot', go: () => undefined }));
    expect(html).toContain('Combo Forge');
    for (const s of STAGES) expect(html).toContain(s === 'realGame' ? 'Real game' : s[0]!.toUpperCase() + s.slice(1));
  });

  it('renders the skill map for every authored skill', () => {
    const html = renderToString(createElement(SkillMap, { go: () => undefined }));
    for (const id of SKILL_ORDER) expect(html).toContain(SKILL_CATALOGUE[id]!.name.replace(/&/g, '&amp;'));
    expect(html).toContain('Mastery');
  });

  it('renders the empty pitch without a canvas present', () => {
    const html = renderToString(createElement(FreePitch));
    expect(html).toContain('Empty pitch');
    // The feel test must not present itself as a drill: no target, no clock, no pass mark.
    expect(html).toContain('No drill, no clock, no score');
    expect(html).toContain('Power while held');
    expect(html).toContain('strikes');
  });

  it('renders a gap ledger that admits what is missing', () => {
    const html = renderToString(createElement(GapLedger));
    for (const g of GAPS) expect(html).toContain(g.status);
    expect(GAPS.some((g) => g.status === 'open')).toBe(true);
  });
});

describe('skill catalogue integrity', () => {
  it('gives every skill the five stages worth of material', () => {
    for (const id of SKILL_ORDER) {
      const s = SKILL_CATALOGUE[id]!;
      expect(s.useWhen.length, id).toBeGreaterThan(10);
      expect(s.leaveWhen.length, id).toBeGreaterThan(10);
      expect(s.whyItWorks.length, id).toBeGreaterThan(10);
      expect(s.homework.length, id).toBeGreaterThan(10);
      // Stick moves (dribbling, area 4) are performed with the right stick, so they carry no button
      // prompt on purpose: PromptChips draws "RIGHT STICK" instead of inventing a letter.
      if (s.area !== 4) expect(s.buttons.length, id).toBeGreaterThan(0);
      expect(s.scenarios.length, id).toBeGreaterThan(0);
    }
  });

  it('never lets the ideal answer also appear as a wrong one', () => {
    for (const id of SKILL_ORDER) {
      for (const sc of SKILL_CATALOGUE[id]!.scenarios) {
        expect(sc.wrong.some((w) => w.action === sc.best), `${id}/${sc.prompt}`).toBe(false);
        expect(sc.defensible.some((d) => d.action === sc.best), `${id}/${sc.prompt}`).toBe(false);
        // A defensible answer must explain its cost, or it is just a second right answer.
        for (const d of sc.defensible) expect(d.tradeoff.length, id).toBeGreaterThan(10);
      }
    }
  });
});
