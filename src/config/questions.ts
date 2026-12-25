import { drillSchema } from '../contracts/drill';
import type { Drill, DrillInput } from '../contracts/drill';

/** A frozen moment. The right answer comes first here and is shuffled on screen. */
export interface Scene { drill: Drill; ask: string; options: readonly [string, string, string, string]; why: string }
type P = DrillInput['scenario']['players'][number];
const p = (team: 'home' | 'away') => (x: number, y: number, behaviour: P['behaviour']): P => ({ team, pos: { x, y }, behaviour });
const us = p('home'); const them = p('away');
const gk = them(51.5, 0, 'keeper'); const ours = us(-51.5, 0, 'keeper');

function scene(id: string, ask: string, options: Scene['options'], why: string, ball: [number, number], players: P[], win: Drill['win'], more: Partial<DrillInput> = {}): Scene {
  return { ask, options, why, drill: drillSchema.parse({
    v: 1, id: `dec-${id}`, title: ask, area: 'decisions', brief: why, prerequisites: [], actionIds: ['ground-pass'], strict: false, difficulty: 1, reps: 1, timeLimitS: 9, win, count: 1, start: 'open',
    side: 'home', scenario: { ball: { x: ball[0], y: ball[1] }, players }, ...more }) };
}
const defend: Partial<DrillInput> = { side: 'away', actionIds: ['jockey'], timeLimitS: 8 };

export const SCENES: readonly Scene[] = [
  scene('two-one', 'Two against one, he comes to you', ['Pass to the free man', 'Shoot from here', 'Try to beat him', 'Turn back'], 'He left his man to stop you. Draw him in, then pass.', [28, -3], [us(27.4, -3, 'user'), us(33, 8, 'static'), them(32, -1, 'press'), gk], 'passes'),
  scene('clear', 'Nobody between you and the keeper', ['Run on, then shoot early', 'Shoot from here', 'Wait for support', 'Pass back'], 'Close the distance, but shoot before he closes you.', [24, 2], [us(23.4, 2, 'user'), us(14, -8, 'static'), them(17, 6, 'press'), gk], 'goal', { actionIds: ['shot'] }),
  scene('back', 'Back to goal, he is right on you', ['Lay it off to the free man', 'Turn into him', 'Sprint forwards', 'Lob it into the box'], 'Turning into a tight marker is how you lose it. One simple pass and move.', [22, 0], [us(22.7, 0, 'user'), us(13, 5, 'static'), us(14, -9, 'static'), them(24.6, 0, 'press'), them(26, 6, 'mark')], 'passes'),
  scene('cutback', 'You are at the byline', ['Cut it back to the penalty spot', 'Shoot from the tight angle', 'Float it to the far post', 'Take on the keeper'], 'Defenders run towards goal. The space is behind them, facing the ball.', [47, -13], [us(46.4, -13, 'user'), us(40, 0, 'static'), them(47, -3, 'static'), them(46.5, 2, 'static'), them(45, -9, 'press'), gk], 'first-time', { actionIds: ['ground-pass', 'shot'] }),
  scene('switch', 'They are all on this side', ['Switch it to the far side', 'Dribble through them', 'Through ball down the middle', 'Shoot'], 'Three defenders on one side means one free man on the other.', [12, -20], [us(11.4, -20, 'user'), us(16, 17, 'static'), us(18, -14, 'static'), them(17, -20, 'press'), them(16, -12, 'mark'), them(20, -8, 'mark'), them(22, 0, 'static')], 'passes', { actionIds: ['lob-pass'] }),
  scene('runner', 'Your striker starts his run, line is high', ['Through ball now', 'Wait two more touches', 'Pass to his feet', 'Shoot from here'], 'Wait and he is offside. The pass goes as he starts, not after.', [10, 0], [us(9.4, 0, 'user'), us(20, 6, 'run'), them(21, 3, 'mark'), them(21, -6, 'static'), them(15, -2, 'press'), gk], 'passes', { actionIds: ['through-pass'] }),
  scene('own-box', 'Pressed in front of your own goal', ['Clear it or pass wide', 'Dribble out', 'Pass across the goal', 'Skill move'], 'Losing it here is a goal. Wide or long, never across.', [-40, 3], [us(-40.6, 3, 'user'), us(-36, 22, 'static'), us(-38, -8, 'static'), ours, them(-35, 1, 'press'), them(-36, -5, 'mark')], 'passes', { actionIds: ['lob-pass'] }),
  scene('blocked', 'Edge of the box, body in the way', ['One touch to the side, then shoot', 'Shoot through him', 'Lob the keeper', 'Pass back to halfway'], 'A blocked shot starts their counter. One touch opens the angle.', [36, 1], [us(35.4, 1, 'user'), us(33, 12, 'static'), them(39.5, 0.5, 'static'), them(44, -6, 'static'), gk], 'goal', { actionIds: ['shot'], timeLimitS: 7 }),
  scene('counter', 'You just won it, three of them are upfield', ['Go forward fast', 'Pass back to the keeper', 'Stop and wait', 'Shield it in the corner'], 'They need five seconds to get back. Use them.', [-6, 4], [us(-6.6, 4, 'user'), us(6, -9, 'run'), them(-14, 2, 'press'), them(-15, -7, 'press'), them(17, 0, 'static'), gk], 'beat', { actionIds: ['sprint'] }),
  scene('alone', 'He runs at you. You are the last man', ['Jockey and back off', 'Sprint straight at him', 'Slide in', 'Press Circle now'], 'Last man means delay. Every second brings help.', [-22, 2], [us(-31, 1, 'user'), us(-8, -6, 'press'), ours, them(-21.4, 2, 'attack')], 'stop', defend),
  scene('def-two', 'Two against you, he has the ball wide', ['Block the pass, let him come', 'Rush the ball', 'Mark the other man only', 'Bring the keeper out'], 'The pass kills you. Stand in it, and he has to beat you himself.', [-24, -9], [us(-33, -3, 'user'), ours, them(-23.4, -9, 'team'), them(-25, 6, 'team')], 'stop', defend),
  scene('touch-long', 'His touch is too long', ['Step in now', 'Keep jockeying', 'Switch player', 'Drop back'], 'This is the only moment the ball is nobody’s. That is when you tackle.', [-16, 0], [us(-18.6, 0.5, 'user'), us(-26, 8, 'static'), ours, them(-13.6, 0, 'attack')], 'win-ball', { ...defend, actionIds: ['standing-tackle'] }),
  scene('beaten', 'He is past your man', ['Switch to the next defender', 'Chase with the same man', 'Slide from behind', 'Hold Triangle for the keeper'], 'You will not catch him. The man in front of him can stop him.', [-18, 5], [us(-13, 6, 'user'), us(-30, 1, 'team'), us(-31, -9, 'team'), ours, them(-17.4, 5, 'attack')], 'stop', { ...defend, actionIds: ['switch-player'] }),
  scene('keeper', 'He is through, one on one with your keeper', ['Bring the keeper out early', 'Leave the keeper on his line', 'Slide from behind', 'Do nothing'], 'A keeper coming out takes away the angle. From behind you only give a penalty.', [-32, 0], [us(-28, 3, 'user'), ours, them(-31.4, 0, 'attack')], 'stop', { ...defend, actionIds: ['keeper-rush'], timeLimitS: 5 }),
  scene('winger', 'Winger on the line, box is empty', ['Show him outside', 'Dive in at once', 'Leave him, run to the box', 'Foul him'], 'Outside is a cross to nobody. Inside is a shot.', [-34, 24], [us(-41, 19, 'user'), us(-45, 2, 'static'), ours, them(-33.4, 24, 'attack')], 'stop', defend),
  scene('back-turned', 'He has his back to your goal', ['Stay behind him, do not tackle', 'Tackle through his back', 'Drop to your box', 'Switch to a striker'], 'Through his back is a foul. He cannot hurt you until he turns.', [-20, 0], [us(-23, 0, 'user'), us(-30, 6, 'static'), ours, them(-20.6, 0, 'static'), them(-10, -4, 'static')], 'stop', { ...defend, timeLimitS: 6 }),
];

/** Tactics: some you press on the D-pad, some you answer. */
export type TacticQuestion = { id: string; ask: string; why: string } & ({ tactic: string } | { options: readonly [string, string, string, string] });
export const TACTIC_QUESTIONS: readonly TacticQuestion[] = [
  { id: 't-trap', ask: 'Set the offside trap', tactic: 'offside-trap', why: 'D-pad up, then up.' },
  { id: 't-press', ask: 'Call a team press', tactic: 'team-press', why: 'D-pad up, then left.' },
  { id: 't-extra', ask: 'Add an extra striker', tactic: 'extra-striker', why: 'D-pad up, then right.' },
  { id: 't-box', ask: 'Get them in the box', tactic: 'get-in-box', why: 'D-pad up, then down.' },
  { id: 't-def', ask: 'Go defending', tactic: 'defending', why: 'D-pad right, then left.' },
  { id: 't-att', ask: 'Go attacking', tactic: 'attacking', why: 'D-pad right, then right.' },
  { id: 't-def-now', ask: '88th minute, 1-0 up. Set your team', tactic: 'defending', why: 'Protect it: Defending, D-pad right then left.' },
  { id: 't-att-now', ask: '80th minute, 0-1 down. Set your team', tactic: 'attacking', why: 'You need a goal: Attacking, D-pad right then right.' },
  { id: 't-cross-now', ask: 'You are about to cross and the box is empty', tactic: 'get-in-box', why: 'Get in the box: D-pad up then down, before you cross.' },
  { id: 't-win-back', ask: 'They just took a bad touch deep in their half', tactic: 'team-press', why: 'Press when they are off balance: D-pad up then left.' },
  { id: 't-high-press', ask: 'They press you with everyone. What beats it?', options: ['Quick passes, then behind them', 'Dribble out of it', 'Go slower', 'Only play to the wings'], why: 'If everyone presses, nobody is behind. One or two quick passes and you are through.' },
  { id: 't-bus', ask: 'They park everyone in the box. What now?', options: ['Move it side to side, shoot from range', 'Force it through the middle', 'Cross every time', 'Sit back too'], why: 'Side to side pulls gaps open. Do not run into a wall.' },
  { id: 't-counter', ask: 'They keep scoring on the counter. Fix it', options: ['Keep two men behind the ball', 'Press higher', 'Extra striker', 'Offside trap all game'], why: 'They need space behind you. Do not give it away.' },
  { id: 't-wide', ask: 'They attack only down the wings', options: ['Use a back five or wide midfielders', 'Play more strikers', 'Narrow the midfield', 'Offside trap'], why: 'Match their numbers out wide, then the cross is contested.' },
  { id: 't-press-tired', ask: 'You have pressed for 30 minutes. What happens?', options: ['Your players tire and leave gaps', 'They tire first', 'Nothing', 'Your keeper gets better'], why: 'Pressing is for moments, not whole matches.' },
  { id: 't-451', ask: 'Which shape protects a lead best?', options: ['4-5-1: a full midfield', '4-2-4: four up front', '3-4-3: wide and open', '4-3-3 with everyone forward'], why: 'Five in midfield closes the passes into your box.' },
  { id: 't-narrow', ask: 'They play through the middle every time', options: ['Pack the centre, let them go wide', 'Mark the wingers', 'Push the full backs up', 'Attack with everyone'], why: 'Make them do what they do not like. Wide is further from goal.' },
  { id: 't-when', ask: 'When do you change tactics?', options: ['After the same thing hurts you twice', 'After every goal', 'Never', 'Only at half time'], why: 'Once is luck, twice is a pattern.' },
];
