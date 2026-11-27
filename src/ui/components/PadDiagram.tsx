/**
 * The controller, drawn in code. Not an image of a DualShock: an original, deliberately simple
 * shape with our own layout, so nothing is traced from a product photo.
 *
 * Every element is driven by live input. Digital buttons grow a filled core when down, triggers
 * show analog depth as a vertical fill, sticks show a dot at their real position scaled by the
 * deadzone ring. This is the Pad Lab's honesty test: if it lights up, the input registered.
 */

import type { BtnId, InputFrame } from '../../core/contracts/index.ts';

export interface PadDiagramProps {
  frame: InputFrame | null;
  deadzone: number;
  highlight?: Set<BtnId>;
  width?: number;
}

const LABELS: Record<BtnId, string> = {
  cross: '✕',
  circle: '◯',
  square: '□',
  triangle: '△',
  l1: 'L1',
  r1: 'R1',
  l2: 'L2',
  r2: 'R2',
  share: 'SHARE',
  options: 'OPT',
  l3: 'L3',
  r3: 'R3',
  dpadUp: '▲',
  dpadDown: '▼',
  dpadLeft: '◀',
  dpadRight: '▶',
  touchpad: 'PAD',
};

export function PadDiagram({ frame, deadzone, highlight, width = 760 }: PadDiagramProps): React.JSX.Element {
  const b = (id: BtnId): { down: boolean; value: number } => frame?.buttons[id] ?? { down: false, value: 0 };
  const on = (id: BtnId): boolean => b(id).down || Boolean(highlight?.has(id));

  const face = (
    id: BtnId,
    cx: number,
    cy: number,
    colour: string,
  ): React.JSX.Element => (
    <g>
      <circle cx={cx} cy={cy} r={20} fill={on(id) ? colour : '#1b242c'} stroke={colour} strokeWidth={2} />
      <text
        x={cx}
        y={cy + 6}
        textAnchor="middle"
        fontSize={18}
        fontFamily="var(--mono)"
        fill={on(id) ? '#04120e' : colour}
        style={{ pointerEvents: 'none', userSelect: 'none' }}
      >
        {LABELS[id]}
      </text>
    </g>
  );

  const shoulder = (id: BtnId, x: number, y: number): React.JSX.Element => {
    const st = b(id);
    const isTrigger = id === 'l2' || id === 'r2';
    return (
      <g>
        <rect x={x} y={y} width={104} height={38} rx={12} fill={st.down ? 'rgba(70,245,192,0.22)' : '#182027'} stroke={st.down ? 'var(--accent)' : '#2b3640'} strokeWidth={2} />
        {isTrigger && (
          <rect x={x + 3} y={y + 35 - 32 * Math.max(0.02, st.value)} width={98} height={32 * Math.max(0.02, st.value)} rx={9} fill="rgba(70,245,192,0.45)" />
        )}
        <text x={x + 52} y={y + 25} textAnchor="middle" fontSize={15} fontFamily="var(--mono)" fill={st.down ? '#04120e' : '#9fb0bb'}>
          {LABELS[id]}
        </text>
      </g>
    );
  };

  const dpad = (cx: number, cy: number): React.JSX.Element => {
    const arm = 15;
    const th = 14;
    const seg = (id: BtnId, x: number, y: number, w: number, h: number): React.JSX.Element => (
      <g>
        <rect x={x} y={y} width={w} height={h} rx={3} fill={on(id) ? 'var(--accent)' : '#1b242c'} stroke="#2b3640" />
        <text x={x + w / 2} y={y + h / 2 + 5} textAnchor="middle" fontSize={12} fill={on(id) ? '#04120e' : '#6d7d88'} fontFamily="var(--mono)">
          {LABELS[id]}
        </text>
      </g>
    );
    return (
      <g>
        {seg('dpadUp', cx - th / 2, cy - arm - th + 2, th, th)}
        {seg('dpadDown', cx - th / 2, cy + arm - 2, th, th)}
        {seg('dpadLeft', cx - arm - th + 2, cy - th / 2, th, th)}
        {seg('dpadRight', cx + arm - 2, cy - th / 2, th, th)}
      </g>
    );
  };

  const stick = (cx: number, cy: number, x: number, y: number, clickId: BtnId, name: string): React.JSX.Element => {
    const r = 40;
    const inner = r * 0.62;
    const dx = x * inner;
    const dy = y * inner;
    return (
      <g>
        <circle cx={cx} cy={cy} r={r + 5} fill="#0d1319" stroke="#243039" strokeWidth={2} />
        <circle cx={cx} cy={cy} r={r * deadzone} fill="none" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 4" />
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.06)" />
        <circle cx={cx + dx} cy={cy + dy} r={14} fill={on(clickId) ? 'var(--accent)' : '#2c3944'} stroke={on(clickId) ? 'var(--accent)' : '#46545f'} strokeWidth={2} />
        <circle cx={cx + dx} cy={cy + dy} r={5} fill={on(clickId) ? '#04120e' : '#7d8b96'} />
        <text x={cx} y={cy + r + 22} textAnchor="middle" fontSize={11} fill="#6d7d88" fontFamily="var(--mono)" letterSpacing="1px">
          {name}
          {on(clickId) ? ' · DOWN' : ''}
        </text>
      </g>
    );
  };

  const lx = frame?.left.x ?? 0;
  const ly = frame?.left.y ?? 0;
  const rx = frame?.right.x ?? 0;
  const ry = frame?.right.y ?? 0;

  return (
    <svg className="pad-svg" viewBox="0 0 760 430" width={width} role="img" aria-label="Live controller state">
      {/* body */}
      <path
        d="M190 60 h380 c40 0 70 30 78 70 l30 150 c8 40 -18 80 -62 80 c-34 0 -55 -18 -74 -44 l-24 -34 c-10 -14 -28 -22 -46 -22 h-142 c-18 0 -36 8 -46 22 l-24 34 c-19 26 -40 44 -74 44 c-44 0 -70 -40 -62 -80 l30 -150 c8 -40 38 -70 78 -70 z"
        fill="#101820"
        stroke="#243039"
        strokeWidth={3}
      />
      {/* touchpad */}
      <rect x={310} y={78} width={140} height={58} rx={10} fill={on('touchpad') ? 'rgba(70,245,192,0.2)' : '#151d24'} stroke="#2b3640" />
      <text x={380} y={112} textAnchor="middle" fontSize={11} fill="#6d7d88" fontFamily="var(--mono)">
        {LABELS.touchpad}
      </text>
      {/* share / options */}
      <rect x={252} y={88} width={44} height={20} rx={6} fill={on('share') ? 'var(--accent)' : '#182027'} stroke="#2b3640" />
      <text x={274} y={102} textAnchor="middle" fontSize={9} fill={on('share') ? '#04120e' : '#6d7d88'} fontFamily="var(--mono)">
        {LABELS.share}
      </text>
      <rect x={464} y={88} width={44} height={20} rx={6} fill={on('options') ? 'var(--accent)' : '#182027'} stroke="#2b3640" />
      <text x={486} y={102} textAnchor="middle" fontSize={9} fill={on('options') ? '#04120e' : '#6d7d88'} fontFamily="var(--mono)">
        {LABELS.options}
      </text>

      {/* shoulders: back row is L1/R1, front row is L2/R2 */}
      {shoulder('l1', 132, 26)}
      {shoulder('r1', 524, 26)}
      {shoulder('l2', 132, 68)}
      {shoulder('r2', 524, 68)}

      {/* d-pad */}
      {dpad(232, 250)}

      {/* face buttons */}
      {face('triangle', 528, 208, '#6fe3ff')}
      {face('circle', 568, 250, '#ff8aa0')}
      {face('square', 488, 250, '#c8a6ff')}
      {face('cross', 528, 292, '#9df0c9')}

      {/* sticks */}
      {stick(310, 300, lx, ly, 'l3', 'L3 LEFT STICK')}
      {stick(452, 300, rx, ry, 'r3', 'R3 RIGHT STICK')}

      {/* centre marks */}
      <circle cx={380} cy={250} r={5} fill="#22303a" />
    </svg>
  );
}
