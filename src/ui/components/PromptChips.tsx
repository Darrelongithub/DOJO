/**
 * Button prompts, drawn in code. The face buttons are glyphs rather than letters because a player
 * recognises a circle faster than the word "circle", and the design uses glyphs for exactly that.
 *
 * Each chip shows its own state: held (flare), waiting (dim). That is the only animation here, and it
 * is tied to the input edge, not to a timer.
 */

import type { BtnId } from '../../core/contracts/index.ts';
import { ButtonGlyph } from './ButtonGlyph.tsx';

export interface PromptChipsProps {
  buttons: BtnId[];
  held: Record<string, { down: boolean; value: number }> | null;
  size?: 'normal' | 'small';
  /** Hide which chip is next: used in the Read stage, where the name and the prompt are hidden. */
  hidden?: boolean;
}

const TEXT_LABEL: Partial<Record<BtnId, string>> = {
  l1: 'L1',
  r1: 'R1',
  l2: 'L2',
  r2: 'R2',
  l3: 'L3',
  r3: 'R3',
  dpadUp: 'D-UP',
  dpadDown: 'D-DOWN',
  dpadLeft: 'D-LEFT',
  dpadRight: 'D-RIGHT',
  share: 'SHARE',
  options: 'OPT',
};

const FACE: ReadonlySet<BtnId> = new Set<BtnId>(['cross', 'circle', 'square', 'triangle']);

export function PromptChips({ buttons, held, size = 'normal', hidden = false }: PromptChipsProps): React.JSX.Element {
  if (hidden) {
    return (
      <span className="chip pending" aria-label="Input hidden">
        ?
      </span>
    );
  }
  if (buttons.length === 0) {
    return (
      <span className="chip small" aria-label="Right stick">
        RIGHT STICK
      </span>
    );
  }
  return (
    <>
      {buttons.map((b, i) => {
        const down = held?.[b]?.down ?? false;
        return (
          <span key={`${b}-${i}`} className="row" style={{ gap: 14 }}>
            {i > 0 && <span className="plus">+</span>}
            {FACE.has(b) ? (
              <ButtonGlyph btn={b} down={down} size={size === 'normal' ? 80 : 52} />
            ) : (
              <span className={`chip ${size === 'small' ? 'small' : ''} ${down ? 'held' : 'pending'}`}>
                {TEXT_LABEL[b] ?? b.toUpperCase()}
              </span>
            )}
          </span>
        );
      })}
    </>
  );
}
