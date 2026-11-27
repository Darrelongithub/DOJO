/**
 * The power bar, drawn once. The design uses one on every pitch screen: a flare fill with a chalk
 * box around the target band. Reused rather than re-invented, so "power" looks the same in the empty
 * pitch, Combo Forge and Power Lab.
 */

export function PowerBar({
  value,
  target,
  height = 26,
}: {
  /** 0..1 */
  value: number;
  /** Zone in 0..1, drawn as the design's outlined box. Omit for no target. */
  target?: [number, number];
  height?: number;
}): React.JSX.Element {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="power-bar" style={{ height }}>
      <div className="power-fill" style={{ width: `${v * 100}%`, height }} />
      {target && (
        <div
          className="power-target"
          style={{ left: `${target[0] * 100}%`, width: `${(target[1] - target[0]) * 100}%`, height: height + 6 }}
        />
      )}
    </div>
  );
}
