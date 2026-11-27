/**
 * App shell and hash routing.
 *
 * The nav is the design's top bar, not a sidebar: the design screens all put navigation across the top and
 * give the pitch the height. Routes are strings so `forge:<skill>` can carry its skill without a router.
 */

import { useEffect, useState } from 'react';
import { Home } from './screens/Home.tsx';
import { SkillMap } from './screens/SkillMap.tsx';
import { ComboForge } from './screens/ComboForge.tsx';
import { FreePitch } from './screens/FreePitch.tsx';
import { PadLab } from './screens/PadLab.tsx';
import { Controls } from './screens/Controls.tsx';
import { Tuning } from './screens/Tuning.tsx';
import { GapLedger, MissingScreen } from './screens/Placeholders.tsx';
import { Coach } from './screens/Coach.tsx';
import { DataScreen } from './screens/Data.tsx';
import { useServerHealth } from './screens/Placeholders.tsx';

const ROUTES = ['home', 'train', 'drill', 'film', 'ledger', 'padlab', 'controls', 'tuning', 'forge', 'coach', 'data'] as const;
type Route = (typeof ROUTES)[number];

function parse(hash: string): { route: Route; arg: string } {
  const raw = hash.replace(/^#\/?/, '');
  const [head, ...rest] = raw.split(':');
  const route = (ROUTES as readonly string[]).includes(head ?? '') ? (head as Route) : 'home';
  return { route, arg: rest.join(':') };
}

export function App(): React.JSX.Element {
  const [state, setState] = useState(() => parse(typeof window === 'undefined' ? '' : window.location.hash));

  useEffect(() => {
    const on = (): void => setState(parse(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const go = (next: string): void => {
    window.location.hash = next;
    setState(parse(next));
    window.scrollTo(0, 0);
  };

  const { route, arg } = state;
  const navItem = (id: string, label: string): React.JSX.Element => (
    <button className="nav-item" aria-current={route === id ? 'page' : undefined} onClick={() => go(id)}>
      {label}
    </button>
  );

  return (
    <div className="app">
      <nav className="top-nav">
        <button className="logo" onClick={() => go('home')} aria-label="DOJO home">
          DOJO<span>.</span>
        </button>
        <div className="nav-items">
          {navItem('home', 'Train')}
          {navItem('train', 'Skill map')}
          {navItem('coach', 'Coach')}
          {navItem('drill', 'Empty pitch')}
          {navItem('film', 'Film Room')}
          {navItem('ledger', 'Gap ledger')}
          {navItem('padlab', 'Pad Lab')}
          {navItem('controls', 'Controls')}
          {navItem('tuning', 'Tuning')}
          {navItem('data', 'Data')}
        </div>
        <PadState />
      </nav>
      <main className="main">
        {route === 'home' && <Home go={go} />}
        {route === 'train' && <SkillMap go={(id) => go(id)} />}
        {route === 'coach' && <Coach go={go} />}
        {route === 'data' && <DataScreen />}
        {route === 'forge' && <ComboForge skillId={arg || 'finesseShot'} go={go} />}
        {route === 'drill' && <FreePitch />}
        {route === 'film' && (
          <MissingScreen
            title="Film Room"
            go={go}
            what="Your phone or capture card records the match; DOJO lines up the moments that matter, at 5 frames a second, next to the same moment in its own pitch."
            needs={[
              'A clip actually recorded on your PS4 and brought here, so the importer can be tested against a real file rather than a sample.',
              'A frame-accurate seek check: 5 fps means one frame every 200 ms, and that has to be exact or the notes are nonsense.',
              'An honest limit: the clip shows what happened, never which button you pressed.',
            ]}
            works={[
              'The live pitch, the five-stage loop and the empty pitch all run now.',
              'The match journal is not built, so nothing claims to have been checked yet.',
            ]}
          />
        )}
        {route === 'ledger' && <GapLedger />}
        {route === 'padlab' && <PadLab />}
        {route === 'controls' && <Controls />}
        {route === 'tuning' && <Tuning />}
      </main>
      <ServerBadge />
    </div>
  );
}

/** Pad state in the top bar: the design puts it there, and it is the first thing that goes wrong. */
function PadState(): React.JSX.Element {
  const [live, setLive] = useState(false);
  useEffect(() => {
    const update = (): void => {
      const pads = navigator.getGamepads?.() ?? [];
      setLive(Array.from(pads).some((p) => p && p.connected));
    };
    update();
    window.addEventListener('gamepadconnected', update);
    window.addEventListener('gamepaddisconnected', update);
    const t = window.setInterval(update, 1500);
    return () => {
      window.removeEventListener('gamepadconnected', update);
      window.removeEventListener('gamepaddisconnected', update);
      window.clearInterval(t);
    };
  }, []);
  return (
    <div className="pad-state">
      <span className={`dot ${live ? 'live' : 'wait'}`} />
      {live ? 'Pad connected' : 'Press any button'}
    </div>
  );
}

/** The local coach server, stated plainly: it is optional and the app works without it. */
function ServerBadge(): React.JSX.Element {
  const h = useServerHealth();
  if (!h.checked) return <span className="server-badge tiny">checking coach…</span>;
  if (!h.ok) return <span className="server-badge tiny">coach server off · drills still work</span>;
  const which = [h.groq && 'Groq', h.gemini && 'Gemini'].filter(Boolean).join(' + ');
  return <span className="server-badge tiny">{which ? `coach: ${which} key found` : 'coach: no key · rules only'}</span>;
}
