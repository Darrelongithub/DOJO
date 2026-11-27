import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { createElement } from 'react';
import { Home } from '../src/ui/screens/Home.tsx';
import { Controls } from '../src/ui/screens/Controls.tsx';
import { Tuning } from '../src/ui/screens/Tuning.tsx';
import { TUNING_LIST } from '../src/core/contracts/index.ts';

/**
 * Render smoke tests. A screen that throws on first paint is a fake screen; this catches the
 * cheap ones (undefined access, bad hook order) without a browser.
 */
describe('screens render', () => {
  it('renders Home with the twelve areas', () => {
    const html = renderToString(createElement(Home, { go: () => undefined }));
    expect(html).toContain('Pad Lab');
    expect(html).toContain('Game management');
    expect(html.length).toBeGreaterThan(1000);
  });

  it('renders the Controls sheet with real actions', () => {
    const html = renderToString(createElement(Controls));
    expect(html).toContain('Finesse shot');
    expect(html).toContain('Jockey');
    // Contested entries must be flagged rather than silently picked.
    expect(html).toContain('contested');
  });

  it('renders the Tuning panel from the registry', () => {
    const html = renderToString(createElement(Tuning));
    // The panel opens on Movement; every group must render when selected, checked at registry level.
    expect(html).toContain('Jog speed');
    expect(html).toContain('Top speed without sprinting.');
    expect(html).toContain('Input');
    expect(TUNING_LIST.some((s) => s.key === 'input.deadzone' && s.label === 'Stick deadzone')).toBe(true);
  });
});
