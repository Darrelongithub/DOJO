/**
 * The transient line the pitch pushes at you: a goal, a correction, a reason. Short, high contrast,
 * and never on the input path. It replaces the flash state, so a screen that shows a flash cannot forget
 * to draw it.
 */

export function FlashBanner({ flash }: { flash: { text: string; kind: 'good' | 'bad' | 'info' } | null }): React.JSX.Element | null {
  if (!flash) return null;
  const colour = flash.kind === 'good' ? 'var(--good)' : flash.kind === 'bad' ? 'var(--bad)' : 'var(--chalk)';
  return (
    <div
      role="status"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        padding: '14px 18px',
        background: 'rgba(7,19,28,0.92)',
        borderTop: `3px solid ${colour}`,
        color: colour,
        font: '600 20px var(--font-text)',
      }}
    >
      {flash.text}
    </div>
  );
}
