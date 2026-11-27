/**
 * The "your attempt over the ideal" widget. Two ball paths in the design's language: chalk dashed for
 * the ideal, flare for what actually happened, on a small pitch-shaped frame.
 *
 * It exists because the brief asks for the attempt to be shown over the ideal after each rep, and a
 * number alone does not do that. No smoothing, no animation on the input path.
 */

export interface GhostLineProps {
  /** The ideal ball path, in metres. */
  ideal?: { x: number; y: number }[];
  /** The attempt, in metres. */
  path: { x: number; y: number }[];
  idealLabel?: string;
  label?: string;
}

const W = 320;
const H = 132;

function mapPath(path: { x: number; y: number }[]): string {
  if (path.length === 0) return '';
  // Fit both axes to the box with a little padding, using the pitch's own proportions when possible.
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(4, maxX - minX);
  const spanY = Math.max(4, maxY - minY);
  return path
    .map((p, i) => {
      const x = 14 + ((p.x - minX) / spanX) * (W - 28);
      const y = H - 14 - ((p.y - minY) / spanY) * (H - 28);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

export function GhostLine({ ideal, path, idealLabel = 'Ideal', label = 'Yours' }: GhostLineProps): React.JSX.Element {
  return (
    <div className="col" style={{ gap: 6 }}>
      <div style={{ position: 'relative', background: 'var(--turf)', width: '100%', maxWidth: W, height: H }}>
        <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Your ball path compared with the ideal line">
          <rect x={0} y={0} width={W} height={H} fill="none" />
          {ideal && ideal.length > 1 && (
            <path d={mapPath(ideal)} fill="none" stroke="var(--chalk)" strokeWidth={3} strokeDasharray="4 10" strokeLinecap="round" />
          )}
          <path d={mapPath(path)} fill="none" stroke="var(--flare)" strokeWidth={4} strokeLinecap="round" />
          {path.length > 0 && (() => {
            const first = path[0]!;
            void first;
            return null;
          })()}
        </svg>
      </div>
      <div className="row" style={{ gap: 16 }}>
        {ideal && ideal.length > 1 && (
          <span className="tiny">
            <span style={{ display: 'inline-block', width: 18, height: 3, background: 'var(--chalk)', marginRight: 6, verticalAlign: 'middle' }} />
            {idealLabel}
          </span>
        )}
        <span className="tiny">
          <span style={{ display: 'inline-block', width: 18, height: 3, background: 'var(--flare)', marginRight: 6, verticalAlign: 'middle' }} />
          {label}
        </span>
      </div>
    </div>
  );
}
