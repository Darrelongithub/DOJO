/**
 * The frozen moment for the `read` and `pressure` stages. Drawn from the same scene data the scenario
 * declares, in the same visual language as the live pitch, so the player is reading the same picture
 * they will see when it is live.
 *
 * This is deliberately a still: the brief's Read stage is about choosing, and a moving picture would
 * add time pressure the `read` stage does not want. The `pressure` stage gets its pressure from the
 * clock and the closing markers, not from animation.
 */

import type { Scenario } from '../../core/contracts/index.ts';

const W = 900;
const H = 470;

/** Same projection idea as the live renderer: far touchline inset, near touchline wide. */
function project(x: number, y: number): { x: number; y: number } {
  const u = y / 68;
  const v = x / 105;
  const leftTop = W * 0.12;
  const rightTop = W * 0.88;
  const topY = H * 0.1;
  const bottomY = H * 0.92;
  const sx = leftTop + (rightTop - leftTop) * u;
  const ex = W - leftTop + (rightTop - leftTop) * u;
  const px = sx + (ex - sx) * v;
  const py = topY + (bottomY - topY) * v;
  return { x: px, y: py };
}

export function ScenarioPitch({ scenario, pressure }: { scenario: Scenario; pressure?: boolean }): React.JSX.Element {
  const s = scenario.scene;
  const me = project(s.player.x, s.player.y);
  return (
    <svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label={`Frozen moment: ${scenario.prompt}`}
    >
      {/* turf with mowing stripes */}
      <rect x={0} y={0} width={W} height={H} fill="var(--turf)" />
      {Array.from({ length: 10 }, (_, i) => {
        if (i % 2 === 0) return null;
        const x0 = (105 / 10) * i;
        const x1 = (105 / 10) * (i + 1);
        const a = project(x0, 0);
        const b = project(x1, 0);
        const c = project(x1, 68);
        const d = project(x0, 68);
        return (
          <path
            key={i}
            d={`M${a.x} ${a.y}L${b.x} ${b.y}L${c.x} ${c.y}L${d.x} ${d.y}Z`}
            fill="var(--turf-2)"
            opacity={0.6}
          />
        );
      })}

      {/* the box and goal, since every scenario is in the final third */}
      {(() => {
        const pts = [
          project(88.5, 34 - 20.16),
          project(105, 34 - 20.16),
          project(105, 34 + 20.16),
          project(88.5, 34 + 20.16),
        ];
        return (
          <path
            d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join('') + 'Z'}
            fill="none"
            stroke="var(--chalk)"
            strokeOpacity={0.65}
            strokeWidth={3}
          />
        );
      })()}
      {(() => {
        const g1 = project(105, 34 - 3.66);
        const g2 = project(105, 34 + 3.66);
        const g3 = project(107.5, 34 + 3.66);
        const g4 = project(107.5, 34 - 3.66);
        return (
          <path
            d={`M${g1.x} ${g1.y}L${g2.x} ${g2.y}L${g3.x} ${g3.y}L${g4.x} ${g4.y}Z`}
            fill="rgba(234,242,236,0.10)"
            stroke="var(--chalk)"
            strokeOpacity={0.8}
            strokeWidth={3}
          />
        );
      })()}

      {/* passing lanes the coach expects to be considered */}
      {(s.lanes ?? []).map((l, i) => {
        const a = project(l.from.x, l.from.y);
        const b = project(l.to.x, l.to.y);
        return (
          <g key={i}>
            <path d={`M${a.x} ${a.y}L${b.x} ${b.y}`} stroke="var(--info)" strokeOpacity={0.5} strokeWidth={3} strokeDasharray="6 8" />
          </g>
        );
      })}

      {/* teammates */}
      {s.teammates.map((t, i) => {
        const p = project(t.x, t.y);
        return <circle key={i} cx={p.x} cy={p.y} r={16} fill="var(--chalk)" opacity={0.85} />;
      })}

      {/* keeper */}
      {s.keeper && (() => {
        const p = project(s.keeper.x, s.keeper.y);
        return <circle cx={p.x} cy={p.y} r={16} fill="var(--good)" />;
      })()}

      {/* defenders, with a closing arc when the pressure stage says they are moving */}
      {s.defenders.map((d, i) => {
        const p = project(d.x, d.y);
        const isClosing = pressure && d.closing;
        return (
          <g key={i}>
            {isClosing && <circle cx={p.x} cy={p.y} r={34} fill="none" stroke="var(--bad)" strokeWidth={4} strokeDasharray="5 6" />}
            <circle cx={p.x} cy={p.y} r={18} fill="var(--chalk)" />
          </g>
        );
      })}

      {/* you, always the flare marker */}
      <circle cx={me.x} cy={me.y} r={26} fill="var(--flare)" />
      <circle cx={me.x} cy={me.y} r={40} fill="none" stroke="var(--flare)" strokeWidth={3} />
      {/* facing tick */}
      <path
        d={`M${me.x} ${me.y}L${me.x + Math.cos(s.player.facing) * 54} ${me.y + Math.sin(s.player.facing) * 54}`}
        stroke="var(--flare)"
        strokeWidth={4}
        opacity={0.9}
      />
      {/* ball */}
      {(() => {
        const b = project(s.ball.x, s.ball.y);
        return (
          <g>
            <ellipse cx={b.x + 4} cy={b.y + 6} rx={10} ry={4} fill="rgba(0,0,0,0.4)" />
            <circle cx={b.x} cy={b.y} r={9} fill="var(--chalk)" stroke="var(--ink)" strokeWidth={2} />
          </g>
        );
      })()}

      <text x={me.x} y={me.y + 66} textAnchor="middle" fontFamily="Barlow, sans-serif" fontSize={18} fontWeight={600} fill="var(--flare)">
        You
      </text>
    </svg>
  );
}
