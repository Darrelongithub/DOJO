/**
 * One face button, drawn as its PlayStation glyph in the design's colours. Original vector shapes,
 * no console branding, no logos: four shapes in four colours is all a player needs.
 */

import type { BtnId } from '../../core/contracts/index.ts';

const COLOUR: Partial<Record<BtnId, string>> = {
  circle: 'var(--btn-circle)',
  cross: 'var(--btn-cross)',
  square: 'var(--btn-square)',
  triangle: 'var(--btn-triangle)',
};

export function ButtonGlyph({ btn, down, size = 80 }: { btn: BtnId; down: boolean; size?: number }): React.JSX.Element {
  const colour = COLOUR[btn] ?? 'var(--chalk)';
  const r = size / 2 - 2;
  const inner = size * 0.22;
  const c = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${btn} button${down ? ', held' : ''}`}>
      <circle cx={c} cy={c} r={r} fill={down ? colour : 'var(--turf)'} stroke={down ? colour : 'var(--chalk)'} strokeWidth={3} />
      {btn === 'circle' && <circle cx={c} cy={c} r={inner} fill="none" stroke={down ? 'var(--ink)' : colour} strokeWidth={size * 0.075} />}
      {btn === 'cross' && (
        <path
          d={`M${c - inner * 0.75} ${c - inner * 0.75}L${c + inner * 0.75} ${c + inner * 0.75}M${c + inner * 0.75} ${c - inner * 0.75}L${c - inner * 0.75} ${c + inner * 0.75}`}
          stroke={down ? 'var(--ink)' : colour}
          strokeWidth={size * 0.075}
          fill="none"
          strokeLinecap="round"
        />
      )}
      {btn === 'square' && (
        <rect x={c - inner * 0.85} y={c - inner * 0.85} width={inner * 1.7} height={inner * 1.7} fill="none" stroke={down ? 'var(--ink)' : colour} strokeWidth={size * 0.065} />
      )}
      {btn === 'triangle' && (
        <path
          d={`M${c} ${c - inner}L${c + inner * 0.95} ${c + inner * 0.7}L${c - inner * 0.95} ${c + inner * 0.7}Z`}
          fill="none"
          stroke={down ? 'var(--ink)' : colour}
          strokeWidth={size * 0.065}
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
