// Feedback meant for one person only (hit markers, damage, ringing ears).
// `tell` plays it here, or hands it to the network if that person is a remote player.
import { G } from './g.js';

export const CUES = {
  hit: (head, dead) => { G.hud?.hitmarker(head, dead); G.audio?.hit(head, dead); },
  hurt: (by, amount) => { G.hud?.hurt(by, amount); G.audio?.hurt(); G.view?.flinch(amount); },
  stuck: () => G.hud?.feedText('STUCK'),
  ring: (s) => G.audio?.ringing(s),
  blind: () => G.hud?.hitmarker(false, false),
};

export function tell(actor, cue, ...args) {
  if (actor.isPlayer) {
    G.mute++; // personal, so the host must not broadcast it
    CUES[cue](...args);
    G.mute--;
  } else if (actor.net) G.online?.cue(actor, cue, args);
}
