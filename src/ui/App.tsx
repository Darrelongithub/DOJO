import { useEffect, useState } from 'react';
import { Home } from './screens/Home.tsx';
import { PadLab } from './screens/PadLab.tsx';
import { Controls } from './screens/Controls.tsx';
import { Tuning } from './screens/Tuning.tsx';

type ScreenId = 'home' | 'padlab' | 'controls' | 'tuning';

const SCREENS: { id: ScreenId; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'padlab', label: 'Pad Lab' },
  { id: 'controls', label: 'Controls' },
  { id: 'tuning', label: 'Tuning' },
];

/** Hash routing: no dependency, and a refresh keeps your place. */
function useHashRoute(): [ScreenId, (id: string) => void] {
  const read = (): ScreenId => {
    const h = window.location.hash.replace('#', '');
    return (SCREENS.find((s) => s.id === h)?.id ?? 'home') as ScreenId;
  };
  const [id, setId] = useState<ScreenId>(read);
  useEffect(() => {
    const on = (): void => setId(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = (next: string): void => {
    window.location.hash = next;
    setId((SCREENS.find((s) => s.id === next)?.id ?? 'home') as ScreenId);
  };
  return [id, go];
}

export function App(): React.JSX.Element {
  const [screen, go] = useHashRoute();

  return (
    <div className="app">
      <nav className="nav" aria-label="Main">
        <div className="brand">
          DO<span>JO</span>
        </div>
        <div className="brand-sub">Football trainer</div>
        {SCREENS.map((s) => (
          <button
            key={s.id}
            className="nav-btn"
            aria-current={screen === s.id ? 'page' : undefined}
            onClick={() => go(s.id)}
          >
            <span className="dot" />
            {s.label}
          </button>
        ))}
        <div className="nav-foot">
          Phase 1: input layer.
          <br />
          Keyboard fallback: WASD + J K L I.
          <br />
          Keys do not replace a pad. Plug it in.
        </div>
      </nav>
      <main className="main">
        {screen === 'home' && <Home go={go} />}
        {screen === 'padlab' && <PadLab />}
        {screen === 'controls' && <Controls />}
        {screen === 'tuning' && <Tuning />}
      </main>
    </div>
  );
}
