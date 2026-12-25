import { BUTTONS } from '../contracts/input';
import type { InputEvent, Vec } from '../contracts/input';
import type { MoveMod } from '../config/moves';
import type { InputSession } from '../input/session';
import { MoveSpotter } from '../input/moves';
import { DT } from '../sim/body';
import type { Match, MatchEvent } from '../sim/match';
import { KICKS } from '../sim/kicks';
import { TacticPad } from '../coach/tactics';
import { MatchView, posesOf } from './matchview';
import type { Extras, Pose } from './matchview';
import type { Sound } from './sound';

export interface Playable { readonly match: Match; step(stick: Vec, sprint: boolean): MatchEvent[] }

/** Joins the pad to a running match and puts it on screen. Knows nothing about drills, bosses or scores. */
export class Field {
  readonly view = new MatchView();
  readonly tactics = new TacticPad();
  /** Set to hold the picture still, as in the decision scenes. */
  frozen = false;
  private game: Playable | null = null;
  private current: Match | null = null;
  private was: Pose | null = null;
  private owed = 0;
  private last = 0;
  private freeze = 0;
  private held = new Map<number, string>();
  private readonly spotter = new MoveSpotter();
  private listen: (e: MatchEvent) => void = () => undefined;

  constructor(private readonly session: InputSession, private readonly sound: Sound) {}

  open(game: Playable, listen: (e: MatchEvent) => void): void {
    this.game = game; this.listen = listen; this.current = null; this.owed = 0; this.last = performance.now(); this.freeze = 0; this.frozen = false;
    this.held.clear(); this.tactics.reset();
    this.sync();
  }
  close(): void { this.game = null; this.current = null; }
  get playing(): boolean { return this.game !== null; }

  onEvent(e: InputEvent): void {
    const m = this.game?.match;
    if (!m || this.frozen) return;
    if (e.type === 'press' && ['up', 'down', 'left', 'right'].includes(e.button)) { const t = this.tactics.press(e.button, e.t); if (t) m.plan = t.apply(m.plan, m.now); return; }
    if (e.type === 'actionStart') {
      if (e.actionId === 'manual-switch') { const { right } = this.session.engine; if (m.me.keeper) m.dive(m.me, right); else m.switchDirection(right); return; }
      if (e.supersedes === undefined && !KICKS[e.actionId]) this.held.set(e.seq, e.actionId);
      m.command({ type: 'start', seq: e.seq, actionId: e.actionId, ...(e.supersedes === undefined ? {} : { supersedes: e.supersedes }) });
    } else if (e.type === 'actionEnd') { this.held.delete(e.seq); m.command({ type: 'end', seq: e.seq, holdMs: e.holdMs, cancelled: e.cancelled }); }
  }

  /** Every pad sample, because a flick can be over between two frames. */
  onSample(t: number): void {
    const m = this.game?.match;
    if (!m || this.frozen || m.owner !== m.me || !m.attacking) { this.spotter.reset(); return; }
    const { engine } = this.session;
    const mods = new Set<MoveMod>((['l1', 'r1', 'l2'] as const).filter((b) => (engine.values[BUTTONS.indexOf(b)] ?? 0) >= 0.25));
    const quarters = ((Math.round((m.me.facing + Math.PI / 2) / (Math.PI / 2)) % 4) + 4) % 4;
    const move = this.spotter.step(t, quarters, engine.left, engine.right, mods);
    if (move) m.skill(move.id);
  }

  frame(paused: boolean, extra: Extras = {}): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const { game } = this;
    if (!game) return;
    this.tactics.tick(now);
    if (!paused && !this.frozen) {
      const wait = Math.min(this.freeze, dt);
      this.freeze -= wait; this.owed += dt - wait;
      const { engine } = this.session;
      while (this.owed >= DT) {
        this.owed -= DT;
        this.was = posesOf(game.match);
        const events = game.step(engine.left, (engine.values[BUTTONS.indexOf('r2')] ?? 0) >= 0.25);
        this.sync();
        for (const e of events) { this.feel(e, game.match); this.listen(e); }
        if (this.game !== game) return;
      }
    }
    this.sound.volume = game.match.tuning.volume / 100;
    if (this.was) this.view.show(game.match, this.was, Math.min(1, this.owed / DT), dt, extra);
  }

  /** New rep, or the ball changed hands. */
  private sync(): void {
    const m = this.game?.match;
    if (!m) return;
    if (m !== this.current) {
      this.current = m; this.was = posesOf(m); this.spotter.reset();
      // Still holding L2 from the last rep? Then you are still jockeying.
      for (const [seq, actionId] of this.held) m.command({ type: 'start', seq, actionId });
    }
    const want = m.attacking ? 'attack' : 'defend';
    if (this.session.engine.context !== want) this.session.setContext(want);
  }

  private feel(e: MatchEvent, m: Match): void {
    const { sound, view, session } = this;
    switch (e.type) {
      case 'kick':
        sound.kick(e.power * (e.user ? 1 : 0.5));
        if (e.user) {
          session.rumble(0.2 + e.power * 0.6, 0.3, e.actionId === 'power-shot' ? 180 : 70);
          if (KICKS[e.actionId]?.kind === 'shot' && e.power > 0.6) { this.freeze = m.tuning.hitStop / 1000; view.shake(0.4); }
        }
        return;
      case 'goal': sound.goal(); view.ripple(e.speed, e.y, Math.sign(m.ball.pos.x)); view.shake(0.8); session.rumble(1, 0.8, 350); return;
      case 'save': sound.board(); return;
      case 'post': sound.post(); view.shake(0.5); return;
      case 'tackle': if (e.user) { session.rumble(e.won ? 0.7 : 0.2, 0.4, 100); if (e.won) sound.board(); } return;
      case 'gain': if (e.team === 1 && e.from === 0) session.rumble(0.3, 0.6, 90); return;
      case 'foul': case 'offside': case 'whistle': sound.whistle(); return;
      case 'touch': sound.touch(e.hard); return;
      case 'bounce': sound.bounce(e.speed); return;
      default: return;
    }
  }
}

/** What to shout about an event, or null when it speaks for itself. */
export function callOut(e: MatchEvent, nameOf: (id: string) => string): [string, string] | null {
  switch (e.type) {
    case 'kick': return e.user ? [e.header ? 'Header' : nameOf(e.actionId), `${Math.round(e.power * 100)}% power${e.firstTime && !e.header ? ', first time' : ''}`] : null;
    case 'goal': return e.team === 0 ? ['Goal', e.header ? 'Header' : nameOf(e.actionId)] : ['They score', 'Look at who was free'];
    case 'save': return [e.team === 0 ? 'Your keeper saves it' : 'Saved', e.caught ? 'Caught' : 'Pushed away'];
    case 'tackle': return e.user ? [e.won ? 'Won it' : 'Missed', e.why] : null;
    case 'foul': return [e.penalty ? 'Penalty' : 'Foul', e.team === 0 ? 'Given away by you' : 'To you'];
    case 'skill': return [nameOf(e.id), e.worked ? 'Left him behind' : e.why];
    case 'fake': return ['Fake', e.worked ? 'He bought it' : 'Nobody near enough to fool'];
    case 'offside': return ['Offside', e.team === 0 ? 'He went too early. Hold the pass, or curve the run' : 'Good line'];
    case 'post': return ['Off the frame', ''];
    case 'tooLate': return [nameOf(e.actionId), 'Too late, the ball had gone'];
    case 'gain': return e.team === 1 && e.from === 0 ? [e.how === 'intercept' ? 'Cut out' : 'Lost it', ''] : e.team === 0 && e.from === 1 && e.how === 'intercept' ? ['Read it', 'You cut the pass out'] : null;
    default: return null;
  }
}
