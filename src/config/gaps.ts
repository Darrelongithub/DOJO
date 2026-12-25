export interface Gap { gap: string; doing: string; status: 'closed' | 'partly' | 'open' }
/** Honest list of where DOJO and the real game differ. */
export const GAPS: readonly Gap[] = [
  { gap: 'EA’s physics and animation timing', doing: 'Every feel number is a slider. Compare on match night, then tune. Timing-critical things (tackles, first-time shots) still need the real game.', status: 'open' },
  { gap: 'Player attributes and PlayStyles', doing: 'Everyone here has the same body. Learn the idea here, the player at your mate’s.', status: 'open' },
  { gap: 'Human opponents', doing: 'Four AI styles, and one that learns your habits. Your mate is still weirder than code. Log the matches.', status: 'partly' },
  { gap: 'Camera and visuals', doing: 'Side camera like the broadcast one is the default. Change it in Settings.', status: 'partly' },
  { gap: 'Game updates and new versions', doing: 'Controls are a file you can swap. Checked against fifplay’s FC 27 list on 25 Dec 2026. Check again after big updates.', status: 'partly' },
  { gap: 'Skill move names and inputs', doing: 'All 110 from launch photos of the game’s own list, compared with four guides. Community-verified: confirm them in FC 27’s own skill moves list. Which inputs count as clean here is our guess.', status: 'partly' },
  { gap: 'Off-Balance Dribbling', doing: 'Not trained. EA says it is only on PS5, Xbox Series, PC and Switch 2, so not on PS4. If your mate has a PS5, ask to try it there.', status: 'open' },
  { gap: 'Defenders no longer tackle for you', doing: 'New in FC 27, so your team-mates here do not tackle for you when you hold off, and defending comes first in your plan.', status: 'closed' },
  { gap: 'Curved runs, Pass and follow, Avoidance', doing: 'All three work on the pitch: tap L1 + R1, L1 + R1 + Cross, and hold R1 as a corner comes in. How far runs go is our guess.', status: 'partly' },
  { gap: 'Corner routines on the D-pad', doing: 'Not simulated. In the game: D-pad down, then up far post, down near post, left edge of the box, right crowd the keeper.', status: 'open' },
  { gap: 'Second kickers, moving the wall', doing: 'Not simulated. Free kicks here are one taker and a wall that stands still.', status: 'open' },
  { gap: 'Keeper buttons', doing: 'Diving and rushing out are trained. Moving the keeper with R3 is not.', status: 'open' },
  { gap: 'Weak foot, tiredness, weather, referees', doing: 'Not simulated.', status: 'open' },
  { gap: 'Screen and pad delay', doing: 'Your laptop and your mate’s TV differ. Expect timings to shift a little; the first ten minutes there are for that.', status: 'open' },
];
