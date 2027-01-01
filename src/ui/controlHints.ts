/**
 * One rule for which controls the player has, so the menu and Zen name the same ones.
 * 'touch' is a phone (a finger first), 'keys' a computer with no touch screen, and 'both' a
 * laptop with a touch screen, whose player has keys and a mouse as well as a finger.
 */
export type Hands = 'keys' | 'touch' | 'both';

export function handsFor(isTouch: boolean, touchFirst: boolean): Hands {
  if (!isTouch) return 'keys';
  return touchFirst ? 'touch' : 'both';
}

/**
 * `(pointer: coarse)` describes only the primary pointing device: a finger on a phone. Where
 * matchMedia does not exist (jsdom) a touch device counts as touch first, as it did before.
 */
export function playerHands(isTouch: boolean): Hands {
  const touchFirst =
    typeof window.matchMedia !== 'function' ? true : window.matchMedia('(pointer: coarse)').matches;
  return handsFor(isTouch, touchFirst);
}

// Keep the hyphenated "slow-mo" / "SLOW-MO" token from breaking mid-word into a
// "slow-/mo" orphan at phone width (audit #191, F15) — the nowrap-beats pattern
// (cf. BotRaceUI blurbs). The sentence still wraps freely at the spaces.
const START: Record<Hands, string> = {
  touch: 'drag to steer · tap <span class="nowrap">SLOW-MO</span> to deploy a banked charge',
  keys: '← → / A D to steer · SPACE to deploy a banked <span class="nowrap">slow-mo</span>',
  both: '← → or drag a finger to steer · SPACE or <span class="nowrap">SLOW-MO</span> to deploy a banked charge',
};

const ZEN: Record<Hands, string> = {
  touch: 'drag to steer · hold GAS to cruise',
  keys: '← → / A D to steer · ↑ ↓ to accelerate · Esc to leave',
  both: '← → or drag a finger to steer · ↑ or GAS to go · Esc to leave',
};

/** The start screen hint (HTML). */
export function startHint(hands: Hands): string {
  return START[hands];
}

/** The Zen controls hint (plain text). */
export function zenHint(hands: Hands): string {
  return ZEN[hands];
}
